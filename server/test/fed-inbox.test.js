// Federation F2: góp ý across servers (signed inbox), against two real instances: the HOME runs in this process (its app, a
// scratch DB, editors via EDITORS), the COPY is a separate server.js process on a second scratch DB (it follows the home).
// Skipped without GP_TEST_DATABASE_URL (a scratch DB; the test creates and drops its own databases).
// Covers: a copy's field and event suggestions reach the home queue marked from the copy host; a resend with the same id is
// ignored; a bad signature is 401; a private or no-mirror family is 404; validation is 400 (relation, photo, story with
// photos, unknown person); the home's decision goes back and the copy shows it; the rate limit per sending server (last).
'use strict';
process.env.NODE_ENV = 'test';
process.env.FED_SETTLE_S = '0';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const SIG = require('../fed-sign');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const SLUG = `fih-${TAG}`;
const PRIV = `fip-${TAG}`;
const NOMIRROR = `fin-${TAG}`;
const CODE = `fi-code-${TAG}`;
const IDS = { dead: 'P' + crypto.randomInt(100000, 999999), living: 'P' + crypto.randomInt(100000, 999999) }; // person ids of the shape the app uses (P + digits)
let poolA, poolB, child, baseA, baseB, dbB, closeA, cookieB, portB, fam = {}, editorCookie, copyKey, copyKeyId, deadUid;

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
// A message as the sender signs it: the exact bytes go on the wire, the header signs them.
function signed(msg, key = copyKey, keyId = copyKeyId) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  return { body, header: SIG.sign(body, key, keyId) };
}
async function inbox(msg, opts) {
  const { body, header } = opts?.raw ? { body: opts.raw, header: opts.header } : signed(msg, opts?.key, opts?.keyId);
  const r = await fetch(baseA + '/fed/inbox', { method: 'POST', headers: { 'content-type': 'application/json', 'GP-Signature': header }, body });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
}
const msgOf = (over = {}) => ({ type: 'suggestion', id: 'm-' + crypto.randomBytes(6).toString('hex'), family_uid: fam.uid, person_uid: deadUid,
  changes: { job: 'Thợ may' }, author: { name: 'Khách bên B' }, sender: '', reply_to: '', ...over });
const withSender = (m) => ({ ...m, sender: baseB, reply_to: `${baseB}/fed/inbox` });
const queueRows = (origin) => poolA.query('select id, changes, origin_server, origin_id, reply_to, by_name, person_id from suggestions where family_id = $1 and origin_server = $2 order by id', [SLUG, origin]).then((r) => r.rows);

test.before(async () => {
  if (skip) return;
  const { Pool } = require('pg');
  const pg0 = new Pool({ connectionString: dbUrl(URL_, 'postgres'), max: 1 });
  dbB = `giapha_fi_${TAG}`;
  await pg0.query(`create database "${dbB}"`);
  await pg0.end();
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.EDITORS = `Tester:${SLUG}:${crypto.createHash('sha256').update(CODE).digest('hex')}`;
  const { app, pool } = require('../server');
  poolA = pool;
  await migrate(poolA);
  await poolA.query(`insert into families (id, slug, name, visibility, allow_mirrors) values ($1,$1,'Họ đầu nguồn','public',true),
    ($2,$2,'Họ riêng','private',true), ($3,$3,'Họ không sao lưu','public',false)`, [SLUG, PRIV, NOMIRROR]);
  await poolA.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4), ($5,$2,$6,$4)', [
    IDS.dead, SLUG, { name: 'Dương Văn Hai', sex: 'm', born: '1950', died: '1990', gen: 1 }, 'test',
    IDS.living, { name: 'Người Sống Hai', sex: 'f', born: '1990', gen: 2, living: 'living' }]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  baseA = `http://127.0.0.1:${srv.address().port}`;
  process.env.PUBLIC_URL = baseA;
  closeA = () => new Promise((r) => srv.close(r));
  editorCookie = (await call(baseA, 'POST', '/api/login', { code: CODE })).headers.get('set-cookie').split(';')[0];
  fam.uid = (await poolA.query('select uid from families where id = $1', [SLUG])).rows[0].uid;
  deadUid = (await poolA.query('select uid from persons where id = $1', [IDS.dead])).rows[0].uid;
  const { Pool: P2 } = require('pg');
  poolB = new P2({ connectionString: dbUrl(URL_, dbB), max: 3 });
  await migrate(poolB);
  portB = await freePort();
  baseB = `http://127.0.0.1:${portB}`;
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DATABASE_URL: dbUrl(URL_, dbB), PORT: String(portB), HOST: '127.0.0.1', PUBLIC_URL: baseB, NODE_ENV: 'test', EDITORS: '' } });
  child.stderr.on('data', () => {});
  for (let i = 0; i < 100; i++) { try { if ((await fetch(baseB + '/api/version')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  cookieB = (await call(baseB, 'POST', '/api/test/session', { email: 'fi.visitor.' + TAG + '@example.test', name: 'Khách bên B' })).headers.get('set-cookie').split(';')[0];
  // the copy follows the home (mirror): its own copy row, with the home's inbox known
  const f = await call(baseB, 'POST', '/api/fed/follows', { address: `${baseA}/${SLUG}`, mode: 'mirror' }, cookieB);
  assert.equal(f.status, 201, f.text);
  copyKey = crypto.createPrivateKey((await poolB.query('select private_key from server_keys where id = 1')).rows[0].private_key);
  copyKeyId = `${baseB}/.well-known/giapha`;
});
test.after(async () => {
  if (skip) return;
  if (child) child.kill();
  if (closeA) await closeA();
  for (const t of ['suggestions', 'persons']) await poolA?.query(`delete from ${t} where family_id = $1`, [SLUG]).catch(() => {});
  await poolA?.query('delete from families where id = any($1)', [[SLUG, PRIV, NOMIRROR]]).catch(() => {});
  await poolA?.end().catch(() => {});
  await poolB?.end().catch(() => {});
  const { Pool } = require('pg');
  const pg0 = new Pool({ connectionString: dbUrl(URL_, 'postgres'), max: 1 });
  await pg0.query(`drop database if exists "${dbB}" with (force)`).catch(() => {});
  await pg0.end().catch(() => {});
});

test('a copy sends a field and an event suggestion: both reach the home queue, marked from the copy host', { skip }, async () => {
  const local = (await poolB.query('select local_id from fed_map where family_id = $1 and kind = $2 and remote_id = $3', [SLUG, 'person', deadUid])).rows[0];
  assert.ok(local, 'the copy knows the person by the home id');
  const f = await call(baseB, 'POST', '/api/fed/suggest', { family: SLUG, person_id: local.local_id, changes: { job: 'Thợ may' }, by_name: 'Khách bên B', note: 'Theo sổ cũ.' }, cookieB);
  assert.equal(f.status, 200, f.text);
  assert.equal(f.json.sent, true);
  assert.equal(f.json.fed, true);
  const e = await call(baseB, 'POST', '/api/fed/suggest', { family: SLUG, person_id: local.local_id, by_name: 'Khách bên B',
    changes: { _ev: { action: 'add', kind: 'event', item: { type: 'sinh', date_text: '1952', description: 'Sinh tại Hà Nội' } } } }, cookieB);
  assert.equal(e.status, 200, e.text);
  const rows = await queueRows(baseB);
  assert.equal(rows.length, 2, 'both in the queue');
  assert.deepEqual(rows[0].changes, { job: 'Thợ may' });
  assert.equal(rows[0].by_name, 'Khách bên B');
  assert.equal(rows[0].reply_to, `${baseB}/fed/inbox`);
  assert.ok(rows[1].changes._ev, 'the event suggestion');
  assert.equal(rows[1].person_id, (await poolA.query('select id from persons where uid = $1', [deadUid])).rows[0].id);
  const out = await poolB.query('select status, kind from fed_outbox order by id');
  assert.deepEqual(out.rows.map((r) => r.status), ['sent', 'sent']);
});

test('a resend with the same message id is ignored: one row, 200 duplicate', { skip }, async () => {
  const m = withSender(msgOf({ id: 'dup-' + TAG, changes: { note: 'Một lần.' } }));
  assert.equal((await inbox(m)).status, 201);
  const again = await inbox(m);
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true);
  assert.equal((await queueRows(baseB)).filter((r) => r.origin_id === 'dup-' + TAG).length, 1);
});

test('a bad signature is 401: a message signed with another key, or a body changed after signing; nothing stored', { skip }, async () => {
  const other = crypto.generateKeyPairSync('ed25519').privateKey;
  const before = (await queueRows(baseB)).length;
  const m = withSender(msgOf({ id: 'sig-' + TAG }));
  assert.equal((await inbox(m, { key: other })).status, 401);
  const { body, header } = signed(m);
  const changed = Buffer.from(body.toString('utf8').replace('Thợ may', 'Thợ khác'), 'utf8');
  assert.equal((await inbox(null, { raw: changed, header })).status, 401);
  assert.equal((await queueRows(baseB)).length, before);
});

test('a family that is private or does not allow mirrors is 404 for every message', { skip }, async () => {
  for (const uid of [(await poolA.query('select uid from families where id = $1', [PRIV])).rows[0].uid, (await poolA.query('select uid from families where id = $1', [NOMIRROR])).rows[0].uid]) {
    const r = await inbox(withSender(msgOf({ family_uid: uid, person_uid: null, changes: { name: 'Người lạ' } })));
    assert.equal(r.status, 404, r.text);
  }
});

test('validation is 400: an unknown person, a relation, a photo, a story with photos, a living person, no name for a new person', { skip }, async () => {
  const cases = [
    msgOf({ person_uid: '00000000-0000-4000-8000-000000000000' }),
    msgOf({ changes: { _rel: { kind: 'parent' } } }),
    msgOf({ changes: { photo: 'https://example.test/a.jpg' } }),
    msgOf({ changes: { _ev: { action: 'add', kind: 'story', item: { kind: 'chuyen', title: 'Chuyện', body: 'Kể.', photos: ['https://example.test/p.jpg'], people: [] } } } }),
    msgOf({ changes: { bogus_field: 'x' } }),
    msgOf({ person_uid: null, changes: {} }),
  ];
  for (const c of cases) {
    const r = await inbox(withSender({ ...c, id: 'bad-' + crypto.randomBytes(4).toString('hex') }));
    assert.equal(r.status, 400, JSON.stringify(c.changes) + ' ' + JSON.stringify(r.json));
  }
  const living = await poolA.query('select uid from persons where id = $1', [IDS.living]);
  const lv = await inbox(withSender(msgOf({ person_uid: living.rows[0].uid, id: 'liv-' + TAG })));
  assert.equal(lv.status, 404, 'a living person is not referenced from outside');
  assert.equal((await queueRows(baseB)).some((r) => r.origin_id.startsWith('bad-')), false, 'nothing from the bad ones');
});

test('a decision goes back: the home approves one, rejects another, and the copy shows both', { skip }, async () => {
  const rows = await queueRows(baseB);
  const field = rows.find((r) => r.changes.job === 'Thợ may');
  const ap = await call(baseA, 'POST', `/api/suggestions/${field.id}/approve`, {}, editorCookie);
  assert.equal(ap.status, 200, ap.text);
  // sent by the copy's own form, so the copy keeps it in fed_outbox and can show the decision
  const local = (await poolB.query('select local_id from fed_map where family_id = $1 and kind = $2 and remote_id = $3', [SLUG, 'person', deadUid])).rows[0];
  const sent = await call(baseB, 'POST', '/api/fed/suggest', { family: SLUG, person_id: local.local_id, changes: { note: 'Chưa rõ.' } }, cookieB);
  assert.equal(sent.status, 200, sent.text);
  const rejId = sent.json.origin_id;
  const rid = (await queueRows(baseB)).find((r) => r.origin_id === rejId).id;
  const no = await call(baseA, 'POST', `/api/suggestions/${rid}/reject`, { reason: 'Cần chứng cứ.' }, editorCookie);
  assert.equal(no.status, 200, no.text);
  const want = async (origin, status) => {
    for (let i = 0; i < 50; i++) {
      const r = (await poolB.query('select status, result_note from fed_outbox where origin_id = $1', [origin])).rows[0];
      if (r && r.status === status) return r;
      await new Promise((res) => setTimeout(res, 100));
    }
    return (await poolB.query('select status from fed_outbox where origin_id = $1', [origin])).rows[0];
  };
  const okRow = (await poolB.query("select origin_id from fed_outbox where kind = 'field' order by id limit 1")).rows[0];
  assert.equal((await want(okRow.origin_id, 'accepted')).status, 'accepted');
  const rejected = await want(rejId, 'rejected');
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.result_note, 'Cần chứng cứ.');
  const repl = (await poolA.query('select reply_pending, reply_sent_at from suggestions where id = $1', [rid])).rows[0];
  assert.equal(repl.reply_pending, false);
  assert.ok(repl.reply_sent_at);
});

test('a copy whose home sends a result it does not expect, or with a wrong key, is refused and changes nothing', { skip }, async () => {
  const before = JSON.stringify((await poolB.query('select status from fed_outbox order by id')).rows);
  const fake = { type: 'suggestion_result', id: 'unknown-' + TAG, status: 'accepted', note: '', sender: baseA };
  const body = Buffer.from(JSON.stringify(fake), 'utf8');
  const homeKey = crypto.generateKeyPairSync('ed25519').privateKey;
  const r = await fetch(baseB + '/fed/inbox', { method: 'POST', headers: { 'content-type': 'application/json', 'GP-Signature': SIG.sign(body, homeKey, SIG.keyIdFor(baseA)) }, body });
  assert.equal(r.status, 401);
  assert.equal(JSON.stringify((await poolB.query('select status from fed_outbox order by id')).rows), before);
});

test('a decision that cannot be delivered stays pending; the hourly tick sends it when the sender answers again', { skip }, async () => {
  const FI = require('../fed-inbox');
  const local = (await poolB.query('select local_id from fed_map where family_id = $1 and kind = $2 and remote_id = $3', [SLUG, 'person', deadUid])).rows[0];
  const sent = await call(baseB, 'POST', '/api/fed/suggest', { family: SLUG, person_id: local.local_id, changes: { note: 'Chờ gửi lại.' } }, cookieB);
  assert.equal(sent.status, 200, sent.text);
  const originId = sent.json.origin_id;
  const sid = (await poolA.query('select id from suggestions where origin_id = $1', [originId])).rows[0].id;
  await poolA.query('update suggestions set reply_to = $2 where id = $1', [sid, 'http://127.0.0.1:9/fed/inbox']); // nobody listens there
  assert.equal((await call(baseA, 'POST', `/api/suggestions/${sid}/approve`, {}, editorCookie)).status, 200);
  let row;
  for (let i = 0; i < 50; i++) { row = (await poolA.query('select reply_pending, reply_fail_count from suggestions where id = $1', [sid])).rows[0]; if (row.reply_fail_count >= 1) break; await new Promise((r) => setTimeout(r, 100)); }
  assert.equal(row.reply_fail_count, 1, 'the first delivery failed and was counted');
  assert.equal(row.reply_pending, true, 'still pending');
  await poolA.query('update suggestions set reply_to = $2, reply_last_fail_at = now() - interval \'2 hours\' where id = $1', [sid, `${baseB}/fed/inbox`]);
  const st = await FI.retryDue(poolA, { now: Date.now() });
  assert.ok(st.replies_sent >= 1, JSON.stringify(st));
  row = (await poolA.query('select reply_pending, reply_sent_at from suggestions where id = $1', [sid])).rows[0];
  assert.equal(row.reply_pending, false);
  assert.ok(row.reply_sent_at);
  const out = (await poolB.query('select status from fed_outbox where origin_id = $1', [originId])).rows[0];
  assert.equal(out.status, 'accepted');
});

test('rate limit: a sending server gets 30 messages an hour, then 429', { skip }, async () => {
  let saw = 0; let accepted = 0;
  for (let i = 0; i < 40; i++) {
    const r = await inbox(withSender(msgOf({ id: 'rl-' + TAG + '-' + i, changes: { note: 'Góp ý ' + i } })));
    if (r.status === 429) { saw++; break; }
    if (r.status === 201) accepted++;
  }
  assert.equal(saw, 1, 'the limit is reached');
  assert.ok(accepted <= 30, 'no more than 30 accepted in the window');
});
