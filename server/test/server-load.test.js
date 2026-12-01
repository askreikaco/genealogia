// Server load (principle §8): ETag + 304 on per-user reads, no-store kept on the calendar token, immutable versioned
// assets, the export job queue (start, status, result, owner only), and the per-account rate limit (429 + Retry-After).
// Needs a SCRATCH database (GP_TEST_DATABASE_URL); skipped otherwise.
'use strict';
process.env.NODE_ENV = 'test';
process.env.GP_RATE_WRITE = '3'; // small, so the 429 test is quick; exports and searches stay off (unset under test)
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `load-${TAG}`;
const MEMBER = `ld.member.${TAG}@example.test`;
const OTHER = `ld.other.${TAG}@example.test`;
const A = 'P' + TAG.toUpperCase().slice(0, 4) + '1';
let base, pool, close, memberCookie, otherCookie;

async function call(method, p, { body, cookie, headers } = {}) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(headers || {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}
const session = async (email) => (await call('POST', '/api/test/session', { body: { email, name: email } })).headers.get('set-cookie').split(';')[0];

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Họ thử tải','private')", [FAM]);
  await pool.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4)', [A, FAM, { name: 'Nguyễn Văn Tải', sex: 'm', born: '1950', died: '2000' }, 'test']);
  await pool.query("insert into members (email, name, family_id, role, status) values ($1,'Thành viên',$2,'member','active')", [MEMBER, FAM]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  memberCookie = await session(MEMBER);
  otherCookie = await session(OTHER);
});
test.after(async () => {
  if (skip || !pool) return;
  await pool.query('delete from persons where family_id = $1', [FAM]);
  await pool.query('delete from members where family_id = $1', [FAM]);
  await pool.query('delete from cal_tokens where family_id = $1', [FAM]).catch(() => {});
  await pool.query('delete from families where id = $1', [FAM]);
  await close(); await pool.end();
});

test('per-user read: strong ETag, private no-cache, 304 on If-None-Match, 200 again when the data changes', { skip }, async () => {
  const p = `/api/persons?family=${FAM}`;
  const r1 = await call('GET', p, { cookie: memberCookie });
  assert.equal(r1.status, 200);
  const tag = r1.headers.get('etag');
  assert.match(tag, /^"[\w-]{20,}"$/, 'a strong ETag (no W/)');
  assert.equal(r1.headers.get('cache-control'), 'private, no-cache');
  assert.match(r1.headers.get('vary') || '', /cookie/i);
  const r2 = await call('GET', p, { cookie: memberCookie, headers: { 'if-none-match': tag } });
  assert.equal(r2.status, 304, 'unchanged -> 304');
  assert.equal(r2.text, '');
  await pool.query("update persons set data = data || '{\"born\":\"1951\"}', version = version + 1 where id = $1", [A]);
  const r3 = await call('GET', p, { cookie: memberCookie, headers: { 'if-none-match': tag } });
  assert.equal(r3.status, 200, 'changed -> full body');
  assert.notEqual(r3.headers.get('etag'), tag);
  // a guest is not served the member's copy (403 on a private family, even with the member's tag)
  const g = await call('GET', p, { headers: { 'if-none-match': tag } });
  assert.equal(g.status, 403); assert.notEqual(g.headers.get('cache-control'), 'private, no-cache');
  const me = await call('GET', '/api/me', { cookie: memberCookie });
  assert.equal(me.headers.get('cache-control'), 'private, no-cache'); assert.ok(me.headers.get('etag'));
});

test('sensitive routes keep no-store: the calendar token, the version check', { skip }, async () => {
  const t = await call('GET', `/api/cal-token?family=${FAM}`, { cookie: memberCookie });
  assert.equal(t.status, 200);
  assert.equal(t.headers.get('cache-control'), 'no-store');
  assert.equal((await call('GET', '/api/version')).headers.get('cache-control'), 'no-store');
});

test('static: ?v=<build> or a hashed name is immutable; index.html and sw.js stay no-cache', { skip }, async () => {
  const imm = 'public, max-age=31536000, immutable';
  const js = fs.readdirSync(path.join(__dirname, '..', '..', 'web', 'js')).find((x) => x.endsWith('.js'));
  assert.equal((await call('GET', `/js/${js}?v=abc123`)).headers.get('cache-control'), imm);
  assert.equal((await call('GET', `/js/${js}`)).headers.get('cache-control'), 'no-cache');
  assert.equal((await call('GET', '/')).headers.get('cache-control'), 'no-cache');
  assert.equal((await call('GET', '/index.html?v=abc123')).headers.get('cache-control'), 'no-cache', 'index.html is never immutable');
  assert.equal((await call('GET', '/sw.js?v=abc123')).headers.get('cache-control'), 'no-cache', 'sw.js is never immutable');
  const HC = require('../http-cache');
  const res = { req: { query: {} }, h: {}, setHeader(k, v) { this.h[k] = v; } };
  HC.staticCache(res, '/srv/web/js/app.3f9a2c1b.js'); assert.equal(res.h['Cache-Control'], imm, 'hashed name');
});

test('export job: 202 job_id -> status -> result; owner only; members only', { skip }, async () => {
  const start = await call('POST', '/api/gedcom/jobs', { cookie: memberCookie, body: { family: FAM } });
  assert.equal(start.status, 202); assert.ok(start.json.job_id);
  const id = start.json.job_id;
  let st;
  for (let i = 0; i < 100; i++) { st = await call('GET', `/api/jobs/${id}`, { cookie: memberCookie }); if (st.json.status === 'done' || st.json.status === 'error') break; await new Promise((r) => setTimeout(r, 20)); }
  assert.equal(st.status, 200); assert.equal(st.json.status, 'done'); assert.equal(st.json.progress, 100);
  const out = await call('GET', `/api/jobs/${id}/result`, { cookie: memberCookie });
  assert.equal(out.status, 200);
  assert.match(out.text, /^0 HEAD/); assert.match(out.text, /Tải/);
  assert.match(out.headers.get('content-disposition'), /\.ged"/);
  // the same file as the synchronous download (small tree: inline)
  const sync = await call('GET', `/api/gedcom?family=${FAM}`, { cookie: memberCookie });
  assert.equal(sync.status, 200); assert.equal(sync.text.replace(/\d{1,2} [A-Z]{3} \d{4}|\d\d:\d\d:\d\d/g, ''), out.text.replace(/\d{1,2} [A-Z]{3} \d{4}|\d\d:\d\d:\d\d/g, ''));
  // another account: 404 on status and result; a guest cannot start one; a non-member gets 403
  assert.equal((await call('GET', `/api/jobs/${id}`, { cookie: otherCookie })).status, 404);
  assert.equal((await call('GET', `/api/jobs/${id}/result`, { cookie: otherCookie })).status, 404);
  assert.equal((await call('GET', `/api/jobs/${id}`)).status, 404);
  assert.equal((await call('POST', '/api/gedcom/jobs', { body: { family: FAM } })).status, 401);
  assert.equal((await call('POST', '/api/gedcom/jobs', { cookie: otherCookie, body: { family: FAM } })).status, 403);
  assert.equal((await call('POST', `/api/families/${FAM}/package/jobs`, { cookie: otherCookie })).status, 403);
  // removed from the family after the export: the finished result is refused
  await pool.query("update members set status = 'removed' where family_id = $1 and email = $2", [FAM, MEMBER]);
  assert.equal((await call('GET', `/api/jobs/${id}/result`, { cookie: memberCookie })).status, 403);
  await pool.query("update members set status = 'active' where family_id = $1 and email = $2", [FAM, MEMBER]);
  // the package as a job
  const pk = await call('POST', `/api/families/${FAM}/package/jobs`, { cookie: memberCookie });
  assert.equal(pk.status, 202);
  const JOBS = require('../jobs');
  await JOBS.queue.get(pk.json.job_id).done;
  const zip = await fetch(`${base}/api/jobs/${pk.json.job_id}/result`, { headers: { cookie: memberCookie } });
  assert.equal(zip.status, 200); assert.equal(zip.headers.get('content-type'), 'application/zip');
  assert.equal(Buffer.from(await zip.arrayBuffer()).subarray(0, 2).toString(), 'PK');
});

test('queue: one job at a time, results expire after the TTL', { skip }, async () => {
  const { createQueue } = require('../jobs');
  const q = createQueue({ concurrency: 1, ttlMs: 50 });
  let live = 0; let peak = 0;
  const run = async () => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 10)); live--; return { body: 'x', type: 'text/plain', filename: 'x' }; };
  const js = [1, 2, 3].map(() => q.start({ owner: 'o', kind: 't', run, check: async () => true }));
  assert.equal(q.start({ owner: 'o', kind: 't', run, check: async () => true }), null, 'at most 3 open per account');
  await Promise.all(js.map((j) => j.done));
  assert.equal(peak, 1, 'never two at once');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(q.get(js[0].id), null, 'expired');
  // the synchronous download of a large tree goes through the shared queue and leaves no job behind
  const JOBS = require('../jobs');
  const r = await JOBS.runSync({ size: JOBS.SYNC_INLINE_MAX, kind: 't', run });
  assert.equal(r.body, 'x'); assert.equal([...JOBS.queue.jobs.values()].filter((j) => j.owner === 'sync').length, 0);
});

test('rate limit: writes over the limit get 429 with Retry-After; sync (/api/ops) and reads are exempt', { skip }, async () => {
  const cookie = await session(`ld.rl.${TAG}@example.test`);
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await call('PUT', '/api/me/prefs', { cookie, body: {} })).status);
  assert.deepEqual(codes.slice(0, 3).map((c) => c === 429), [false, false, false], `first three pass: ${codes}`);
  const r = await call('PUT', '/api/me/prefs', { cookie, body: {} });
  assert.equal(r.status, 429);
  assert.match(r.headers.get('retry-after'), /^\d+$/);
  assert.ok(Number(r.headers.get('retry-after')) >= 1);
  // another account has its own bucket; reads and the sync endpoint are not limited
  assert.notEqual((await call('PUT', '/api/me/prefs', { cookie: otherCookie, body: {} })).status, 429);
  assert.equal((await call('GET', '/api/me', { cookie })).status, 200);
  assert.notEqual((await call('POST', `/api/ops?family=${FAM}`, { cookie, body: { ops: [] } })).status, 429);
  const RL = require('../rate-limit');
  assert.equal(RL.classOf({ path: '/healthz', method: 'GET', query: {} }), null);
  assert.equal(RL.classOf({ path: '/api/gedcom', method: 'GET', query: {} }), 'export');
  assert.equal(RL.classOf({ path: '/api/families', method: 'GET', query: { q: 'ng' } }), 'search');
  assert.equal(RL.classOf({ path: '/api/families', method: 'GET', query: {} }), null);
});
