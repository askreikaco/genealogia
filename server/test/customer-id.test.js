// Customer ID sign-in against a SCRATCH database (GP_TEST_DATABASE_URL; skipped otherwise) and a LOCAL fake OpenID
// provider (node:http on 127.0.0.1, its own RSA key, no network). Real routes, real cookies, real PKCE check at the
// fake token endpoint. Cases: happy path, second sign-in, link by verified email, unverified email never links, bad
// signature, wrong aud, wrong nonce, state mismatch, feature off, TOTP with and without 'mfa' in amr.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const TR = require('../totp-rules');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const CLIENT_ID = 'cid-test-' + TAG;
const CLIENT_SECRET = crypto.randomBytes(24).toString('hex');
const REDIRECT = 'https://app.example.test/auth/oidc/callback';
const SECRET = crypto.randomBytes(24).toString('hex');
let base; let appBase; let pool; let close; let fake;

// ---- the fake provider ----
function startFake() {
  const good = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const bad = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = good.publicKey.export({ format: 'jwk' }); Object.assign(jwk, { kid: 'k1', use: 'sig', alg: 'RS256' });
  const codes = new Map(); // code -> { challenge, nonce, claims, key }
  let issuer = '';
  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, issuer);
    if (u.pathname === '/.well-known/openid-configuration') {
      return json(res, 200, { issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', jwks_uri: issuer + '/keys', end_session_endpoint: issuer + '/oidc/v1/end_session' });
    }
    if (u.pathname === '/keys') return json(res, 200, { keys: [jwk] });
    if (u.pathname === '/token' && req.method === 'POST') {
      let body = ''; req.on('data', (d) => { body += d; });
      req.on('end', () => {
        const p = new URLSearchParams(body);
        const want = 'Basic ' + Buffer.from(encodeURIComponent(CLIENT_ID) + ':' + encodeURIComponent(CLIENT_SECRET)).toString('base64');
        if (req.headers.authorization !== want) return json(res, 401, { error: 'invalid_client' });
        const c = codes.get(p.get('code')); codes.delete(p.get('code'));
        if (!c) return json(res, 400, { error: 'invalid_grant' });
        if (p.get('redirect_uri') !== REDIRECT) return json(res, 400, { error: 'redirect_uri' });
        if (crypto.createHash('sha256').update(p.get('code_verifier') || '').digest('base64url') !== c.challenge) return json(res, 400, { error: 'pkce' });
        const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })).toString('base64url');
        const payload = Buffer.from(JSON.stringify(c.claims)).toString('base64url');
        const sig = crypto.sign('sha256', Buffer.from(head + '.' + payload), c.key).toString('base64url');
        json(res, 200, { access_token: 'at-' + TAG, token_type: 'Bearer', id_token: head + '.' + payload + '.' + sig });
      });
      return undefined;
    }
    json(res, 404, { error: 'not_found' });
    return undefined;
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => {
    issuer = `http://127.0.0.1:${srv.address().port}`;
    resolve({
      issuer, codes,
      // one sign-in's code: the nonce and PKCE challenge come from the start redirect; claims overrides and the key choice
      issue({ challenge, nonce, claims = {}, badKey = false }) {
        const code = 'code-' + crypto.randomBytes(12).toString('hex');
        const now = Math.floor(Date.now() / 1000);
        const base = { iss: issuer, aud: CLIENT_ID, azp: CLIENT_ID, sub: 'sub', email: 'x@example.test', email_verified: true, name: 'Thử', iat: now, exp: now + 300, nonce };
        codes.set(code, { challenge, nonce, key: (badKey ? bad : good).privateKey, claims: { ...base, ...claims } });
        return code;
      },
      close: () => new Promise((r) => srv.close(r)),
    });
  }));
}

async function call(method, p, body, cookie, redirect = 'manual') {
  const r = await fetch(appBase + p, { method, redirect, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  const all = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  return { status: r.status, location: r.headers.get('location') || '', json, text, all };
}
const cookieNamed = (all, name) => { const c = all.find((x) => x.startsWith(name + '=') && !/Max-Age=0/.test(x)); return c ? c.split(';')[0] : null; };

// The whole browser leg: start (PKCE + nonce from the redirect), the provider's code, the callback with the state cookie.
async function signIn(opts = {}, { state: stateOverride } = {}) {
  const start = await call('GET', '/auth/oidc/start');
  if (start.status !== 302) return start;
  const au = new URL(start.location);
  const oidc = cookieNamed(start.all, 'gp_oidc');
  const code = fake.issue({ challenge: au.searchParams.get('code_challenge'), nonce: au.searchParams.get('nonce'), ...opts });
  const state = stateOverride || au.searchParams.get('state');
  return call('GET', `/auth/oidc/callback?code=${code}&state=${state}`, undefined, oidc);
}
const uniq = (s) => `${s}-${TAG}-${crypto.randomBytes(3).toString('hex')}`;
const emailOf = (s) => `${s}@example.test`;
async function accountOfSub(sub) {
  return (await pool.query("select account_id from identities where type = 'customer_id' and provider_sub = $1", [sub])).rows[0]?.account_id || null;
}
async function googleAccount(email) {
  const sub = uniq('gsub');
  const { rows: [a] } = await pool.query("insert into accounts (name) values ('Google') returning id");
  await pool.query("insert into identities (account_id, type, value_norm, verified_at, is_primary) values ($1,'email',$2,now(),true)", [a.id, email]);
  await pool.query("insert into identities (account_id, type, value_norm, provider_sub, verified_at) values ($1,'google',$2,$3,now())", [a.id, email, sub]);
  return a.id;
}

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.SESSION_SECRET = SECRET; process.env.EDITORS = '';
  for (const k of ['CUSTOMER_ID_ISSUER', 'CUSTOMER_ID_CLIENT_ID', 'CUSTOMER_ID_CLIENT_SECRET', 'CUSTOMER_ID_REDIRECT']) delete process.env[k];
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  fake = await startFake();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  appBase = `http://localhost:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  // the feature on: the four env names point at the fake provider (read per request)
  process.env.CUSTOMER_ID_ISSUER = fake.issuer; process.env.CUSTOMER_ID_CLIENT_ID = CLIENT_ID;
  process.env.CUSTOMER_ID_CLIENT_SECRET = CLIENT_SECRET; process.env.CUSTOMER_ID_REDIRECT = REDIRECT;
});
test.after(async () => {
  if (skip) return;
  for (const k of ['CUSTOMER_ID_ISSUER', 'CUSTOMER_ID_CLIENT_ID', 'CUSTOMER_ID_CLIENT_SECRET', 'CUSTOMER_ID_REDIRECT']) delete process.env[k];
  await close?.(); await fake?.close(); await pool?.end().catch(() => {});
});

test('feature off: routes answer 404 and the provider flag is false', { skip }, async () => {
  const saved = { ...process.env };
  delete process.env.CUSTOMER_ID_CLIENT_SECRET;
  try {
    assert.equal((await call('GET', '/auth/oidc/start')).status, 404);
    assert.equal((await call('GET', '/auth/oidc/callback?code=x&state=y')).status, 404);
    assert.deepEqual((await call('GET', '/api/auth/providers')).json, { customer_id: false });
  } finally { Object.assign(process.env, saved); }
  assert.deepEqual((await call('GET', '/api/auth/providers')).json, { customer_id: true });
});

test('happy path creates an account and a session; a second sign-in reuses it', { skip }, async () => {
  const sub = uniq('cid-new'); const email = emailOf(uniq('new'));
  const r = await signIn({ claims: { sub, email } });
  assert.equal(r.status, 302);
  assert.equal(r.location, '/');
  assert.ok(cookieNamed(r.all, 'gp_s'), 'session cookie set');
  const aid = await accountOfSub(sub);
  assert.ok(aid, 'customer_id identity stored');
  const ev = await pool.query("select kind, detail->>'via' as via from account_events where account_id = $1 order by id", [aid]);
  assert.deepEqual(ev.rows.map((x) => x.kind), ['account_created']);
  assert.equal(ev.rows[0].via, 'customer_id');
  const sess = await pool.query('select count(*)::int as n from sessions where account_id = $1', [aid]);
  assert.equal(sess.rows[0].n, 1);
  const again = await signIn({ claims: { sub, email } });
  assert.equal(again.status, 302);
  assert.equal(await accountOfSub(sub), aid, 'same account');
  const n = await pool.query("select count(*)::int as n from identities where type = 'customer_id' and provider_sub = $1", [sub]);
  assert.equal(n.rows[0].n, 1);
  const kinds = await pool.query('select kind from account_events where account_id = $1 order by id', [aid]);
  assert.equal(kinds.rows.at(-1).kind, 'signin');
});

test('a verified email links to the one existing account that holds it', { skip }, async () => {
  const email = emailOf(uniq('link'));
  const gAid = await googleAccount(email);
  const sub = uniq('cid-link');
  const accountsBefore = (await pool.query('select count(*)::int as n from accounts')).rows[0].n;
  const r = await signIn({ claims: { sub, email, email_verified: true } });
  assert.equal(r.status, 302);
  assert.equal(await accountOfSub(sub), gAid, 'linked to the Google account');
  assert.equal((await pool.query('select count(*)::int as n from accounts')).rows[0].n, accountsBefore, 'no new account');
  const ev = await pool.query("select 1 from account_events where account_id = $1 and kind = 'identity_linked'", [gAid]);
  assert.equal(ev.rows.length, 1);
});

test('email_verified false never links: a new account, the address not marked verified', { skip }, async () => {
  const email = emailOf(uniq('unv'));
  const gAid = await googleAccount(email);
  const sub = uniq('cid-unv');
  const r = await signIn({ claims: { sub, email, email_verified: false } });
  assert.equal(r.status, 302);
  const aid = await accountOfSub(sub);
  assert.ok(aid && aid !== gAid, 'a new account');
  const e = await pool.query("select verified_at from identities where account_id = $1 and type = 'email'", [aid]);
  assert.equal(e.rows[0].verified_at, null);
  const ci = await pool.query("select verified_at from identities where type = 'customer_id' and provider_sub = $1", [sub]);
  assert.equal(ci.rows[0].verified_at, null, 'unverified identity is not a verified match for later linking');
});

test('a bad signature is refused with 401 and no session', { skip }, async () => {
  const r = await signIn({ claims: { sub: uniq('cid-bad') }, badKey: true });
  assert.equal(r.status, 401);
  assert.equal(cookieNamed(r.all, 'gp_s'), null);
});

test('a wrong audience is refused with 401', { skip }, async () => {
  const r = await signIn({ claims: { sub: uniq('cid-aud'), aud: 'someone-else', azp: 'someone-else' } });
  assert.equal(r.status, 401);
});

test('a wrong nonce is refused with 401', { skip }, async () => {
  const r = await signIn({ claims: { sub: uniq('cid-nonce'), nonce: 'not-the-nonce' } });
  assert.equal(r.status, 401);
});

test('a state mismatch is refused with 400', { skip }, async () => {
  const r = await signIn({ claims: { sub: uniq('cid-state') } }, { state: 'bogus-state' });
  assert.equal(r.status, 400);
});

test('an account with two-step on: no mfa in amr goes to the code step, mfa skips it', { skip }, async () => {
  const sub = uniq('cid-totp'); const email = emailOf(uniq('totp'));
  const first = await signIn({ claims: { sub, email } });
  assert.equal(first.status, 302);
  const aid = await accountOfSub(sub);
  await pool.query("insert into totp_factors (account_id, secret_enc, enabled, enabled_at) values ($1, 'x', true, now())", [aid]);
  const noMfa = await signIn({ claims: { sub, email, amr: ['pwd'] } });
  assert.equal(noMfa.location, '/#dang-nhap-2fa');
  assert.equal(cookieNamed(noMfa.all, 'gp_s'), null, 'no session before the code');
  assert.ok(cookieNamed(noMfa.all, 'gp_2fa'), 'pending code step cookie set');
  const withMfa = await signIn({ claims: { sub, email, amr: ['pwd', 'mfa'] } });
  assert.equal(withMfa.location, '/');
  assert.ok(cookieNamed(withMfa.all, 'gp_s'), 'session set straight away');
});

// A REIKA sign-in finished with the giapha code keeps the provider's logout (the id_token stays on the session) and the
// via tag. mfa stays false: only the id_token's amr counts, and the code step runs only when amr has no 'mfa'. So the
// admin write gate still refuses it (the giapha code is an extra layer, never a substitute).
test('a REIKA sign-in finished with TOTP keeps the end-session logout; mfa stays false (only the id_token amr counts)', { skip }, async () => {
  const sub = uniq('cid-totp-end'); const email = emailOf(uniq('totpend'));
  const first = await signIn({ claims: { sub, email } });
  assert.equal(first.status, 302);
  const aid = await accountOfSub(sub);
  const secret = TR.newSecret();
  await pool.query("insert into totp_factors (account_id, secret_enc, enabled, enabled_at) values ($1, $2, true, now())", [aid, TR.seal(TR.deriveKey(SECRET), secret)]);
  const step = await signIn({ claims: { sub, email, amr: ['pwd'] } });
  assert.equal(step.location, '/#dang-nhap-2fa');
  const pending = cookieNamed(step.all, 'gp_2fa');
  assert.ok(pending, 'pending code step cookie set');
  const done = await call('POST', '/api/auth/2fa/verify', { code: TR.hotp(secret, Math.floor(Date.now() / 30e3)) }, pending);
  assert.equal(done.status, 200);
  const gp = cookieNamed(done.all, 'gp_s');
  assert.ok(gp, 'session set after the code');
  const sess = (await pool.query('select oidc_id_token from sessions where account_id = $1 order by created_at desc limit 1', [aid])).rows[0];
  assert.match(sess.oidc_id_token, /^[\w-]+\.[\w-]+\.[\w-]+$/, 'id_token kept on the session after the code');
  const body = JSON.parse(Buffer.from(decodeURIComponent(gp.split('=')[1]).split('.')[0], 'base64url').toString());
  const acc = body.accs[body.a];
  assert.equal(acc.via, 'customer_id', 'via kept');
  assert.equal(acc.mfa, false, 'giapha code does not count as mfa');
  const top = await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Quản trị', 'admin', 'active', (select id from families where slug = 'duong')) returning id", [email]);
  const blocked = await call('POST', `/api/members/${top.rows[0].id}/approve?family=duong`, {}, gp);
  assert.equal(blocked.status, 403);
  assert.match(blocked.json.error, /không thay thế/, 'the giapha code does not substitute for the id_token mfa');
  const out = await call('POST', '/api/accounts/signout', { all: true }, gp);
  assert.equal(out.status, 200);
  assert.ok(out.json.end_session_url, 'provider end-session URL returned');
});

// Step-up for sensitive admin actions (role change, member removal, purge, export): a REIKA session needs a sign-in
// within 300 s whose id_token has 'mfa'. An old sign-in gets 401 with step_up and the start URL; a fresh one passes.
async function stepUpFixture(tag, authTime) {
  const sub = uniq('cid-su-' + tag); const email = emailOf(uniq('su-' + tag));
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Quản trị', 'admin', 'active', (select id from families where slug = 'duong'))", [email]);
  const target = await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Thành viên', 'member', 'active', (select id from families where slug = 'duong')) returning id", [emailOf(uniq('su-t-' + tag))]);
  const r = await signIn({ claims: { sub, email, amr: ['pwd', 'mfa'], auth_time: Math.floor(Date.now() / 1000) - authTime } });
  assert.equal(r.status, 302);
  await pool.query('update accounts set pledged_at = now() where id = $1', [await accountOfSub(sub)]); // the Honor Code, so only step-up is tested
  return { gp: cookieNamed(r.all, 'gp_s'), target: target.rows[0].id };
}
test('a sensitive admin action with a sign-in 10 minutes old gets 401 step_up with the start URL', { skip }, async () => {
  const f = await stepUpFixture('old', 600);
  const r = await call('POST', `/api/members/${f.target}/role?family=duong`, { role: 'editor' }, f.gp);
  assert.equal(r.status, 401);
  assert.equal(r.json.step_up, true);
  assert.equal(r.json.url, '/auth/oidc/start?step_up=1');
});
test('a sensitive admin action with a fresh sign-in that has mfa goes through', { skip }, async () => {
  const f = await stepUpFixture('fresh', 5);
  const r = await call('POST', `/api/members/${f.target}/role?family=duong`, { role: 'editor' }, f.gp);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.step_up, undefined);
});
test('the start route with step_up=1 asks the provider for max_age=300; a plain start does not', { skip }, async () => {
  const plain = await call('GET', '/auth/oidc/start');
  assert.equal(new URL(plain.location).searchParams.get('max_age'), null);
  const su = await call('GET', '/auth/oidc/start?step_up=1');
  assert.equal(new URL(su.location).searchParams.get('max_age'), '300');
});

// Unlink rules: a REIKA identity is a sign-in method like Google (SIGNIN_TYPES), so it cannot be removed when it is the
// only one, and can when another method stays. Pure rules, no database.
test('a REIKA identity is a sign-in method: the last one cannot be unlinked, with another one it can', () => {
  const A = require('../accounts');
  const reika = { id: '1', type: 'customer_id', value_norm: 'a@example.test', verified_at: new Date() };
  const email = { id: '2', type: 'email', value_norm: 'a@example.test', verified_at: new Date(), is_primary: true };
  assert.equal(A.signInCount([reika]), 1);
  assert.match(A.removeBlock([email, reika], '1'), /cách đăng nhập duy nhất/);
  const google = { id: '3', type: 'google', value_norm: 'a@example.test', verified_at: new Date() };
  assert.equal(A.removeBlock([email, reika, google], '1'), '');
});

// Identity key (iss, sub): the stored issuer is the configured one, and the same sub under another issuer is another identity.
test('the identity is keyed by (iss, sub): iss is stored, the same sub under another issuer does not collide', { skip }, async () => {
  const sub = uniq('cid-iss'); const email = emailOf(uniq('iss'));
  const r = await signIn({ claims: { sub, email } });
  assert.equal(r.status, 302);
  const row = (await pool.query("select iss from identities where type = 'customer_id' and provider_sub = $1", [sub])).rows[0];
  assert.equal(row.iss, fake.issuer, 'iss stored with the identity');
  const { rows: [a] } = await pool.query("insert into accounts (name) values ('Other') returning id");
  await pool.query("insert into identities (account_id, type, value_norm, iss, provider_sub) values ($1,'customer_id',$2,'https://other.example',$3)", [a.id, email, sub]);
  await assert.rejects(
    pool.query("insert into identities (account_id, type, value_norm, iss, provider_sub) values ($1,'customer_id',$2,$3,$4)", [a.id, email, fake.issuer, sub]),
    /identities_customer_iss_sub_uq/, 'the same (iss, sub) twice is refused');
});

// Logout: a REIKA session ends at the provider's end_session_endpoint with its id_token as id_token_hint and the post-logout
// URI (the site root). The id_token stays on the server (sessions.oidc_id_token) and is not in any cookie or response body.
test('sign-out of a REIKA session returns the provider end-session URL with id_token_hint; the id_token stays server-side', { skip }, async () => {
  const sub = uniq('cid-logout');
  const r = await signIn({ claims: { sub, email: emailOf(uniq('out')) } });
  const gp = cookieNamed(r.all, 'gp_s');
  assert.ok(gp, 'signed in');
  const aid = await accountOfSub(sub);
  const sess = (await pool.query('select id, oidc_id_token from sessions where account_id = $1 order by created_at desc limit 1', [aid])).rows[0];
  assert.match(sess.oidc_id_token, /^[\w-]+\.[\w-]+\.[\w-]+$/, 'id_token kept on the session');
  const out = await call('POST', '/api/accounts/signout', { all: true }, gp);
  assert.equal(out.status, 200);
  const u = new URL(out.json.end_session_url);
  assert.equal(u.origin + u.pathname, fake.issuer + '/oidc/v1/end_session');
  assert.equal(u.searchParams.get('id_token_hint'), sess.oidc_id_token);
  assert.equal(u.searchParams.get('post_logout_redirect_uri'), 'https://app.example.test/');
  const { end_session_url: _u, ...rest } = out.json; // the hint is in the URL only, by design
  assert.ok(!JSON.stringify(rest).includes(sess.oidc_id_token), 'id_token not in the response body');
  assert.ok(!out.all.some((c) => c.includes(sess.oidc_id_token)), 'id_token not in a cookie');
});

// Admin writes need a second factor for a REIKA session: a family admin/owner whose token has no 'mfa' in amr is refused
// with the 'bật xác thực 2 bước' message; with 'mfa' the write gets past the gate (the route then answers its own way).
test('a REIKA admin without a second factor is refused admin writes; with mfa in amr the gate lets it through', { skip }, async () => {
  const sub = uniq('cid-adm'); const email = emailOf(uniq('adm'));
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Quản trị', 'admin', 'active', (select id from families where slug = 'duong'))", [email]);
  const weak = await signIn({ claims: { sub, email, amr: ['pwd'] } });
  assert.equal(weak.status, 302);
  const id = '00000000-0000-4000-8000-000000000001';
  const blocked = await call('POST', `/api/members/${id}/approve`, {}, cookieNamed(weak.all, 'gp_s'));
  assert.equal(blocked.status, 403);
  assert.match(blocked.json.error, /bật xác thực 2 bước/);
  const strong = await signIn({ claims: { sub, email, amr: ['pwd', 'mfa'] } });
  const passed = await call('POST', `/api/members/${id}/approve`, {}, cookieNamed(strong.all, 'gp_s'));
  assert.notEqual(passed.status, 403, 'mfa in amr: the admin gate does not refuse');
});

// Auto-link guard: a verified email never links a REIKA sign-in into an owner/admin of a family (they link from the
// account page while signed in). The same email on an ordinary member account still links (see the link test above).
test('a verified email does not auto-link into an owner/admin account', { skip }, async () => {
  const email = emailOf(uniq('top'));
  const gAid = await googleAccount(email);
  await pool.query("insert into members (email, name, role, status, family_id, account_id) values ($1, 'Chủ', 'owner', 'active', (select id from families where slug = 'duong'), $2)", [email, gAid]);
  const sub = uniq('cid-top');
  const r = await signIn({ claims: { sub, email, email_verified: true } });
  assert.equal(r.status, 302);
  const aid = await accountOfSub(sub);
  assert.ok(aid && aid !== gAid, 'a separate account, not the owner/admin one');
  const linkedEv = await pool.query("select 1 from account_events where account_id = $1 and kind = 'identity_linked'", [gAid]);
  assert.equal(linkedEv.rows.length, 0, 'no identity_linked event on the owner/admin account');
});

// Gap-4 guard: the REIKA account created beside an owner/admin email gets no family role from that email (no member
// row moves to it, and /api/account lists no family for it). The owner keeps the member row through the account link.
test('a REIKA account created beside an owner/admin email gets no family role', { skip }, async () => {
  const email = emailOf(uniq('top-role'));
  const gAid = await googleAccount(email);
  await pool.query("insert into members (email, name, role, status, family_id, account_id) values ($1, 'Chủ', 'owner', 'active', (select id from families where slug = 'duong'), $2)", [email, gAid]);
  const sub = uniq('cid-top-role');
  const r = await signIn({ claims: { sub, email, email_verified: true } });
  assert.equal(r.status, 302);
  const aid = await accountOfSub(sub);
  assert.ok(aid && aid !== gAid, 'a separate account');
  const owner = await pool.query('select account_id from members where email = $1 and role = $2', [email, 'owner']);
  assert.equal(owner.rows[0].account_id, gAid, 'the owner row stays with the owner account');
  const gate = cookieNamed(r.all, 'gp_s');
  const me = await call('GET', '/api/me?family=duong', undefined, gate);
  assert.equal(me.status, 200);
  assert.deepEqual(Object.values(me.json.roles || {}).filter((x) => x === 'owner' || x === 'admin'), [], 'no owner/admin role from the email');
  const adm = await call('GET', '/api/members?family=duong', undefined, gate);
  assert.equal(adm.status, 403, 'the separate account cannot use admin reads of the family');
});

// aud: a string equal to the client id, or an array that contains it (azp then must be the client id). Other verification
// rules: iss exact, exp in the past, both refused.
test('aud as an array containing the client id is accepted; an array without it is refused', { skip }, async () => {
  const ok = await signIn({ claims: { sub: uniq('cid-audarr'), email: emailOf(uniq('arr')), aud: [CLIENT_ID, 'other-client'], azp: CLIENT_ID } });
  assert.equal(ok.status, 302);
  assert.ok(cookieNamed(ok.all, 'gp_s'), 'session set');
  const no = await signIn({ claims: { sub: uniq('cid-audno'), aud: ['other-client', 'third'], azp: 'other-client' } });
  assert.equal(no.status, 401);
});
test('a token from another issuer (iss not exact) is refused with 401', { skip }, async () => {
  const r = await signIn({ claims: { sub: uniq('cid-iss2'), iss: 'https://accounts.example.test' } });
  assert.equal(r.status, 401);
  assert.equal(cookieNamed(r.all, 'gp_s'), null);
});
test('an expired id_token is refused with 401', { skip }, async () => {
  const r = await signIn({ claims: { sub: uniq('cid-exp'), exp: Math.floor(Date.now() / 1000) - 3600 } });
  assert.equal(r.status, 401);
  assert.equal(cookieNamed(r.all, 'gp_s'), null);
});
