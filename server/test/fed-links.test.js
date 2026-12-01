// Federation F3: "same person" links across servers, against two real instances: the RECEIVER (B) runs in this process (its app,
// a scratch DB, the injected clock for the notice), the PROPOSER (A) is a separate server.js process on a second scratch DB.
// Skipped without GP_TEST_DATABASE_URL (a scratch DB; the test creates and drops its own databases).
// Covers: a proposal from A is pending on both; B's manager accepts and both show the link; without a manager the 30-day notice
// ends and the link is accepted (injected clock); an objection keeps it pending; a living person is refused on both sides (the
// preview, the proposal and the receiver); a bad signature is 401; removal tells the other side; a copy takes no link; the
// profile address /p/<uid> redirects to the person.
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
const DAY = 86400e3;
const TAG = crypto.randomBytes(3).toString('hex');
const pid = () => 'P' + crypto.randomInt(100000, 999999);
const SLUG_A = `fla-${TAG}`; const SLUG_B = `flb-${TAG}`; const SLUG_BN = `flbn-${TAG}`; const SLUG_BO = `flbo-${TAG}`;
const MGR = `mgr.${TAG}@example.test`; const OBJ = `obj.${TAG}@example.test`; const EDA = `eda.${TAG}@example.test`;
const ID = { aDead: pid(), aLive: pid(), bDead: pid(), bLive: pid(), bDead2: pid(), bDead3: pid() };
let poolA, poolB, child, baseA, baseB, dbA, dbB, closeB, portA, cookieB = {}, cookieA, A = {}, B = {}, fam = {}, linkIds = {}, childKey;

async function call(base, method, p, body, cookie) {
  const r = await fetch(base + p, { method, redirect: 'manual', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}
const sessionOf = async (base, email) => (await call(base, 'POST', '/api/test/session', { email, name: email })).headers.get('set-cookie').split(';')[0];
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const dbUrl = (url, name) => { const u = new URL(url); u.pathname = '/' + name; return u.href; };
async function migrate(pool) {
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
}
// A message as the other server signs it: the exact bytes go on the wire, the header signs them.
function signed(msg, key, keyId) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  return { body, header: SIG.sign(body, key, keyId) };
}
async function inboxB(msg, { key = childKey, keyId = `${baseA}/.well-known/giapha` } = {}) {
  const { body, header } = signed(msg, key, keyId);
  const r = await fetch(baseB + '/fed/inbox', { method: 'POST', headers: { 'content-type': 'application/json', 'GP-Signature': header }, body });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
}
const linkRowB = (remoteKey) => poolB.query('select * from person_links where remote_key = $1', [remoteKey]).then((r) => r.rows[0]);
const linkRowA = (remoteKey) => poolA.query('select * from person_links where remote_key = $1', [remoteKey]).then((r) => r.rows[0]);
const itemOf = (json, id) => json.items.find((x) => x.id === id);

test.before(async () => {
  if (skip) return;
  const { Pool } = require('pg');
  const pg0 = new Pool({ connectionString: dbUrl(URL_, 'postgres'), max: 1 });
  dbA = `giapha_fl_a_${TAG}`; dbB = `giapha_fl_b_${TAG}`;
  await pg0.query(`create database "${dbA}"`); await pg0.query(`create database "${dbB}"`);
  await pg0.end();
  process.env.DATABASE_URL = dbUrl(URL_, dbB);
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool } = require('../server');
  poolB = pool;
  await migrate(poolB);
  await poolB.query(`insert into families (id, slug, name, visibility, allow_mirrors) values ($1,$1,'Họ Bên Bốn','public',true),
    ($2,$2,'Họ Bên Bốn không quản lý','public',true), ($3,$3,'Họ Bên Bốn có góp ý','public',true)`, [SLUG_B, SLUG_BN, SLUG_BO]);
  const insB = (id, fam_, data) => poolB.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4)', [id, fam_, data, 'test']);
  await insB(ID.bDead, SLUG_B, { name: 'Dương Văn Hai', sex: 'm', born: '1900', died: '1970', gen: 2 });
  await insB(ID.bLive, SLUG_B, { name: 'Người Sống Ba', sex: 'f', born: '1990', gen: 3, living: 'living' });
  await insB(ID.bDead2, SLUG_BN, { name: 'Dương Thị Bốn', sex: 'f', born: '1905', died: '1975', gen: 2 });
  await insB(ID.bDead3, SLUG_BO, { name: 'Dương Văn Năm', sex: 'm', born: '1880', died: '1940', gen: 1 });
  await poolB.query('insert into members (email, name, role, status, family_id) values ($1,$2,$3,$4,$5), ($6,$7,$8,$9,$10)', [
    MGR, 'mgr', 'owner', 'active', SLUG_B, OBJ, 'obj', 'member', 'active', SLUG_BO]);
  const srvB = app.listen(0, '127.0.0.1');
  await new Promise((r) => srvB.on('listening', r));
  baseB = `http://127.0.0.1:${srvB.address().port}`;
  process.env.PUBLIC_URL = baseB;
  closeB = () => new Promise((r) => srvB.close(r));
  // The proposer: a separate process on its own DB, with a public tree (EDA is its admin).
  process.env.DATABASE_URL = dbUrl(URL_, dbA);
  const { Pool: P2 } = require('pg');
  poolA = new P2({ connectionString: dbUrl(URL_, dbA), max: 3 });
  await migrate(poolA);
  await poolA.query(`insert into families (id, slug, name, visibility, allow_mirrors) values ($1,$1,'Họ Bên Một','public',true)`, [SLUG_A]);
  await poolA.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4), ($5,$2,$6,$4)', [
    ID.aDead, SLUG_A, { name: 'Dương Văn Một', sex: 'm', born: '1890', died: '1960', gen: 1 }, 'test',
    ID.aLive, { name: 'Người Sống Một', sex: 'f', born: '1992', gen: 2, living: 'living' }]);
  await poolA.query("insert into members (email, name, role, status, family_id) values ($1,'eda','admin','active',$2)", [EDA, SLUG_A]);
  portA = await freePort();
  baseA = `http://127.0.0.1:${portA}`;
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DATABASE_URL: dbUrl(URL_, dbA), PORT: String(portA), HOST: '127.0.0.1', PUBLIC_URL: baseA, NODE_ENV: 'test', EDITORS: '' } });
  child.stderr.on('data', () => {});
  for (let i = 0; i < 100; i++) { try { if ((await fetch(baseA + '/api/version')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  cookieA = await sessionOf(baseA, EDA);
  cookieB.mgr = await sessionOf(baseB, MGR);
  cookieB.obj = await sessionOf(baseB, OBJ);
  childKey = crypto.createPrivateKey((await poolA.query('select private_key from server_keys where id = 1')).rows[0].private_key);
  fam.A = SLUG_A; fam.B = SLUG_B; fam.BN = SLUG_BN; fam.BO = SLUG_BO;
  A.dead = (await poolA.query('select uid from persons where id = $1', [ID.aDead])).rows[0].uid;
  A.live = (await poolA.query('select uid from persons where id = $1', [ID.aLive])).rows[0].uid;
  B.dead = (await poolB.query('select uid from persons where id = $1', [ID.bDead])).rows[0].uid;
  B.live = (await poolB.query('select uid from persons where id = $1', [ID.bLive])).rows[0].uid;
  B.dead2 = (await poolB.query('select uid from persons where id = $1', [ID.bDead2])).rows[0].uid;
  B.dead3 = (await poolB.query('select uid from persons where id = $1', [ID.bDead3])).rows[0].uid;
});
test.after(async () => {
  if (skip) return;
  if (child) child.kill();
  if (closeB) await closeB();
  await poolA?.end().catch(() => {});
  await poolB?.end().catch(() => {});
  const { Pool } = require('pg');
  const pg0 = new Pool({ connectionString: dbUrl(URL_, 'postgres'), max: 1 });
  for (const d of [dbA, dbB]) if (d) await pg0.query(`drop database if exists "${d}" with (force)`).catch(() => {});
  await pg0.end().catch(() => {});
});

test('a proposal from A is pending on both sides; the preview shows B\'s person as B publishes it', { skip }, async () => {
  const pv = await call(baseA, 'POST', '/api/fed/links/preview', { family: fam.A, person: (await poolA.query('select id from persons where uid = $1', [A.dead])).rows[0].id, url: `${baseB}/p/${B.dead}` }, cookieA);
  assert.equal(pv.status, 200, pv.text);
  assert.equal(pv.json.preview.name, 'Dương Văn Hai');
  assert.equal(pv.json.preview.host, new URL(baseB).host);
  const aId = (await poolA.query('select id from persons where uid = $1', [A.dead])).rows[0].id;
  const r = await call(baseA, 'POST', '/api/fed/links', { family: fam.A, person: aId, url: `${baseB}/p/${B.dead}`, note: 'Cùng tên, cùng năm sinh.' }, cookieA);
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.status, 'pending');
  assert.equal(r.json.sent, true, 'the proposal reached B now');
  linkIds.ab = r.json.id;
  const rowA = (await poolA.query('select * from person_links where id = $1', [r.json.id])).rows[0];
  assert.equal(rowA.status, 'pending');
  assert.equal(rowA.b_remote_uri, `${baseB}/p/${B.dead}`);
  assert.equal(rowA.remote_name, 'Dương Văn Hai');
  const rowB = await linkRowB(rowA.remote_key);
  assert.ok(rowB, 'B stored an incoming pending link');
  assert.equal(rowB.status, 'pending');
  assert.equal(rowB.a_remote_uri, `${baseA}/p/${A.dead}`);
  assert.equal(rowB.b_family, fam.B);
  assert.equal(rowB.b_person, ID.bDead);
  assert.ok(rowB.notice_until, 'the receiver has no manager decision yet: notice set (MGR decides)');
});

test('B\'s manager accepts: both sides show the link, with the other server\'s name and host', { skip }, async () => {
  const j = (await call(baseB, 'GET', `/api/links?family=${fam.B}`, undefined, cookieB.mgr)).json;
  const item = j.items.find((x) => x.incoming && x.status === 'pending');
  assert.ok(item, 'the manager sees the incoming link');
  assert.equal(item.can_decide, true);
  assert.equal(item.other_host, new URL(baseA).host);
  const ok = await call(baseB, 'POST', `/api/links/${item.id}/accept`, undefined, cookieB.mgr);
  assert.equal(ok.status, 200, ok.text);
  const rowA = (await poolA.query('select * from person_links where id = $1', [linkIds.ab])).rows[0];
  assert.equal(rowA.status, 'accepted', 'the answer came back to A at once');
  const showA = (await call(baseA, 'GET', `/api/links?family=${fam.A}`, undefined, cookieA)).json;
  const lineA = showA.items.find((x) => x.id === linkIds.ab);
  assert.equal(lineA.status, 'accepted');
  assert.equal(lineA.other_name, 'Dương Văn Hai');
  assert.equal(lineA.other_host, new URL(baseB).host);
  const showB = (await call(baseB, 'GET', `/api/links?family=${fam.B}`, undefined, cookieB.mgr)).json;
  const lineB = showB.items.find((x) => x.id === item.id);
  assert.equal(lineB.status, 'accepted');
  assert.equal(lineB.other_host, new URL(baseA).host);
  const hA = (await poolA.query("select new_value from history where person_id = $1 and field = 'lien_ket'", [rowA.a_person])).rows;
  assert.ok(hA.some((h) => String(h.new_value).includes(`Cùng một người với Dương Văn Hai (${new URL(baseB).host})`)), 'the history line on A');
});

test('without a manager: the 30-day notice ends (injected clock) and the link is accepted on both sides', { skip }, async () => {
  const { settleLinks } = require('../claim-engine');
  const aId = (await poolA.query('select id from persons where uid = $1', [A.dead])).rows[0].id;
  const r = await call(baseA, 'POST', '/api/fed/links', { family: fam.A, person: aId, url: `${baseB}/p/${B.dead2}` }, cookieA);
  assert.equal(r.status, 201, r.text);
  const rowA = (await poolA.query('select * from person_links where id = $1', [r.json.id])).rows[0];
  const rowB = await linkRowB(rowA.remote_key);
  assert.equal(rowB.b_family, fam.BN);
  assert.equal(rowB.status, 'pending');
  const early = await settleLinks(poolB, Date.now());
  assert.equal(early.accepted, 0, 'not before the notice ends');
  assert.equal((await linkRowB(rowA.remote_key)).status, 'pending');
  await settleLinks(poolB, Date.now() + 31 * DAY);
  assert.equal((await linkRowB(rowA.remote_key)).status, 'accepted', 'accepted by rule no_objection on B');
  assert.equal((await poolA.query('select status from person_links where id = $1', [r.json.id])).rows[0].status, 'accepted', 'and A shows it');
  linkIds.notice = r.json.id;
});

test('an objection keeps the link pending until a manager decides', { skip }, async () => {
  const { settleLinks } = require('../claim-engine');
  const aId = (await poolA.query('select id from persons where uid = $1', [A.dead])).rows[0].id;
  const r = await call(baseA, 'POST', '/api/fed/links', { family: fam.A, person: aId, url: `${baseB}/p/${B.dead3}` }, cookieA);
  assert.equal(r.status, 201, r.text);
  const rowA = (await poolA.query('select * from person_links where id = $1', [r.json.id])).rows[0];
  const idB = (await linkRowB(rowA.remote_key)).id;
  const o = await call(baseB, 'POST', `/api/links/${idB}/object`, { reason: 'Đây là hai người khác nhau theo sổ cũ.' }, cookieB.obj);
  assert.equal(o.status, 200, o.text);
  await settleLinks(poolB, Date.now() + 31 * DAY);
  assert.equal((await linkRowB(rowA.remote_key)).status, 'pending', 'stays pending: an objection is on it');
  assert.equal((await poolA.query('select status from person_links where id = $1', [r.json.id])).rows[0].status, 'pending');
  const item = (await call(baseB, 'GET', `/api/links?family=${fam.BO}`, undefined, cookieB.obj)).json.items.find((x) => x.id === idB);
  assert.equal(item.stage, 'objected');
});

test('a living person is refused on both sides: the preview, the proposal, and a forged message to B', { skip }, async () => {
  const aId = (await poolA.query('select id from persons where uid = $1', [A.dead])).rows[0].id;
  const aLive = (await poolA.query('select id from persons where uid = $1', [A.live])).rows[0].id;
  const own = await call(baseA, 'POST', '/api/fed/links', { family: fam.A, person: aLive, url: `${baseB}/p/${B.dead}` }, cookieA);
  assert.equal(own.status, 400, 'A does not propose its living person');
  const theirs = await call(baseA, 'POST', '/api/fed/links/preview', { family: fam.A, person: aId, url: `${baseB}/p/${B.live}` }, cookieA);
  assert.equal(theirs.status, 400, 'A cannot show B\'s living person: B does not publish it');
  const before = (await poolB.query("select count(*)::int n from person_links where a_remote_uri = $1", [`${baseA}/p/${A.dead}`])).rows[0].n;
  const forged = await inboxB({ type: 'link_proposal', id: crypto.randomUUID(), sender: baseA, from_person_uri: `${baseA}/p/${A.dead}`, to_person_uid: B.live, note: '' });
  assert.equal(forged.status, 400, 'B refuses a proposal for its living person, even when signed');
  const after = (await poolB.query("select count(*)::int n from person_links where a_remote_uri = $1", [`${baseA}/p/${A.dead}`])).rows[0].n;
  assert.equal(after, before, 'and stores nothing');
});

test('a bad signature is refused with 401 and stores nothing', { skip }, async () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const id = crypto.randomUUID();
  const res = await inboxB({ type: 'link_proposal', id, sender: baseA, from_person_uri: `${baseA}/p/${A.dead}`, to_person_uid: B.dead, note: '' },
    { key: privateKey });
  assert.equal(res.status, 401, JSON.stringify(res.json));
  assert.equal(await linkRowB(id), undefined);
});

test('removing a link on A tells B: the row goes on both sides', { skip }, async () => {
  const rowA = (await poolA.query('select * from person_links where id = $1', [linkIds.ab])).rows[0];
  const rowB = await linkRowB(rowA.remote_key);
  assert.ok(rowB);
  const del = await call(baseA, 'DELETE', `/api/links/${linkIds.ab}`, undefined, cookieA);
  assert.equal(del.status, 200, del.text);
  assert.equal((await poolA.query('select id from person_links where id = $1', [linkIds.ab])).rowCount, 0);
  assert.equal(await linkRowB(rowA.remote_key), undefined, 'B removed its side too');
});

test('the receiving side removes a link: the proposer\'s row goes too', { skip }, async () => {
  const aId = (await poolA.query('select id from persons where uid = $1', [A.dead])).rows[0].id;
  const r = await call(baseA, 'POST', '/api/fed/links', { family: fam.A, person: aId, url: `${baseB}/p/${B.dead}` }, cookieA);
  assert.equal(r.status, 201, r.text);
  const rowA = (await poolA.query('select * from person_links where id = $1', [r.json.id])).rows[0];
  const rowB = await linkRowB(rowA.remote_key);
  assert.ok(rowB, 'B has it');
  const del = await call(baseB, 'DELETE', `/api/links/${rowB.id}`, undefined, cookieB.mgr);
  assert.equal(del.status, 200, del.text);
  assert.equal(await linkRowB(rowA.remote_key), undefined);
  assert.equal((await poolA.query('select id from person_links where id = $1', [r.json.id])).rowCount, 0, 'A removed its side too');
});

test('a copy of a tree takes no link: the copy\'s person cannot propose', { skip }, async () => {
  const f = await call(baseB, 'POST', '/api/fed/follows', { address: `${baseA}/${SLUG_A}`, mode: 'mirror' }, cookieB.mgr);
  assert.equal(f.status, 201, f.text);
  const local = (await poolB.query('select local_id from fed_map where family_id = $1 and kind = $2 and remote_id = $3', [SLUG_A, 'person', A.dead])).rows[0];
  assert.ok(local, 'the copy knows A\'s person');
  const r = await call(baseB, 'POST', '/api/fed/links', { family: SLUG_A, person: local.local_id, url: `${baseA}/p/${A.dead}` }, cookieB.mgr);
  assert.equal(r.status, 409, r.text);
});

test('the profile address /p/<uid> redirects to the person page on this server', { skip }, async () => {
  const r = await call(baseB, 'GET', `/p/${B.dead}`);
  assert.equal(r.status, 302, r.text);
  assert.equal(r.headers.get('location'), `/#/t/${(await poolB.query('select uid from families where id=$1', [SLUG_B])).rows[0].uid.replace(/-/g, '').slice(0, 12)}/person/${ID.bDead}`);
  assert.equal((await call(baseB, 'GET', `/p/${crypto.randomUUID()}`)).status, 404);
});
