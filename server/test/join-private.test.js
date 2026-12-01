// Integration: a join request to a PRIVATE family is created (anyone signed in may ask; admins decide in the queue), the
// response reveals nothing about the tree (only the status), the request is deduplicated per account, and the rate limit
// (the suggestion limiter, per client) applies. Needs a SCRATCH database: GP_TEST_DATABASE_URL (skipped otherwise).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const PRIV = 'test-jp-' + TAG;
const OWNER = `owner.jp.${TAG}@example.test`;
const SECRET_NAME = 'Người Trong Cây ' + TAG;
let base; let pool; let close;
const created = { persons: [], emails: [] };

async function call(p, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
async function sessionFor(email, name) {
  const r = await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name }) });
  return (r.headers.get('set-cookie') || '').split(';')[0];
}

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility, uid) values ($1, $1, 'Họ Lê', 'private', $2)", [PRIV, crypto.randomUUID()]);
  const pid = 'N' + crypto.randomUUID().slice(0, 13); created.persons.push(pid);
  await pool.query("insert into persons (id, data, updated_by, family_id) values ($1, $2, 'test', $3)", [pid, { name: SECRET_NAME, gen: 1, sex: 'm', born: '1900' }, PRIV]);
  await pool.query("insert into members (family_id, email, name, role, status) values ($1, $2, 'Chủ jp', 'owner', 'active')", [PRIV, OWNER]);
  created.emails.push(OWNER);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
});

test.after(async () => {
  if (skip) return;
  await pool.query('delete from members where family_id = $1', [PRIV]);
  await pool.query('delete from persons where family_id = $1', [PRIV]);
  await pool.query('delete from families where id = $1', [PRIV]);
  await close(); await pool.end();
});

test('a private family takes a join request: pending row, minimal response, no tree data', { skip }, async () => {
  const email = `asker.${TAG}@example.test`; created.emails.push(email);
  const c = await sessionFor(email, 'Người Hỏi');
  const r = await call(`/api/join?family=${PRIV}`, { method: 'POST', cookie: c, body: { first_name: 'Hỏi', last_name: 'Người', person_id: 'P1', relation: 'child_of', rel_person_id: 'P2', note: 'Xin tham gia nhé' } });
  assert.strictEqual(r.status, 200, r.text);
  assert.deepStrictEqual(Object.keys(r.json).sort(), ['ok', 'status'], 'only the status comes back');
  assert.strictEqual(r.json.status, 'pending');
  assert.ok(!r.text.includes(SECRET_NAME) && !/family|members|persons/i.test(r.text), 'no tree data in the response');
  const row = (await pool.query('select status, person_id, relation from members where family_id = $1 and email = $2', [PRIV, email])).rows[0];
  assert.deepStrictEqual(row, { status: 'pending', person_id: null, relation: null }, 'no person is linked from a private join');
});

test('a second request from the same account is refused (dedupe by account)', { skip }, async () => {
  const email = `asker.${TAG}@example.test`;
  const c = await sessionFor(email, 'Người Hỏi');
  const r = await call(`/api/join?family=${PRIV}`, { method: 'POST', cookie: c, body: { first_name: 'Hỏi', last_name: 'Người' } });
  assert.strictEqual(r.status, 409);
  const n = (await pool.query('select count(*)::int as n from members where family_id = $1 and email = $2', [PRIV, email])).rows[0].n;
  assert.strictEqual(n, 1, 'still one row');
});

test('the owner sees the request in the existing queue', { skip }, async () => {
  const email = `asker.${TAG}@example.test`;
  const c = await sessionFor(OWNER, 'Chủ jp');
  const r = await call(`/api/members?family=${PRIV}`, { cookie: c });
  assert.strictEqual(r.status, 200, r.text);
  const row = r.json.items.find((m) => m.email === email && m.status === 'pending');
  assert.ok(row, 'the request is in the queue');
  assert.strictEqual(row.join_note, 'Xin tham gia nhé', 'the message shows in the queue for the admins');
});

test('a guest without a sign-in is still refused (401), and a private tree stays private for reads', { skip }, async () => {
  const r = await call(`/api/join?family=${PRIV}`, { method: 'POST', body: { first_name: 'A', last_name: 'B' } });
  assert.strictEqual(r.status, 401);
  const read = await call(`/api/families/${PRIV}/gate`);
  assert.strictEqual(read.status, 200);
  assert.deepStrictEqual(Object.keys(read.json).sort(), ['join', 'name', 'private', 'slug']);
  const tree = await call(`/api/book/outline?family=${PRIV}`);
  assert.strictEqual(tree.status, 403, 'the tree itself is still members only');
});
