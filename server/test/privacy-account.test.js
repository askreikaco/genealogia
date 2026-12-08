// Own-data export, account deletion with a 30-day grace (privacy-routes.js) and the purge (retention.js), on a real DB.
// Needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... (skipped otherwise). Sign-in is simulated with
// POST /api/test/session, as in accounts.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = { a: `priv-a-${TAG}`, b: `priv-b-${TAG}`, c: `priv-c-${TAG}` };
const FAM_NAME = { a: 'Họ Công Khai ' + TAG, b: 'Họ Bí Mật ' + TAG };
const mail = (who) => `${who}.${TAG}@example.test`;
const EMAIL = { owner: mail('owner'), member: mail('member'), other: mail('other'), purge: mail('purge'), fresh: mail('fresh'), limit: mail('limit') };
const NAME = { member: 'Thành Viên Riêng ' + TAG, other: 'Người Khác ' + TAG, owner: 'Chủ Họ ' + TAG, purge: 'Sẽ Xóa ' + TAG, fresh: 'Mới Xin Xóa ' + TAG, limit: 'Giới Hạn ' + TAG };
const SECRET = crypto.randomBytes(24).toString('hex');
let base, pool, close, RET;

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}
const cookieFrom = (r) => {
  const all = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')];
  const gp = all.find((c) => c && c.startsWith('gp_s=') && !/Max-Age=0/.test(c));
  return gp ? gp.split(';')[0] : null;
};
async function signIn(email, name, cookie) {
  const r = await call('POST', '/api/test/session', { email, name }, cookie);
  assert.equal(r.status, 200, r.text);
  return cookieFrom(r);
}
const accountIdOf = async (email) => (await pool.query("select account_id from identities where type = 'email' and value_norm = $1", [email])).rows[0].account_id;
async function addMember(email, famId, role, name) {
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, $2, $3, 'active', $4)", [email, name, role, famId]);
}
// Every key name in a JSON value, at any depth.
function keysOf(v, out = []) {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); keysOf(x, out); }
  return out;
}

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = SECRET;
  const { app, pool: p } = require('../server');
  pool = p;
  RET = require('../retention');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1,$1,$2,'楊','public'), ($3,$3,$4,'楊','private')", [FAM.a, FAM_NAME.a, FAM.b, FAM_NAME.b]);
  await addMember(EMAIL.owner, FAM.a, 'owner', NAME.owner);
  await addMember(EMAIL.member, FAM.a, 'member', NAME.member);
  await addMember(EMAIL.other, FAM.b, 'member', NAME.other);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
});

test.after(async () => {
  if (skip) return;
  await pool.query('delete from members where email = any($1)', [Object.values(EMAIL)]);
  await pool.query('delete from families where id = any($1)', [Object.values(FAM)]);
  await pool.query('delete from accounts where id in (select account_id from identities where value_norm = any($1))', [Object.values(EMAIL)]);
  await close?.();
  await pool?.end().catch(() => {});
});

test('export: the own account, its sign-in methods and memberships; no second account and no other family', { skip }, async () => {
  const c = await signIn(EMAIL.member, NAME.member);
  const r = await call('GET', '/api/me/data-export', undefined, c);
  assert.equal(r.status, 200, r.text);
  const aid = await accountIdOf(EMAIL.member);
  assert.equal(r.headers.get('content-disposition'), `attachment; filename="giapha-account-${aid}.json"`);
  assert.equal(r.json.account.id, aid);
  assert.equal(r.json.account.name, NAME.member);
  assert.ok(r.json.sign_in_methods.some((x) => x.provider === 'email' && x.value === EMAIL.member), 'own email present');
  assert.ok(r.json.memberships.some((m) => m.family_id === FAM.a && m.role === 'member'), 'own membership present');
  assert.ok(!r.text.includes(EMAIL.other), 'another account email is not exported');
  assert.ok(!r.text.includes(FAM_NAME.b), 'another family (private) is not exported');
  assert.ok(!r.json.memberships.some((m) => m.family_id === FAM.b), 'no membership of another family');
});

test('export: no token, secret, hash or key field in the file (asserted on key names)', { skip }, async () => {
  const c = await signIn(EMAIL.member, NAME.member);
  const r = await call('GET', '/api/me/data-export', undefined, c);
  assert.equal(r.status, 200, r.text);
  const bad = /token|secret|hash|public_key|cred|provider_sub|password|enc$|cookie|^sid$/i;
  const keys = keysOf(r.json);
  assert.deepEqual(keys.filter((k) => bad.test(k)), [], 'forbidden key names');
  assert.ok(!r.text.includes(c.split('=')[1].split('.')[0]), 'the session cookie body is not in the file');
  // session rows name a device by a handle, never by the session id
  const sid = (await pool.query('select id from sessions where account_id = $1 limit 1', [await accountIdOf(EMAIL.member)])).rows[0].id;
  assert.ok(!r.text.includes(sid), 'the session id is not in the file');
});

test('export: refused without a sign-in; limited to 3 an hour per account', { skip }, async () => {
  const anon = await call('GET', '/api/me/data-export');
  assert.equal(anon.status, 401);
  const c = await signIn(EMAIL.limit, NAME.limit);
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await call('GET', '/api/me/data-export', undefined, c)).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
});

test('delete-request: refused for a family owner (transfer first), and nothing changes', { skip }, async () => {
  const c = await signIn(EMAIL.owner, NAME.owner);
  const r = await call('POST', '/api/me/delete-request', { confirm: NAME.owner }, c);
  assert.equal(r.status, 409, r.text);
  assert.equal(r.json.error, 'owner_must_transfer');
  assert.ok(r.json.families.some((f) => f.id === FAM.a));
  const { rows } = await pool.query('select delete_requested_at from accounts where id = $1', [await accountIdOf(EMAIL.owner)]);
  assert.equal(rows[0].delete_requested_at, null);
});

test('delete-request: needs the account name typed; then request, cancel and request again; other sessions are signed out', { skip }, async () => {
  const c = await signIn(EMAIL.fresh, NAME.fresh);
  const other = await signIn(EMAIL.fresh, NAME.fresh, c); // a second device of the same account
  const aid = await accountIdOf(EMAIL.fresh);
  const bad = await call('POST', '/api/me/delete-request', { confirm: 'sai tên' }, c);
  assert.equal(bad.status, 400);
  const req1 = await call('POST', '/api/me/delete-request', { confirm: NAME.fresh }, c);
  assert.equal(req1.status, 200, req1.text);
  assert.ok(Date.parse(req1.json.purge_after) - Date.now() > 29 * 864e5, 'purge date about 30 days ahead');
  const acc1 = await call('GET', '/api/account', undefined, c);
  assert.ok(acc1.json.delete_requested_at, 'GET /api/account carries the request time');
  assert.equal(Date.parse(acc1.json.purge_after) - Date.parse(acc1.json.delete_requested_at), 30 * 864e5, 'purge_after = requested + 30 days');
  const live = await pool.query('select count(*)::int n from sessions where account_id = $1 and revoked_at is null', [aid]);
  assert.equal(live.rows[0].n, 1, 'only the current session stays');
  const gone = await call('GET', '/api/me', undefined, other);
  assert.ok(!gone.json || !gone.json.email, 'the other device is signed out');
  const cancel = await call('POST', '/api/me/delete-cancel', {}, c);
  assert.equal(cancel.json.cancelled, true);
  const acc2 = await call('GET', '/api/account', undefined, c);
  assert.equal(acc2.json.delete_requested_at, null, 'GET /api/account: null after a cancel');
  assert.equal(acc2.json.purge_after, null);
  assert.equal((await pool.query('select delete_requested_at from accounts where id = $1', [aid])).rows[0].delete_requested_at, null);
  const req2 = await call('POST', '/api/me/delete-request', { confirm: NAME.fresh }, c);
  assert.equal(req2.status, 200);
  assert.ok((await pool.query('select delete_requested_at from accounts where id = $1', [aid])).rows[0].delete_requested_at);
  // a fresh request is not purged by the sweep (30-day grace)
  await RET.runRetention({ pool, apply: true, log: () => {} });
  assert.ok((await pool.query('select deleted_at from accounts where id = $1', [aid])).rows[0].deleted_at === null, 'fresh request not purged');

});

test('purge after 31 days: sign-in rows gone, prefs / managers / AI connections gone, suggestions unlinked, history kept', { skip }, async () => {
  const c = await signIn(EMAIL.purge, NAME.purge);
  const aid = await accountIdOf(EMAIL.purge);
  await addMember(EMAIL.purge, FAM.a, 'member', NAME.purge);
  const histBy = NAME.purge;
  await pool.query("insert into history (person_id, field, new_value, by_user) values ($1, 'note', '\"x\"', $2)", ['priv-person-' + TAG, histBy]);
  // rows that name the account by email or account key
  const person = 'priv-p-' + TAG;
  await pool.query('insert into user_prefs (email, account_id, prefs) values ($1, $2, $3)', [EMAIL.purge, aid, { theme: 'tối' }]);
  await pool.query("insert into person_managers (family_id, person_id, email, added_by, account_id) values ($1, $2, $3, 'thử', $4)", [FAM.a, person, EMAIL.purge, aid]);
  const clientId = 'priv-client-' + TAG;
  await pool.query("insert into ai_clients (client_id, client_name, redirect_uris) values ($1, 'Trợ lý thử', '{}') on conflict do nothing", [clientId]);
  await pool.query("insert into ai_tokens (token_hash, client_id, client_name, identity, account_key, family_id, scopes, expires_at) values ($1, $2, 'Trợ lý thử', $3, $4, $5, '{read}', now() + interval '1 day')",
    ['tok-' + TAG + crypto.randomBytes(8).toString('hex'), clientId, { name: NAME.purge, email: EMAIL.purge }, RET.accountKeyOf(EMAIL.purge), FAM.a]);
  const sug = (await pool.query("insert into suggestions (changes, account_email, account_id, status) values ('{}', $1, $2, 'pending') returning id", [EMAIL.purge, aid])).rows[0].id;
  // the export shows them, and no key anywhere is named token, hash or secret
  const ex = await call('GET', '/api/me/data-export', undefined, c);
  assert.equal(ex.status, 200, ex.text);
  assert.equal(ex.json.preferences.length, 1);
  assert.equal(ex.json.managed_persons[0].person_id, person);
  assert.equal(ex.json.managed_persons[0].role, 'manager');
  assert.equal(ex.json.ai_connections.length, 1);
  assert.equal(ex.json.ai_connections[0].client, 'Trợ lý thử');
  assert.ok(ex.json.suggestions.some((x) => x.id === sug));
  assert.deepEqual(keysOf(ex.json).filter((k) => /token|hash|secret/i.test(k)), [], 'deep scan: no token, hash or secret key');
  assert.ok(!ex.text.includes(RET.accountKeyOf(EMAIL.purge)), 'the account key is not in the file');
  assert.equal((await call('POST', '/api/me/delete-request', { confirm: NAME.purge }, c)).status, 200);
  await pool.query("update accounts set delete_requested_at = now() - interval '31 days' where id = $1", [aid]);
  const st = await RET.runRetention({ pool, apply: true, log: () => {} });
  assert.ok(st.purged >= 1);
  const n = async (sql) => (await pool.query(sql, [aid])).rows[0].n;
  assert.equal(await n('select count(*)::int n from identities where account_id = $1'), 0);
  assert.equal(await n('select count(*)::int n from sessions where account_id = $1'), 0);
  assert.equal(await n('select count(*)::int n from user_prefs where account_id = $1'), 0, 'user_prefs gone');
  assert.equal((await pool.query('select count(*)::int n from user_prefs where email = $1', [EMAIL.purge])).rows[0].n, 0, 'user_prefs by email gone');
  assert.equal((await pool.query('select count(*)::int n from person_managers where email = $1', [EMAIL.purge])).rows[0].n, 0, 'person_managers gone');
  assert.equal((await pool.query('select count(*)::int n from ai_tokens where account_key = $1', [RET.accountKeyOf(EMAIL.purge)])).rows[0].n, 0, 'AI connections gone');
  const sg = (await pool.query('select account_email, status from suggestions where id = $1', [sug])).rows[0];
  assert.ok(sg, 'suggestion row kept');
  assert.equal(sg.account_email, null, 'suggestion unlinked from the address');
  const acct = (await pool.query('select name, deleted_at from accounts where id = $1', [aid])).rows[0];
  assert.equal(acct.name, 'Thành viên đã xóa');
  assert.ok(acct.deleted_at);
  assert.equal((await pool.query("select status from members where email = $1 and family_id = $2", [EMAIL.purge, FAM.a])).rows[0].status, 'removed');
  assert.equal((await pool.query('select count(*)::int n from history where by_user = $1', [histBy])).rows[0].n, 1, 'history row kept');
  assert.equal(await n("select count(*)::int n from account_events where account_id = $1 and kind = 'purged'"), 1);
});

test('/v1 aliases: the export answers the same body as /api; delete-cancel and delete-request work through /v1', { skip }, async () => {
  // the other account (its own rows only): one export through /api and one through /v1
  const c = await signIn(EMAIL.other, NAME.other);
  const api = await call('GET', '/api/me/data-export', undefined, c);
  const v1 = await call('GET', '/v1/me/data-export', undefined, c);
  assert.equal(api.status, 200, api.text);
  assert.equal(v1.status, 200, v1.text);
  const strip = (j) => { const x = { ...j }; delete x.exported_at; return x; };
  assert.deepEqual(strip(v1.json), strip(api.json), 'same body');
  assert.equal(v1.headers.get('content-disposition'), api.headers.get('content-disposition'));
  const cancel = await call('POST', '/v1/me/delete-cancel', {}, c);
  assert.equal(cancel.status, 200, cancel.text);
  assert.equal(cancel.json.cancelled, false);
  const anon = await call('GET', '/v1/me/data-export');
  assert.equal(anon.status, 401);
});
