// Federation F1b: follow a tree on another server and keep a read-only copy, against two real instances:
// the HOME runs in this process (its app, a scratch DB), the COPY is a separate server.js process on a second scratch DB
// (GP_TEST_DATABASE_URL, a database created and dropped by the test). Skipped without GP_TEST_DATABASE_URL.
// Covers: living people never copied; the copy is read-only (409); an edit and a delete on the home reach the copy after a
// sync; a page with a changed byte is refused (signature); a failing copy backs off.
'use strict';
process.env.NODE_ENV = 'test';
process.env.FED_SETTLE_S = '0';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const SIG = require('../fed-sign');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const SLUG = `fbh-${TAG}`;
const FOLLOWER = `fb.follower.${TAG}@example.test`;
const LIVING_NAME = 'Lê Văn Sống';
const IDS = { dead: 'F' + TAG + 'd', child: 'F' + TAG + 'c', living: 'F' + TAG + 'l' };
let poolA, poolB, child, baseA, baseB, dbB, closeA, fam = {}, cookieB, portB;

async function call(base, method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const dbUrl = (url, name) => { const u = new URL(url); u.pathname = '/' + name; return u.href; };
async function migrate(pool) {
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
}
const famRow = (slug) => poolB.query('select * from families where id = $1', [slug]).then((r) => r.rows[0]);

test.before(async () => {
  if (skip) return;
  const { Pool } = require('pg');
  const pg0 = new Pool({ connectionString: dbUrl(URL_, 'postgres'), max: 1 });
  dbB = `giapha_fb_${TAG}`;
  await pg0.query(`create database "${dbB}"`);
  await pg0.end();
  // HOME (this process)
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.EDITORS = '';
  const { app, pool } = require('../server');
  poolA = pool;
  await migrate(poolA);
  await poolA.query(`insert into families (id, slug, name, visibility, allow_mirrors) values ($1,$1,'Họ đầu nguồn','public',true)`, [SLUG]);
  const ins = (id, data) => poolA.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4)', [id, SLUG, data, 'test']);
  await ins(IDS.dead, { name: 'Dương Văn Một', sex: 'm', born: '1950', died: '1990', gen: 1, phone: '0901234567', birth_date: '1950-03-04' });
  await ins(IDS.child, { name: 'Dương Thị Con', sex: 'f', born: '1975', died: '2010', gen: 2, parent: IDS.dead });
  await ins(IDS.living, { name: LIVING_NAME, sex: 'm', born: '1990', gen: 2, parent: IDS.dead, living: 'living' });
  await poolA.query(`insert into events (id, family_id, person_id, type, date_text, description, people) values ($1,$2,$3,'mat','1990','Mất ở Sài Gòn',$4::jsonb)`,
    ['E' + TAG + 'ab12', SLUG, IDS.dead, JSON.stringify([IDS.child])]);
  await poolA.query(`insert into events (id, family_id, person_id, type, date_text, description) values ($1,$2,$3,'sinh','1990','Sự kiện người sống')`, ['E' + TAG + 'cd34', SLUG, IDS.living]);
  await poolA.query(`insert into stories (id, family_id, person_id, kind, title, body, people, created_by) values ($1,$2,$3,'chuyen','Chuyện','Kể về ông','[]','test')`, ['S' + TAG + 'ab12', SLUG, IDS.dead]);
  await poolA.query(`insert into sources (id, family_id, title, kind, author, created_by) values ($1,$2,'Gia phả 1990','gia_pha','Ông Một','test')`, ['D' + TAG + 'ab12', SLUG]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  baseA = `http://127.0.0.1:${srv.address().port}`;
  process.env.PUBLIC_URL = baseA;
  closeA = () => new Promise((r) => srv.close(r));
  // COPY (its own process, its own database)
  poolB = new Pool({ connectionString: dbUrl(URL_, dbB), max: 3 });
  await migrate(poolB);
  portB = await freePort();
  baseB = `http://127.0.0.1:${portB}`;
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DATABASE_URL: dbUrl(URL_, dbB), PORT: String(portB), HOST: '127.0.0.1', PUBLIC_URL: baseB, NODE_ENV: 'test' } });
  child.stderr.on('data', () => {});
  for (let i = 0; i < 100; i++) { try { if ((await fetch(baseB + '/api/version')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  cookieB = (await call(baseB, 'POST', '/api/test/session', { email: FOLLOWER, name: 'Người theo dõi' })).headers.get('set-cookie').split(';')[0];
  fam.uid = (await poolA.query('select uid from families where id = $1', [SLUG])).rows[0].uid;
});
test.after(async () => {
  if (skip) return;
  if (child) child.kill();
  if (closeA) await closeA();
  // the home's rows (this test's own family only), then the copy's database
  for (const t of ['stories', 'events', 'sources', 'parent_child', 'couple', 'persons']) await poolA?.query(`delete from ${t} where family_id = $1`, [SLUG]).catch(() => {});
  await poolA?.query('delete from fed_changes where family_id = $1', [SLUG]).catch(() => {});
  await poolA?.query('delete from families where id = $1', [SLUG]).catch(() => {});
  await poolA?.end().catch(() => {});
  await poolB?.end().catch(() => {});
  const { Pool } = require('pg');
  const pg0 = new Pool({ connectionString: dbUrl(URL_, 'postgres'), max: 1 });
  await pg0.query(`drop database if exists "${dbB}" with (force)`).catch(() => {});
  await pg0.end().catch(() => {});
});

test('preview: the home tree is read by its address; the living are not counted or named', { skip }, async () => {
  const r = await call(baseB, 'POST', '/api/fed/follow/preview', { address: `@${SLUG}@127.0.0.1:${new URL(baseA).port}` }, cookieB);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.family.name, 'Họ đầu nguồn');
  assert.equal(r.json.counts.people, 2, 'the two dead, not the living');
  assert.equal(r.json.already_here, false);
  assert.equal(r.text.includes(LIVING_NAME), false);
  const anon = await call(baseB, 'POST', '/api/fed/follow/preview', { address: `${baseA}/${SLUG}` });
  assert.equal(anon.status, 401, 'signing in is needed');
});

test('mirror: the dead person, the event, the story, the source and the link are copied; the living never', { skip }, async () => {
  const r = await call(baseB, 'POST', '/api/fed/follows', { address: `${baseA}/${SLUG}`, mode: 'mirror' }, cookieB);
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.slug, SLUG);
  assert.equal(r.json.warning, null);
  const f = await famRow(SLUG);
  assert.equal(f.read_only, true);
  assert.equal(f.remote_home, baseA);
  assert.equal(f.uid, fam.uid, 'the copy keeps the home tree id');
  assert.equal(f.allow_mirrors, false, 'a copy is not mirrored again');
  const names = (await poolB.query('select data->>\'name\' n from persons where family_id = $1 and not deleted', [SLUG])).rows.map((x) => x.n).sort();
  assert.deepEqual(names, ['Dương Thị Con', 'Dương Văn Một']);
  const all = JSON.stringify((await poolB.query('select data from persons where family_id = $1', [SLUG])).rows);
  assert.equal(all.includes('0901234567'), false, 'private fields stay home');
  assert.equal(all.includes(LIVING_NAME), false);
  assert.equal((await poolB.query('select count(*)::int n from events where family_id = $1', [SLUG])).rows[0].n, 1);
  assert.equal((await poolB.query('select count(*)::int n from stories where family_id = $1', [SLUG])).rows[0].n, 1);
  assert.equal((await poolB.query('select count(*)::int n from sources where family_id = $1', [SLUG])).rows[0].n, 1);
  assert.equal((await poolB.query('select count(*)::int n from parent_child where family_id = $1', [SLUG])).rows[0].n, 1, 'dead parent to dead child');
});

test('a second copy of the same tree on this server is refused', { skip }, async () => {
  const r = await call(baseB, 'POST', '/api/fed/follows', { address: `${baseA}/${SLUG}`, mode: 'follow' }, cookieB);
  assert.equal(r.status, 409);
  const again = await call(baseB, 'POST', '/api/fed/follows', { address: `${baseA}/${SLUG}`, mode: 'mirror' }, cookieB);
  assert.equal(again.status, 409);
});

test('read-only: a write to the copy is refused with 409 and the copy message; the database refuses it too', { skip }, async () => {
  const r = await call(baseB, 'POST', `/api/events?family=${SLUG}`, { person_id: IDS.dead, type: 'sinh' }, cookieB);
  assert.equal(r.status, 409, r.text);
  assert.equal(r.json.error, 'Bản sao chỉ để xem; góp ý gửi về cây gốc.');
  await assert.rejects(poolB.query("insert into persons (id, family_id, data) values ('NX1', $1, '{}')", [SLUG]), (e) => e.code === 'GP409');
  await assert.rejects(poolB.query('update families set name = $2 where id = $1', [SLUG, 'Đổi tên']), (e) => e.code === 'GP409');
});

test('a copy takes no claim and no link: the tree claim, the profile claim, the succession claim and a link are 409', { skip }, async () => {
  const COPY_MSG = 'Đây là bản sao; quản lý thuộc về cây gốc.';
  const pid = (await poolB.query('select id from persons where family_id = $1 and not deleted order by id limit 1', [SLUG])).rows[0].id;
  const tree = await call(baseB, 'POST', `/api/claims?family=${SLUG}`, { relation: 'con', evidence: 'x'.repeat(50) }, cookieB);
  assert.equal(tree.status, 409, tree.text);
  assert.equal(tree.json.error, COPY_MSG);
  const profile = await call(baseB, 'POST', `/api/persons/${pid}/claims`, { evidence: 'x'.repeat(50) }, cookieB);
  assert.equal(profile.status, 409, profile.text);
  assert.equal(profile.json.error, COPY_MSG);
  const succ = await call(baseB, 'POST', `/api/families/${SLUG}/claim`, {}, cookieB);
  assert.equal(succ.status, 409, succ.text);
  assert.equal(succ.json.error, COPY_MSG);
  const link = await call(baseB, 'POST', `/api/links?family=${SLUG}`, { person: pid, other_family: SLUG, other_person: pid, reason: 'thử' }, cookieB);
  assert.equal(link.status, 409, link.text);
  assert.equal(link.json.error, COPY_MSG);
  const state = await call(baseB, 'GET', `/api/claims?family=${SLUG}`, undefined, cookieB);
  assert.equal(state.status, 200, state.text);
  assert.equal(state.json.can_claim, false);
  assert.equal(state.json.block, COPY_MSG);
});

test('an edit on the home reaches the copy after a sync; the sync is idempotent', { skip }, async () => {
  await poolA.query("update persons set data = data || '{\"name\":\"Dương Văn Hai\"}'::jsonb where id = $1", [IDS.dead]);
  const s1 = await call(baseB, 'POST', `/api/families/${SLUG}/follow/sync`, {}, cookieB);
  assert.equal(s1.status, 200, s1.text);
  const n1 = (await poolB.query("select data->>'name' n from persons where family_id = $1 and data->>'born' = '1950'", [SLUG])).rows[0].n;
  assert.equal(n1, 'Dương Văn Hai');
  const s2 = await call(baseB, 'POST', `/api/families/${SLUG}/follow/sync`, {}, cookieB);
  assert.equal(s2.status, 200);
  assert.equal((await poolB.query('select count(*)::int n from persons where family_id = $1', [SLUG])).rows[0].n, 2, 'no duplicate person after a second sync');
});

test('a delete on the home removes the person, the links and the events on the copy', { skip }, async () => {
  await poolA.query('update persons set deleted = true where id = $1', [IDS.child]);
  const s = await call(baseB, 'POST', `/api/families/${SLUG}/follow/sync`, {}, cookieB);
  assert.equal(s.status, 200, s.text);
  const left = (await poolB.query("select count(*)::int n from persons where family_id = $1 and not deleted and data->>'name' = 'Dương Thị Con'", [SLUG])).rows[0].n;
  assert.equal(left, 0);
  assert.equal((await poolB.query('select count(*)::int n from parent_child where family_id = $1', [SLUG])).rows[0].n, 0);
});

test('a page whose bytes changed after signing is refused: nothing is copied', { skip }, async () => {
  // a fake home: the real key signs the real page, then one character of the body changes
  const pk = (await poolA.query('select private_key from server_keys where id = 1')).rows[0].private_key;
  const wk = await call(baseA, 'GET', '/.well-known/giapha');
  const fake = http.createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${fake.address().port}`;
    if (req.url === '/.well-known/giapha') return res.end(JSON.stringify({ ...wk.json, server_url: origin }));
    const real = await call(baseA, 'GET', req.url);
    const body = real.text.replace(/"name":"([^"]*)"/, (m, v) => `"name":"${v}!"`);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader(SIG.HEADER, SIG.sign(real.text, pk, SIG.keyIdFor(origin)));
    res.end(body);
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${fake.address().port}`;
  try {
    const p = await call(baseB, 'POST', '/api/fed/follow/preview', { address: `${origin}/${SLUG}` }, cookieB);
    assert.equal(p.status, 502, p.text);
    assert.match(p.json.error, /Chữ ký/);
    const m = await call(baseB, 'POST', '/api/fed/follows', { address: `${origin}/${SLUG}`, mode: 'mirror' }, cookieB);
    assert.equal(m.status, 502);
    assert.equal((await poolB.query("select count(*)::int n from families where remote_home = $1", [origin])).rows[0].n, 0);
  } finally { fake.close(); }
});

test('backoff: a copy that cannot verify is counted and not retried until its wait is over', { skip }, async () => {
  const R = require('../fed-remote');
  const { generateKeyPairSync } = crypto;
  const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
  await poolB.query('update remote_follows set home_key = $1 where local_family_id = $2', [other, SLUG]);
  const first = await R.syncDue(poolB, { now: Date.now(), force: true });
  assert.equal(first.failed, 1);
  let row = (await poolB.query('select * from remote_follows where local_family_id = $1', [SLUG])).rows[0];
  assert.equal(row.fail_count, 1);
  const again = await R.syncDue(poolB, { now: Date.now() });
  assert.equal(again.due, 0, 'inside the one-hour wait: not tried');
  await poolB.query("update remote_follows set last_fail_at = now() - interval '2 hours' where local_family_id = $1", [SLUG]);
  const later = await R.syncDue(poolB, { now: Date.now() });
  assert.equal(later.failed, 1);
  row = (await poolB.query('select * from remote_follows where local_family_id = $1', [SLUG])).rows[0];
  assert.equal(row.fail_count, 2);
  // the right key again: the next sync succeeds and clears the count
  const good = (await poolA.query('select public_key from server_keys where id = 1')).rows[0].public_key;
  await poolB.query('update remote_follows set home_key = $1 where local_family_id = $2', [good, SLUG]);
  const ok = await R.syncDue(poolB, { now: Date.now(), force: true });
  assert.equal(ok.ok, 1);
  row = (await poolB.query('select * from remote_follows where local_family_id = $1', [SLUG])).rows[0];
  assert.equal(row.fail_count, 0);
  assert.ok(row.last_ok_at);
});
