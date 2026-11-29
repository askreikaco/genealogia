// Federation F1c: the 90-day grace, against two real instances (as fed-follow.test.js): the HOME runs in this process, the
// COPY is a separate server.js on a second scratch DB (GP_TEST_DATABASE_URL). The clock is injected: the grace functions take
// nowMs, and "the home is down" is a remote_follows.home_url that answers nothing (port 1) until the home is back.
// Covers: 89 days -> not orphaned, claims refused; 90 days -> orphaned, a tree and a profile claim open; a granted claim
// makes the copy editable and sync keeps polling; the home back -> local changes go to the home inbox as góp ý (a refused
// one is kept as rejected), the copy is read-only again and resynced, open claims are withdrawn (home_returned), its
// managers are told; a copy never claimed just un-orphans. Skipped without GP_TEST_DATABASE_URL (the pure part always runs).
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
const G = require('../fed-grace');

const DAY = 86400e3;
const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const SLUG = `fgr-${TAG}`;
const HOME_NAME = 'Dương Văn Một';
const EDIT_NAME = 'Dương Văn Ba';
const EVID = 'Sổ gia phả bản chép tay, trang 3, năm 1960 do ông nội viết lại.';
const PDF = { name: 'so-gia-pha.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4 ban thu').toString('base64') };
const MANAGER = `fg.manager.${TAG}@example.test`;   // claims the tree and manages the copy
const PROFILE = `fg.profile.${TAG}@example.test`;   // claims one profile: open when the home returns
const DEAD_ORIGIN = 'http://127.0.0.1:1';           // answers nothing: the home is down
const IDS = { dead: 'F' + TAG + 'd', child: 'F' + TAG + 'c' };
let poolA, poolB, child, baseA, baseB, closeA, cookieM, cookieP, portB, dbB, fam = {}, claimId, profileClaimId;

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
const copyRow = () => poolB.query('select * from families where id = $1', [SLUG]).then((r) => r.rows[0]);
const followRow = () => poolB.query('select * from remote_follows where local_family_id = $1', [SLUG]).then((r) => r.rows[0]);
const setDown = (down) => poolB.query('update remote_follows set home_url = $2 where local_family_id = $1', [SLUG, down ? DEAD_ORIGIN : baseA]);
const setLastOk = (ms) => poolB.query('update remote_follows set last_ok_at = $2 where local_family_id = $1', [SLUG, new Date(ms)]);
const famList = (j) => (Array.isArray(j) ? j : j?.families || j?.items || []);
const personId = async (name) => (await poolB.query("select id from persons where family_id = $1 and data->>'name' = $2 and not deleted", [SLUG, name])).rows[0]?.id;

test('the pure rules: the grace is FED_GRACE_DAYS (default 90); the 90th day is the first orphaned day', () => {
  assert.equal(G.graceDays({}), 90);
  assert.equal(G.graceDays({ FED_GRACE_DAYS: '30' }), 30);
  assert.equal(G.graceDays({ FED_GRACE_DAYS: 'nhiều' }), 90, 'not a number: the default');
  assert.equal(G.graceDays({ FED_GRACE_DAYS: '0' }), 90, 'not positive: the default');
  const now = 1e12;
  assert.equal(G.isOrphanDue(now - 89 * DAY, now, 90 * DAY), false);
  assert.equal(G.isOrphanDue(now - 90 * DAY, now, 90 * DAY), true);
  assert.equal(G.isOrphanDue(null, now, 90 * DAY), false);
  assert.equal(G.claimBlock({ read_only: true, orphaned_at: null }), 'Đây là bản sao; quản lý thuộc về cây gốc.');
  assert.equal(G.claimBlock({ read_only: true, orphaned_at: new Date() }), null);
  assert.equal(G.claimBlock({ read_only: false }), null);
  assert.equal(G.personDiff({ name: 'A', born: '1950' }, { name: 'A', born: '1950' }), null);
  assert.deepEqual(G.personDiff({ name: 'B' }, { name: 'A' }), { name: 'B' });
});

test.before(async () => {
  if (skip) return;
  const { Pool } = require('pg');
  const pg0 = new Pool({ connectionString: dbUrl(URL_, 'postgres'), max: 1 });
  dbB = `giapha_fgr_${TAG}`;
  await pg0.query(`create database "${dbB}"`);
  await pg0.end();
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.EDITORS = '';
  const { app, pool } = require('../server');
  poolA = pool;
  await migrate(poolA);
  await poolA.query(`insert into families (id, slug, name, visibility, allow_mirrors) values ($1,$1,'Họ đầu nguồn F1c','public',true)`, [SLUG]);
  const ins = (id, data) => poolA.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4)', [id, SLUG, data, 'test']);
  await ins(IDS.dead, { name: HOME_NAME, sex: 'm', born: '1950', died: '1990', gen: 1, phone: '0901234567' });
  await ins(IDS.child, { name: 'Dương Thị Con', sex: 'f', born: '1975', died: '2010', gen: 2, parent: IDS.dead });
  await poolA.query(`insert into events (id, family_id, person_id, type, date_text, description) values ($1,$2,$3,'mat','1990','Mất ở Sài Gòn')`, ['E' + TAG + 'ab12', SLUG, IDS.dead]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  baseA = `http://127.0.0.1:${srv.address().port}`;
  process.env.PUBLIC_URL = baseA;
  closeA = () => new Promise((r) => srv.close(r));
  poolB = new Pool({ connectionString: dbUrl(URL_, dbB), max: 3 });
  await migrate(poolB);
  portB = await freePort();
  baseB = `http://127.0.0.1:${portB}`;
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DATABASE_URL: dbUrl(URL_, dbB), PORT: String(portB), HOST: '127.0.0.1', PUBLIC_URL: baseB, NODE_ENV: 'test' } });
  child.stderr.on('data', () => {});
  for (let i = 0; i < 100; i++) { try { if ((await fetch(baseB + '/api/version')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  cookieM = (await call(baseB, 'POST', '/api/test/session', { email: MANAGER, name: 'Người quản lý' })).headers.get('set-cookie').split(';')[0];
  cookieP = (await call(baseB, 'POST', '/api/test/session', { email: PROFILE, name: 'Người nhận hồ sơ' })).headers.get('set-cookie').split(';')[0];
  fam.uid = (await poolA.query('select uid from families where id = $1', [SLUG])).rows[0].uid;
});
test.after(async () => {
  if (skip) return;
  if (child) child.kill();
  if (closeA) await closeA();
  for (const t of ['events', 'stories', 'sources', 'parent_child', 'couple', 'persons']) await poolA?.query(`delete from ${t} where family_id = $1`, [SLUG]).catch(() => {});
  await poolA?.query('delete from fed_changes where family_id = $1', [SLUG]).catch(() => {});
  await poolA?.query('delete from suggestions where family_id = $1', [SLUG]).catch(() => {});
  await poolA?.query('delete from families where id = $1', [SLUG]).catch(() => {});
  await poolA?.end().catch(() => {});
  await poolB?.end().catch(() => {});
  const { Pool } = require('pg');
  const pg0 = new Pool({ connectionString: dbUrl(URL_, 'postgres'), max: 1 });
  await pg0.query(`drop database if exists "${dbB}" with (force)`).catch(() => {});
  await pg0.end().catch(() => {});
});

test('the copy: followed (follow mode), read-only, the home is reachable', { skip }, async () => {
  const r = await call(baseB, 'POST', '/api/fed/follows', { address: `${baseA}/${SLUG}`, mode: 'follow' }, cookieM);
  assert.equal(r.status, 201, r.text);
  const f = await copyRow();
  assert.equal(f.read_only, true);
  assert.equal(f.orphaned_at, null);
  assert.ok((await followRow()).last_ok_at, 'the first sync is recorded');
});

test('89 days without an answer: not orphaned, and a tree claim is still refused as a copy', { skip }, async () => {
  const now = Date.now();
  await setLastOk(now - 89 * DAY);
  assert.equal(await G.flipDue(poolB, { nowMs: now }), 0);
  assert.equal((await copyRow()).orphaned_at, null, 'not yet');
  const tree = await call(baseB, 'POST', `/api/claims?family=${SLUG}`, { relation: 'con_chau', evidence: EVID, file: PDF }, cookieM);
  assert.equal(tree.status, 409, tree.text);
  assert.equal(tree.json.error, 'Đây là bản sao; quản lý thuộc về cây gốc.');
  const list = famList((await call(baseB, 'GET', '/api/families', undefined, cookieM)).json);
  assert.equal(list.find((x) => x.slug === SLUG).orphaned_at, null, 'the banner is not shown yet');
});

test('90 days without an answer: orphaned (the banner), and a tree and a profile claim are open', { skip }, async () => {
  const now = Date.now();
  await setDown(true);
  await setLastOk(now - 90 * DAY);
  assert.equal(await G.flipDue(poolB, { nowMs: now }), 1);
  const f = await copyRow();
  assert.ok(f.orphaned_at, 'orphaned_at is set');
  assert.equal(f.read_only, true, 'still read-only until a claim is granted');
  const list = famList((await call(baseB, 'GET', '/api/families', undefined, cookieM)).json);
  assert.ok(list.find((x) => x.slug === SLUG).orphaned_at, 'the family list carries the banner state');
  const st = await call(baseB, 'GET', `/api/claims?family=${SLUG}`, undefined, cookieM);
  assert.equal(st.json.can_claim, true, st.text);
  assert.equal(st.json.block, null);
  const ok = await call(baseB, 'POST', `/api/claims?family=${SLUG}`, { relation: 'con_chau', evidence: EVID, file: PDF }, cookieM);
  assert.equal(ok.status, 200, ok.text);
  claimId = ok.json.id;
  const write = await call(baseB, 'POST', `/api/events?family=${SLUG}`, { person_id: IDS.dead, type: 'sinh' }, cookieM);
  assert.equal(write.status, 409, 'the copy is still read-only until a claim is granted');
});

test('a profile claim on the orphaned copy opens through the same engine', { skip }, async () => {
  const pid = await personId('Dương Thị Con');
  assert.ok(pid, 'the copy has the child');
  const r = await call(baseB, 'POST', `/api/persons/${pid}/claims`, { evidence: EVID, file: PDF }, cookieP);
  assert.equal(r.status, 200, r.text);
  profileClaimId = r.json.id;
});

test('a granted claim makes the copy editable; the sync keeps polling the home', { skip }, async () => {
  await poolB.query("update tree_claims set notice_until = $2 where id = $1", [claimId, new Date(Date.now() - 1000)]);
  const st = await call(baseB, 'GET', `/api/claims?family=${SLUG}`, undefined, cookieM); // the sweep grants the notice-ended claim
  assert.equal(st.status, 200, st.text);
  const f = await copyRow();
  assert.equal(f.read_only, false, 'editable once granted');
  assert.ok(f.orphaned_at, 'still community-held: the home has not answered');
  const w = await call(baseB, 'POST', `/api/events?family=${SLUG}`, { op_id: crypto.randomUUID(), person_id: await personId(HOME_NAME), event: { type: 'sinh', title: '', date_text: '1975', description: 'Góp ý từ bản sao' } }, cookieM);
  assert.ok(w.status < 300, w.text);
  const before = (await followRow()).fail_count;
  const down = await call(baseB, 'POST', `/api/families/${SLUG}/follow/sync`, {}, cookieM); // the home is still down
  assert.equal(down.status, 502, down.text);
  assert.ok((await followRow()).fail_count > before, 'the copy keeps polling');
  assert.ok((await copyRow()).orphaned_at, 'not returned');
});

test('the home back: local changes arrive at its inbox as góp ý; a refused one is kept as rejected', { skip }, async () => {
  // local edits on the editable copy: a person's name, and an event the home will refuse (an unknown type)
  const pid = await personId(HOME_NAME);
  await poolB.query("update persons set data = data || $2::jsonb where id = $1", [pid, JSON.stringify({ name: EDIT_NAME })]);
  // a type the database accepts but the home refuses: a range that ends before it starts
  await poolB.query("insert into events (id, family_id, person_id, type, date_kind, date_from, date_to, date_text, description, people, sources) values ($1,$2,$3,'sinh','between','1990-05-01','1980-01-01','1980','Thử','[]','[]')",
    ['E' + TAG + 'bad1', SLUG, pid]);
  await setDown(false);
  const r = await call(baseB, 'POST', `/api/families/${SLUG}/follow/sync`, {}, cookieM);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.returned, true, 'the home answered: the copy went back to the home');
  const sent = (await poolA.query('select by_name, changes, status from suggestions where origin_server = $1 order by id', [baseB])).rows;
  assert.ok(sent.some((s) => s.changes?.name === EDIT_NAME), 'the name edit reached the home queue');
  assert.ok(sent.some((s) => s.changes?._ev?.action === 'add' && s.changes._ev.kind === 'event' && s.changes._ev.item?.date_text === '1975'), 'the new event reached the home queue');
  assert.ok(sent.every((s) => /\(bản sao\)$/.test(s.by_name)), 'marked from the copy');
  const rejected = (await poolB.query("select status, result_note from fed_outbox where family_id = $1 and status = 'rejected'", [SLUG])).rows;
  assert.equal(rejected.length, 1, 'the refused one is recorded');
  assert.ok(rejected[0].result_note, 'with the home reason');
});

test('the home back: the copy is read-only again, resynced to the home, and its orphaned flag is cleared', { skip }, async () => {
  const f = await copyRow();
  assert.equal(f.read_only, true);
  assert.equal(f.orphaned_at, null);
  assert.equal((await poolB.query('select data->>\'name\' n from persons where family_id = $1 and data->>\'born\' = \'1950\'', [SLUG])).rows[0].n, HOME_NAME, 'the name is back to the home');
  const w = await call(baseB, 'POST', `/api/events?family=${SLUG}`, { person_id: IDS.dead, event: { type: 'sinh', title: '', date_text: '1999' } }, cookieM);
  assert.equal(w.status, 409, 'read-only again');
  await assert.rejects(poolB.query("update persons set data = '{}' where family_id = $1", [SLUG]), (e) => e.code === 'GP409');
});

test('the home back: open claims on the copy are withdrawn (rule home_returned); the granted one stays', { skip }, async () => {
  const p = (await poolB.query('select status, decided_by from tree_claims where id = $1', [profileClaimId])).rows[0];
  assert.equal(p.status, 'withdrawn');
  assert.equal(p.decided_by, 'rule:home_returned');
  const ev = (await poolB.query('select rule from claim_events where claim_id = $1 order by id desc limit 1', [profileClaimId])).rows[0];
  assert.equal(ev.rule, 'home_returned');
  assert.equal((await poolB.query('select status from tree_claims where id = $1', [claimId])).rows[0].status, 'approved');
});

test('the home back: the managers are told in the app; the withdrawn claimant too', { skip }, async () => {
  const mgr = (await poolB.query('select body from notices where email = $1 and family_id = $2', [MANAGER, SLUG])).rows.map((x) => x.body);
  assert.ok(mgr.includes(G.HOME_BACK_NOTICE), 'the managers\' notice');
  const pr = (await poolB.query('select body from notices where email = $1 and family_id = $2', [PROFILE, SLUG])).rows.map((x) => x.body);
  assert.ok(pr.includes(G.CLAIM_WITHDRAWN_NOTICE));
  assert.equal(G.HOME_BACK_NOTICE, 'Cây gốc đã hoạt động lại; thay đổi của bạn đã được gửi về dưới dạng góp ý.');
});

test('a copy never claimed just un-orphans: no góp ý, no managers\' notice, read-only as before', { skip }, async () => {
  const before = (await poolA.query('select count(*)::int n from suggestions where origin_server = $1', [baseB])).rows[0].n;
  await setDown(true);
  await setLastOk(Date.now() - 90 * DAY);
  assert.equal(await G.flipDue(poolB, { nowMs: Date.now() }), 1);
  await setDown(false);
  const r = await call(baseB, 'POST', `/api/families/${SLUG}/follow/sync`, {}, cookieM);
  assert.equal(r.status, 200, r.text);
  const f = await copyRow();
  assert.equal(f.orphaned_at, null);
  assert.equal(f.read_only, true);
  const after = (await poolA.query('select count(*)::int n from suggestions where origin_server = $1', [baseB])).rows[0].n;
  assert.equal(after, before, 'nothing sent');
});

test('the pure helpers: the home state keeps the last item per id and drops tombstones', () => {
  const pages = [{ items: [{ kind: 'person', uid: 'u1', data: { name: 'A' } }, { kind: 'event', id: 'E1', person_uid: 'u1' }] },
    { items: [{ kind: 'person', uid: 'u1', data: { name: 'B' } }, { kind: 'event', id: 'E1', deleted: true }] }];
  const s = G.homeState(pages);
  assert.equal(s.persons.get('u1').data.name, 'B');
  assert.equal(s.events.has('E1'), false);
});
