// Per-person invite links, against the database. Needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... npm test
// (skipped otherwise). Google sign-in is simulated with POST /api/test/session (registered only when NODE_ENV=test).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const I = require('../invite-rules');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = 'TEST-INV-' + crypto.randomBytes(3).toString('hex');
const FAM = 'inv-' + TAG.toLowerCase();
const mail = (who) => `${who}.${TAG.toLowerCase()}@example.test`;
const EMAIL = { owner: mail('owner'), member: mail('member'), joiner: mail('joiner'), joiner2: mail('joiner2'), joiner3: mail('joiner3'), joiner4: mail('joiner4'), joiner5: mail('joiner5'), pending: mail('pending') };
let base, pool, close, cookies = {};
const logged = [];

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}
async function sessionFor(email, name) {
  const r = await call('POST', '/api/test/session', { email, name });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const tokenOf = (url) => url.split('/#/moi/')[1];

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, name, slug, visibility) values ($1, $2, $1, 'private')", [FAM, 'Họ Thử ' + TAG]);
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Chủ Thử', 'owner', 'active', $2)", [EMAIL.owner, FAM]);
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Thành Viên', 'member', 'active', $2)", [EMAIL.member, FAM]);
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Đang Chờ', 'member', 'pending', $2)", [EMAIL.pending, FAM]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  cookies.owner = await sessionFor(EMAIL.owner, 'Chủ Thử');
  cookies.member = await sessionFor(EMAIL.member, 'Thành Viên');
  cookies.joiner = await sessionFor(EMAIL.joiner, 'Người Mới');
  cookies.joiner2 = await sessionFor(EMAIL.joiner2, 'Người Hai');
  cookies.joiner3 = await sessionFor(EMAIL.joiner3, 'Người Ba');
  cookies.joiner4 = await sessionFor(EMAIL.joiner4, 'Người Bốn');
  cookies.joiner5 = await sessionFor(EMAIL.joiner5, 'Người Năm');
  cookies.pending = await sessionFor(EMAIL.pending, 'Đang Chờ');
  // Capture everything the server writes to the console while these tests run: the token must never show up in it.
  for (const k of ['log', 'error', 'warn', 'info']) {
    const orig = console[k];
    console[k] = (...a) => { logged.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x) || '')).join(' ')); return orig.apply(console, a); };
  }
});

test.after(async () => {
  if (skip) return;
  await pool.query('delete from family_invites where family_id = $1', [FAM]);
  await pool.query('delete from members where family_id = $1', [FAM]);
  await pool.query('delete from families where id = $1', [FAM]);
  await pool.end(); await close();
});

const create = (body, cookie = cookies.owner) => call('POST', `/api/invites?family=${FAM}`, body, cookie);

test('a non-admin cannot create a link (403); the role can only be Thành viên or Biên tập viên', { skip }, async () => {
  assert.equal((await create({ label: 'Chú Ba' }, cookies.member)).status, 403);
  assert.equal((await create({ label: 'Chú Ba' }, '')).status, 401);
  const bad = await create({ label: 'Chú Ba', role: 'admin' });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /Thành viên hoặc Biên tập viên/);
  assert.equal((await create({ label: '' })).status, 400);
  assert.equal((await create({ label: 'a', days: 14 })).status, 400);
  assert.equal((await create({ label: 'a', max_uses: 21 })).status, 400);
});

let linkMember, linkOnce, tokOnce, linkEditor, tokEditor;
test('create: the link and the QR come back once; only the sha256 of the token is stored', { skip }, async () => {
  const r = await create({ label: 'Chú Ba', role: 'member', days: 30, max_uses: 1, future: 'ignored' });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.url.includes('/#/moi/'));
  tokOnce = tokenOf(r.json.url);
  assert.match(tokOnce, /^[A-Za-z0-9_-]{43}$/);
  assert.match(r.json.qr_svg, /^<svg/);
  assert.match(r.json.qr_svg, /crispEdges/, 'crisp edges');
  assert.match(r.json.qr_svg, /fill="#ffffff"/, 'white background');
  assert.equal(r.json.invite.status, 'active');
  linkOnce = r.json.id;
  const row = (await pool.query('select * from family_invites where id = $1', [linkOnce])).rows[0];
  assert.equal(row.token_hash, sha(tokOnce), 'the stored value is the sha256 of the token');
  assert.ok(!JSON.stringify(row).includes(tokOnce), 'the token is in no column');
  assert.equal(row.uses, 0);
  assert.equal(row.max_uses, 1);
  const e = await create({ label: 'Cô Tư', role: 'editor', days: 7, max_uses: 2 });
  tokEditor = tokenOf(e.json.url); linkEditor = e.json.id;
  // the list shows the links, never the token or its hash
  const list = await call('GET', `/api/invites?family=${FAM}`, undefined, cookies.owner);
  assert.equal(list.status, 200);
  assert.equal(list.json.items.length, 2);
  assert.ok(!list.text.includes(tokOnce) && !list.text.includes(sha(tokOnce)) && !list.text.includes('token'));
  const one = list.json.items.find((x) => x.id === linkOnce);
  assert.equal(one.status, 'active'); assert.equal(one.status_label, 'Đang dùng'); assert.equal(one.created_by, 'Chủ Thử');
});

test('guest peek: the family name, label, role and status only; an unknown token says it is gone', { skip }, async () => {
  const p = await call('POST', '/api/invites/peek', { token: tokOnce });
  assert.equal(p.status, 200);
  assert.deepEqual(Object.keys(p.json).sort(), ['emblem_v', 'fam', 'family', 'han', 'has_emblem', 'label', 'role', 'slug', 'status']);
  assert.equal(p.json.family, 'Họ Thử ' + TAG);
  assert.equal(p.json.fam, FAM, 'the family id, for the links');
  assert.equal(p.json.has_emblem, false);
  assert.equal(p.json.label, 'Chú Ba'); assert.equal(p.json.role, 'member'); assert.equal(p.json.status, 'active');
  const bad = await call('POST', '/api/invites/peek', { token: 'x'.repeat(43) });
  assert.equal(bad.status, 404);
  assert.equal(bad.json.error, I.GONE_MSG);
  assert.equal((await call('POST', '/api/invites/peek', { token: 12 })).status, 404);
});

test('redeem needs a Google sign-in', { skip }, async () => {
  assert.equal((await call('POST', '/api/invites/redeem', { token: tokOnce })).status, 401);
});

test('redeem creates the membership with the link role; uses goes up by one', { skip }, async () => {
  const r = await call('POST', '/api/invites/redeem', { token: tokOnce }, cookies.joiner);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.already, false);
  assert.equal(r.json.role, 'member');
  assert.equal(r.json.family, 'Họ Thử ' + TAG);
  assert.equal(r.json.fam, FAM);
  const m = (await pool.query("select role, status, approved_by from members where family_id = $1 and email = $2", [FAM, EMAIL.joiner])).rows[0];
  assert.equal(m.role, 'member'); assert.equal(m.status, 'active'); assert.equal(m.approved_by, 'Liên kết mời');
  assert.equal((await pool.query('select uses from family_invites where id = $1', [linkOnce])).rows[0].uses, 1);
});

test('a second redeem by the same person is idempotent: "already", no change', { skip }, async () => {
  const r = await call('POST', '/api/invites/redeem', { token: tokOnce }, cookies.joiner);
  assert.equal(r.status, 200);
  assert.equal(r.json.already, true);
  assert.equal((await pool.query('select uses from family_invites where id = $1', [linkOnce])).rows[0].uses, 1);
});

test('max uses is enforced: the last use goes to one person, the next is refused', { skip }, async () => {
  assert.equal((await call('POST', '/api/invites/redeem', { token: tokOnce }, cookies.joiner2)).status, 410);
  const p = await call('POST', '/api/invites/peek', { token: tokOnce });
  assert.equal(p.json.status, 'used');
  // a fresh link with one use left: two people race; exactly one gets it
  const fresh = await create({ label: 'Bác Năm', max_uses: 1 });
  const tok = tokenOf(fresh.json.url);
  const [a, b] = await Promise.all([
    call('POST', '/api/invites/redeem', { token: tok }, cookies.joiner2),
    call('POST', '/api/invites/redeem', { token: tok }, cookies.joiner3),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 410]);
});

test('the editor link gives Biên tập viên (editor), and up to its max uses', { skip }, async () => {
  const r = await call('POST', '/api/invites/redeem', { token: tokEditor }, cookies.joiner3);
  assert.equal(r.status, 200);
  assert.equal(r.json.role, 'editor');
  const m = (await pool.query('select role from members where family_id = $1 and email = $2', [FAM, EMAIL.joiner3])).rows[0];
  assert.equal(m.role, 'editor');
});

test('expiry is enforced: an expired link is refused and peeks as expired', { skip }, async () => {
  const r = await create({ label: 'Cụ Sáu', days: 7 });
  await pool.query("update family_invites set expires_at = now() - interval '1 minute' where id = $1", [r.json.id]);
  const tok = tokenOf(r.json.url);
  assert.equal((await call('POST', '/api/invites/peek', { token: tok })).json.status, 'expired');
  const red = await call('POST', '/api/invites/redeem', { token: tok }, cookies.joiner4);
  assert.equal(red.status, 410);
  assert.equal(red.json.error, 'Liên kết mời đã hết hạn hoặc bị thu hồi — xin ban quản trị gửi liên kết mới.');
});

test('revoke: refused to a non-admin; then the link is dead, shown as revoked, and a second revoke is 404', { skip }, async () => {
  const r = await create({ label: 'Chú Bảy', max_uses: 5 });
  const tok = tokenOf(r.json.url);
  assert.equal((await call('POST', `/api/invites/${r.json.id}/revoke?family=${FAM}`, {}, cookies.member)).status, 403);
  const rv = await call('POST', `/api/invites/${r.json.id}/revoke?family=${FAM}`, {}, cookies.owner);
  assert.equal(rv.status, 200);
  assert.equal((await call('POST', '/api/invites/redeem', { token: tok }, cookies.joiner5)).status, 410);
  assert.equal((await call('POST', '/api/invites/peek', { token: tok })).json.status, 'revoked');
  const list = (await call('GET', `/api/invites?family=${FAM}`, undefined, cookies.owner)).json.items;
  assert.equal(list.find((x) => x.id === r.json.id).status, 'revoked');
  assert.equal((await call('POST', `/api/invites/${r.json.id}/revoke?family=${FAM}`, {}, cookies.owner)).status, 404);
});

test('already a member: nothing changes (the owner keeps the owner role); a pending row becomes active with the link role', { skip }, async () => {
  const r = await call('POST', '/api/invites/redeem', { token: tokOnce }, cookies.owner);
  assert.equal(r.json.already, true);
  assert.equal((await pool.query("select role from members where family_id = $1 and email = $2", [FAM, EMAIL.owner])).rows[0].role, 'owner');
  const p = await call('POST', '/api/invites/redeem', { token: tokEditor }, cookies.pending);
  assert.equal(p.status, 200);
  assert.equal(p.json.already, false);
  const m = (await pool.query("select role, status from members where family_id = $1 and email = $2", [FAM, EMAIL.pending])).rows[0];
  assert.equal(m.role, 'editor'); assert.equal(m.status, 'active');
});

test('the token is absent from the server output and from the audit rows', { skip }, async () => {
  const all = logged.join('\n');
  assert.ok(!all.includes(tokOnce) && !all.includes(tokEditor), 'no token in the console output');
  const ev = (await pool.query("select detail::text as d from account_events where kind like 'family_invite%'")).rows.map((x) => x.d).join('\n');
  assert.ok(ev.length > 0, 'create / accept / revoke are audited');
  assert.ok(!ev.includes(tokOnce) && !ev.includes(tokEditor) && !ev.includes(sha(tokOnce)), 'the audit never carries the token');
  assert.ok(ev.includes('Chú Ba'), 'the audit carries the label');
});

test('rate limit: peek is refused (429 with Retry-After) after its window of tries', { skip }, async () => {
  let last = null;
  for (let i = 0; i < I.PEEK_LIMIT.max + 5; i++) {
    last = await call('POST', '/api/invites/peek', { token: 'y'.repeat(43) });
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get('retry-after')) > 0);
});

test('redeem asks the session\'s own emails (role-emails.js): an unverified Customer ID address does not reactivate a removed row; a Google session does', { skip }, async () => {
  const INVITES = require('../invites');
  const unv = mail('unverified'); const gg = mail('removed');
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Đã bỏ', 'member', 'removed', $3), ($2, 'Đã bỏ', 'member', 'removed', $3)", [unv, gg, FAM]);
  const { rows: [a] } = await pool.query("insert into accounts (name) values ('Tài khoản thử') returning id");
  await pool.query("insert into identities (account_id, type, value_norm, verified_at, is_primary) values ($1, 'customer_id', $2, null, true)", [a.id, unv]);
  const token = (await INVITES.createInvite(pool, { id: FAM }, { label: 'Thử role-emails', role: 'member', days: 7, maxUses: 5, actor: 'test' })).token;
  try {
    await assert.rejects(INVITES.redeemInvite(pool, token, { email: unv, name: 'Thử', acc: { email: unv, aid: a.id, via: 'customer_id' } }),
      (e) => e.status === 409);
    assert.equal((await pool.query('select status from members where family_id = $1 and email = $2', [FAM, unv])).rows[0].status, 'removed');
    const ok = await INVITES.redeemInvite(pool, token, { email: gg, name: 'Thử', acc: { email: gg } });
    assert.equal(ok.already, false);
    assert.equal((await pool.query('select status from members where family_id = $1 and email = $2', [FAM, gg])).rows[0].status, 'active');
  } finally {
    await pool.query('delete from members where family_id = $1 and email = any($2)', [FAM, [unv, gg]]);
    await pool.query('delete from identities where account_id = $1', [a.id]);
    await pool.query('delete from accounts where id = $1', [a.id]);
    await pool.query('delete from family_invites where token_hash = $1', [require('../invite-rules').hashToken(token)]);
  }
});
