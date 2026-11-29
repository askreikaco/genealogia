// Federation F0 against a SCRATCH database (GP_TEST_DATABASE_URL; skipped without it): permanent ids (every row has one,
// the package keeps them, the import keeps them when free), the server key (one key under concurrency, never in a
// response or a package), GET /.well-known/giapha, and the moved notice (managers only). Pure GEDCOM uid tests: gedcom-uid.test.js.
'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { readZip } = require('../zip-store');
const P = require('../family-package');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `f0-${TAG}`; const FAM_PRIV = `f0p-${TAG}`;
const OWNER = `f0.owner.${TAG}@example.test`; const MEMBER = `f0.member.${TAG}@example.test`;
const PA = 'F0' + TAG.toUpperCase() + 'a'; const PB = 'F0' + TAG.toUpperCase() + 'b';
const PUBLIC = 'https://gia-pha.example.test';
let pool, close, base, ownerC, memberC, importedIds = [];

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer()); let json = null; try { json = JSON.parse(buf.toString('utf8')); } catch {}
  return { status: r.status, json, buf, headers: r.headers, text: buf.toString('utf8') };
}
const one = async (sql, args) => (await pool.query(sql, args)).rows[0];

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.EDITORS = '';
  process.env.PUBLIC_URL = PUBLIC;
  const { app, pool: p } = require('../server');
  pool = p;
  // the migrations again: each one is idempotent, so a second run changes nothing
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Họ F0 thử','public'), ($2,$2,'Họ F0 kín','private')", [FAM, FAM_PRIV]);
  await pool.query("insert into persons (id, family_id, data, updated_by) values ($1,$3,$4,$5), ($2,$3,$6,$5)", [PA, PB, FAM,
    { name: 'Dương Văn Một', sex: 'm', born: '1950', gen: 1 }, OWNER, { name: 'Dương Thị Hai', sex: 'f', born: '1952', gen: 1 }]);
  await pool.query("insert into members (email, name, family_id, role, status) values ($1,'Chủ F0',$2,'owner','active'), ($3,'Thành viên F0',$2,'member','active')", [OWNER, FAM, MEMBER]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  ownerC = (await call('POST', '/api/test/session', { email: OWNER, name: 'Chủ F0' })).headers.get('set-cookie').split(';')[0];
  memberC = (await call('POST', '/api/test/session', { email: MEMBER, name: 'Thành viên F0' })).headers.get('set-cookie').split(';')[0];
});
test.after(async () => {
  if (skip || !pool) return;
  if (close) await close();
  for (const id of [FAM, FAM_PRIV, ...importedIds]) {
    for (const t of ['members', 'persons', 'families']) await pool.query(`delete from ${t} where ${t === 'families' ? 'id' : 'family_id'} = $1`, [id]).catch(() => {});
  }
  await pool.end().catch(() => {});
});

test('migration: every family and person has a uid, all different, and the migration runs again unchanged', { skip }, async () => {
  const before = await one('select (select count(*) from families)::int f, (select count(*) from persons)::int p');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  const r = await one(`select (select count(*) from families where uid is null)::int fn, (select count(*) from persons where uid is null)::int pn,
    (select count(*)-count(distinct uid) from families)::int fd, (select count(*)-count(distinct uid) from persons)::int pd,
    (select count(*) from families)::int f, (select count(*) from persons)::int p`);
  assert.deepEqual([r.fn, r.pn, r.fd, r.pd], [0, 0, 0, 0]);
  assert.deepEqual([r.f, r.p], [before.f, before.p], 'no row added or lost');
  assert.match(await one("select column_default d from information_schema.columns where table_name = 'persons' and column_name = 'uid'").then((x) => x.d), /gen_random_uuid/);
});

test('server key: one key however many processes ask at once, and it is an Ed25519 public key', { skip }, async () => {
  const { publicKeyPem } = require('../server-identity');
  await pool.query('delete from server_keys where id = 1');
  const others = [0, 1, 2].map(() => new Pool({ connectionString: URL_, max: 2 }));
  try {
    const keys = await Promise.all(Array.from({ length: 12 }, (_, i) => publicKeyPem(i % 4 === 0 ? pool : others[i % 3])));
    assert.equal(new Set(keys).size, 1, 'every caller got the same key');
    assert.equal((await one('select count(*)::int n from server_keys')).n, 1, 'one row');
    assert.equal(crypto.createPublicKey(keys[0]).asymmetricKeyType, 'ed25519');
  } finally { await Promise.all(others.map((o) => o.end())); }
});

test('well-known: shape, one-hour cache, the public key only; no private key in the response', { skip }, async () => {
  const r = await call('GET', '/.well-known/giapha');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'public, max-age=3600');
  assert.deepEqual(Object.keys(r.json).sort(), ['families', 'feed', 'inbox', 'moved', 'public_key', 'server_url', 'software', 'version']);
  assert.equal(r.json.software, 'genealogia');
  assert.equal(r.json.server_url, PUBLIC);
  const alt = await call('GET', '/fed/server'); // the same document at the second path (fed-remote.js falls back to it)
  assert.equal(alt.status, 200);
  assert.equal(alt.headers.get('cache-control'), 'public, max-age=3600');
  assert.deepEqual(alt.json, r.json);
  assert.equal(r.json.feed, PUBLIC + '/fed/families/{uid}/feed');
  assert.equal(typeof r.json.version, 'string');
  assert.match(r.json.public_key, /^-----BEGIN PUBLIC KEY-----/);
  assert.equal(crypto.createPublicKey(r.json.public_key).asymmetricKeyType, 'ed25519');
  const priv = (await one('select private_key from server_keys where id = 1')).private_key;
  assert.equal(r.text.includes('PRIVATE KEY'), false);
  assert.equal(r.text.includes(priv.split('\n')[1]), false, 'no line of the stored private key');
});

test('moved notice: managers set and undo it; members and guests cannot; everyone sees it; editing stays on', { skip }, async () => {
  const body = (u) => ({ url: u });
  assert.equal((await call('POST', `/api/families/${FAM}/moved`, body('https://new.example.test/#/x'))).status, 401, 'guest');
  assert.equal((await call('POST', `/api/families/${FAM}/moved`, body('https://new.example.test/#/x'), memberC)).status, 403, 'member');
  const bad = await call('POST', `/api/families/${FAM}/moved`, body('http://new.example.test/'), ownerC);
  assert.equal(bad.status, 400, 'http is refused');
  assert.equal((await call('POST', `/api/families/${FAM}/moved`, body('https://user:pw@new.example.test/'), ownerC)).status, 400, 'no login in the address');
  assert.equal((await call('POST', `/api/families/${FAM}/moved`, body(PUBLIC + '/#/x'), ownerC)).status, 400, 'not this server');
  const ok = await call('POST', `/api/families/${FAM}/moved`, body('https://new.example.test/#/' + FAM), ownerC);
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.moved_to, 'https://new.example.test/#/' + FAM);
  const famGuest = await call('GET', `/api/families/${FAM}`);
  assert.equal(famGuest.json.moved_to, 'https://new.example.test/#/' + FAM, 'a guest sees the notice');
  const wk = await call('GET', '/.well-known/giapha');
  const row = await one('select uid from families where id = $1', [FAM]);
  assert.deepEqual(wk.json.moved.find((m) => m.slug === FAM), { uid: row.uid, slug: FAM, moved_to: 'https://new.example.test/#/' + FAM });
  const priv = await one('select uid from families where id = $1', [FAM_PRIV]);
  assert.equal(wk.json.moved.some((m) => m.uid === priv.uid), false, 'a private tree is not listed');
  // editing stays possible for the manager
  const edit = await call('PATCH', `/api/families/${FAM}`, { han: '楊' }, ownerC);
  assert.equal(edit.status, 200, edit.text);
  assert.equal((await call('DELETE', `/api/families/${FAM}/moved`, undefined, memberC)).status, 403);
  const undo = await call('DELETE', `/api/families/${FAM}/moved`, undefined, ownerC);
  assert.equal(undo.status, 200);
  assert.equal((await call('GET', `/api/families/${FAM}`)).json.moved_to ?? null, null);
  assert.equal((await call('GET', '/.well-known/giapha')).json.moved.some((m) => m.slug === FAM), false);
});

test('package: keeps the family and person uids; no server key anywhere in it', { skip }, async () => {
  assert.equal(P.DATA_FILES.includes('server_keys'), false, 'server_keys is not a table of the package');
  const r = await call('GET', `/api/families/${FAM}/package`, undefined, ownerC);
  assert.equal(r.status, 200);
  const pk = P.parsePackage(r.buf);
  const famRow = await one('select uid from families where id = $1', [FAM]);
  assert.equal(pk.data.family[0].uid, famRow.uid);
  assert.equal(pk.data.family[0].moved_to, undefined, 'the moved notice stays on its server');
  const dbUids = new Set((await pool.query('select uid from persons where family_id = $1', [FAM])).rows.map((x) => x.uid));
  assert.deepEqual(new Set(pk.data.persons.map((p) => p.uid)), dbUids);
  for (const [name, buf] of readZip(r.buf)) {
    assert.equal(name.includes('server_key'), false, name);
    assert.equal(buf.includes('PRIVATE KEY'), false, `${name} has no private key`);
  }
});

test('import: a uid that is free here is kept; one that is taken gets a new uid, and the summary says which', { skip }, async () => {
  const exported = await call('GET', `/api/families/${FAM}/package`, undefined, ownerC);
  const srcFam = await one('select uid from families where id = $1', [FAM]);
  const srcPa = await one('select uid from persons where id = $1', [PA]);
  // taken: the source is still here, so the new family gets new uids
  const t = await fetch(`${base}/api/packages/import?dry_run=0`, { method: 'POST', headers: { 'content-type': 'application/zip', cookie: ownerC }, body: exported.buf });
  const tj = await t.json();
  assert.equal(t.status, 200, JSON.stringify(tj));
  importedIds.push(tj.family.id);
  assert.equal(tj.uids.family, 'new');
  assert.notEqual(tj.family.uid, srcFam.uid);
  assert.deepEqual(tj.uids.persons, { kept: 0, new: 2 });
  // free: the source gives its uids up, then the same package keeps them
  await pool.query('update families set uid = gen_random_uuid() where id = $1', [FAM]);
  await pool.query('update persons set uid = gen_random_uuid() where id = $1', [PA]);
  const again = await fetch(`${base}/api/packages/import?dry_run=0`, { method: 'POST', headers: { 'content-type': 'application/zip', cookie: ownerC }, body: exported.buf });
  const aj = await again.json();
  assert.equal(again.status, 200, JSON.stringify(aj));
  importedIds.push(aj.family.id);
  assert.equal(aj.uids.family, 'kept');
  assert.equal(aj.family.uid, srcFam.uid);
  assert.deepEqual(aj.uids.persons, { kept: 1, new: 1 });
  assert.equal((await one('select uid from persons where family_id = $1 and uid = $2', [aj.family.id, srcPa.uid])).uid, srcPa.uid);
});
