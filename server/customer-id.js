// Customer ID: sign in with a REIKA account (Zitadel, OpenID Connect). Authorization code flow, confidential client,
// PKCE S256. OFF unless CUSTOMER_ID_ISSUER, CUSTOMER_ID_CLIENT_ID, CUSTOMER_ID_CLIENT_SECRET and CUSTOMER_ID_REDIRECT are
// all set (routes answer 404 otherwise). Config is read per request, so the tests can switch it.
// The id_token is verified here (signature against the provider's JWKS, iss, aud, azp, exp, iat, nonce): no npm package.
// Linking: by the provider's stable 'sub' first; else a VERIFIED email that exactly one account holds (any provider);
// an unverified email never links. Two-step: when the account has TOTP on and the token has no 'mfa' in amr, the
// giapha code step runs (totp-routes.js); a token with 'mfa' skips it.
'use strict';
const crypto = require('crypto');
const ACC = require('./accounts');
const TWO = require('./totp-routes');

const PROVIDER = 'customer_id';
const STATE_COOKIE = 'gp_oidc';
const STATE_MS = 10 * 60e3;
const CACHE_MS = 60 * 60e3;
const SKEW_S = 60;
const RETRY_MS = 60e3; // at most one forced JWKS refetch per minute (an unknown kid)
const ALG_KTY = { RS256: 'RSA', ES256: 'EC' };

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const sha256b64u = (s) => crypto.createHash('sha256').update(s).digest('base64url');

// Config from the environment, or null when the feature is off (any of the four missing).
function cfg() {
  const issuer = (process.env.CUSTOMER_ID_ISSUER || '').trim().replace(/\/+$/, '');
  const id = (process.env.CUSTOMER_ID_CLIENT_ID || '').trim();
  const secret = process.env.CUSTOMER_ID_CLIENT_SECRET || '';
  const redirect = (process.env.CUSTOMER_ID_REDIRECT || '').trim();
  if (!issuer || !id || !secret || !redirect) return null;
  return { issuer, id, secret, redirect };
}

// ---- discovery and keys (cached) ----
let disc = null; // { issuer, at, doc, keys, keysAt }
async function discovery(c) {
  if (disc && disc.issuer === c.issuer && Date.now() - disc.at < CACHE_MS) return disc.doc;
  const r = await fetch(c.issuer + '/.well-known/openid-configuration', { redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('discovery ' + r.status);
  const doc = await r.json();
  if (doc.issuer !== c.issuer || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) throw new Error('discovery: bad document');
  disc = { issuer: c.issuer, at: Date.now(), doc, keys: null, keysAt: 0 };
  return doc;
}
async function jwks(c, force = false) {
  const doc = await discovery(c);
  if (!force && disc.keys && Date.now() - disc.keysAt < CACHE_MS) return disc.keys;
  const r = await fetch(doc.jwks_uri, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('jwks ' + r.status);
  const j = await r.json();
  disc.keys = Array.isArray(j.keys) ? j.keys : []; disc.keysAt = Date.now();
  return disc.keys;
}

// Verifies an id_token: RS256 or ES256 signature from the JWKS, then the claims. Throws on any failure.
async function verifyIdToken(c, token, nonce) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('token shape');
  const head = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
  const kty = ALG_KTY[head.alg];
  if (!kty) throw new Error('alg ' + head.alg);
  const find = (keys) => keys.find((k) => k.kid === head.kid && k.kty === kty && (k.use === undefined || k.use === 'sig') && (kty !== 'EC' || k.crv === 'P-256'));
  let jwk = find(await jwks(c));
  if (!jwk && Date.now() - disc.keysAt > RETRY_MS) jwk = find(await jwks(c, true)); // key rotation: refetch once
  if (!jwk) throw new Error('unknown key');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const data = Buffer.from(parts[0] + '.' + parts[1]);
  const sig = Buffer.from(parts[2], 'base64url');
  const ok = crypto.verify('sha256', data, head.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key, sig);
  if (!ok) throw new Error('signature');
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  const now = Math.floor(Date.now() / 1000);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== c.issuer) throw new Error('iss');
  if (!aud.includes(c.id)) throw new Error('aud');
  if (aud.length > 1 && claims.azp !== c.id) throw new Error('azp');
  if (typeof claims.exp !== 'number' || claims.exp < now - SKEW_S) throw new Error('exp');
  if (typeof claims.iat !== 'number' || claims.iat > now + SKEW_S) throw new Error('iat');
  if (claims.nonce !== nonce) throw new Error('nonce');
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw new Error('sub');
  return claims;
}

// ---- the signed state cookie: state, nonce, PKCE verifier, return path; 10 minutes ----
const cookieKey = (c) => c.secret + '|customer-id-state';
function signState(c, payload) {
  const body = b64u(JSON.stringify(payload));
  return body + '.' + crypto.createHmac('sha256', cookieKey(c)).update(body).digest('base64url');
}
function readState(c, req) {
  const m = new RegExp('(?:^|;\\s*)' + STATE_COOKIE + '=([A-Za-z0-9_-]+)\\.([A-Za-z0-9_-]+)(?:;|$)').exec(req.headers.cookie || '');
  if (!m) return null;
  const want = crypto.createHmac('sha256', cookieKey(c)).update(m[1]).digest('base64url');
  if (m[2].length !== want.length || !crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(want))) return null;
  let s; try { s = JSON.parse(Buffer.from(m[1], 'base64url').toString()); } catch { return null; }
  return s && s.exp > Date.now() ? s : null;
}
const stateCookie = (v, maxAge) => `${STATE_COOKIE}=${v}; Path=/auth/oidc; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

// ---- the account for a verified sign-in (one transaction). Returns { accountId, created, linked }. ----
async function resolveIdentity(pool, { iss, sub, email, verified, name }) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    const { rows } = await db.query('select account_id from identities where type = $1 and iss = $2 and provider_sub = $3 for update', [PROVIDER, iss, sub]);
    if (rows[0]) {
      // the email and its verified flag follow the last sign-in: an unverified address never keeps a verified mark
      await db.query('update identities set value_norm = $2, verified_at = case when $3 then coalesce(verified_at, now()) else null end, last_used_at = now() where type = $1 and iss = $4 and provider_sub = $5',
        [PROVIDER, email, verified, iss, sub]);
      await db.query('commit');
      return { accountId: rows[0].account_id, created: false, linked: false };
    }
    let accountId = null; let linked = false;
    if (verified) { // exactly one account with a verified identity for this email (any provider), else none
      const m = await db.query("select distinct account_id from identities where value_norm = $1 and verified_at is not null and type <> 'phone' and account_id is not null", [email]);
      // never by email into an owner/admin of a family: those link from the account page while signed in (contract section 5)
      const top = m.rows.length === 1 && (await db.query("select 1 from members where role in ('owner', 'admin') and status <> 'removed' and (account_id = $1 or email = $2) limit 1", [m.rows[0].account_id, email])).rows.length > 0;
      if (m.rows.length === 1 && !top) { accountId = m.rows[0].account_id; linked = true; }
    }
    let created = false;
    if (!accountId) {
      const { rows: [a] } = await db.query('insert into accounts (name) values ($1) returning id', [String(name || '').slice(0, 120)]);
      accountId = a.id; created = true;
      // the address counts as verified only when the provider says so and no account holds it verified already
      const taken = verified ? (await db.query("select 1 from identities where type = 'email' and value_norm = $1 and verified_at is not null", [email])).rows.length > 0 : true;
      const asVerified = verified && !taken;
      await db.query('insert into identities (account_id, type, value_norm, verified_at, is_primary) values ($1, $2, $3, $4, $5)',
        [accountId, 'email', email, asVerified ? new Date() : null, asVerified]);
    }
    await db.query('insert into identities (account_id, type, value_norm, iss, provider_sub, verified_at, last_used_at) values ($1, $2, $3, $4, $5, $6, now())',
      [accountId, PROVIDER, email, iss, sub, verified ? new Date() : null]);
    await ACC.fillAccountIds(db, accountId);
    await db.query('commit');
    return { accountId, created, linked };
  } catch (e) { await db.query('rollback').catch(() => {}); throw e; } finally { db.release(); }
}

function mount(app, { pool, addAccount }) {
  // Is the feature on? The sign-in page asks this to show its button.
  app.get('/api/auth/providers', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ customer_id: !!cfg() });
  });

  app.get('/auth/oidc/start', async (req, res) => {
    const c = cfg();
    if (!c) return res.status(404).send('Chưa bật đăng nhập bằng tài khoản REIKA.');
    try {
      const doc = await discovery(c);
      const state = crypto.randomBytes(24).toString('base64url');
      const nonce = crypto.randomBytes(24).toString('base64url');
      const verifier = crypto.randomBytes(48).toString('base64url');
      const next = /^[a-z0-9/_-]{1,80}$/i.test(String(req.query.next || '')) ? String(req.query.next) : '';
      const stepUp = String(req.query.step_up || '') === '1'; // a sensitive admin action: the provider must sign in again
      res.append('Set-Cookie', stateCookie(signState(c, { state, nonce, verifier, next, exp: Date.now() + STATE_MS }), STATE_MS / 1000));
      const u = new URL(doc.authorization_endpoint);
      for (const [k, v] of Object.entries({ response_type: 'code', client_id: c.id, redirect_uri: c.redirect, scope: 'openid profile email',
        state, nonce, code_challenge: sha256b64u(verifier), code_challenge_method: 'S256', ...(stepUp ? { max_age: '300' } : {}) })) u.searchParams.set(k, v);
      res.redirect(u.toString());
    } catch (e) { console.error('customer id start', e.message); res.status(502).send('Chưa kết nối được tài khoản REIKA. Thử lại sau.'); }
  });

  app.get('/auth/oidc/callback', async (req, res) => {
    const c = cfg();
    if (!c) return res.status(404).send('Chưa bật đăng nhập bằng tài khoản REIKA.');
    res.append('Set-Cookie', stateCookie('', 0));
    const st = readState(c, req);
    if (!st || !req.query.state || String(req.query.state) !== st.state) return res.status(400).send('Phiên đăng nhập hết hạn, thử lại.');
    if (req.query.error) return res.status(401).send('Tài khoản REIKA từ chối đăng nhập.');
    if (!req.query.code) return res.status(400).send('Thiếu mã đăng nhập.');
    try {
      const doc = await discovery(c);
      const r = await fetch(doc.token_endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(encodeURIComponent(c.id) + ':' + encodeURIComponent(c.secret)).toString('base64') },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code), redirect_uri: c.redirect, code_verifier: st.verifier }),
      });
      if (!r.ok) return res.status(401).send('Tài khoản REIKA từ chối đăng nhập.');
      const { id_token: idToken } = await r.json();
      const claims = await verifyIdToken(c, idToken, st.nonce);
      const email = String(claims.email || '').trim().toLowerCase();
      if (!ACC.isEmail(email)) return res.status(400).send('Tài khoản REIKA chưa có email.');
      const verified = claims.email_verified === true;
      const sub = claims.sub;
      const name = String(claims.name || email).slice(0, 120);
      const who = { email, name, gn: String(claims.given_name || '').slice(0, 80), fn: String(claims.family_name || '').slice(0, 80) };
      const to = st.next ? '/#' + st.next : '/';
      const { accountId, created, linked } = await resolveIdentity(pool, { iss: c.issuer, sub, email, verified, name });
      if (linked) await ACC.event(pool, accountId, 'identity_linked', { value: email, via: PROVIDER }, req);
      const amr = Array.isArray(claims.amr) ? claims.amr : [];
      // two-step on, and the provider did not already check a second factor: the giapha code step runs
      if (!amr.includes('mfa') && await TWO.enabledFor(pool, accountId)) {
        // the id_token and the provider's mfa flag travel with the pending sign-in: the code step restores them on the session
        await TWO.beginTwoStep(pool, req, res, { aid: accountId, payload: { ...who, to, via: PROVIDER, idt: idToken, mfa: amr.includes('mfa') } });
        return res.redirect('/#dang-nhap-2fa');
      }
      const sid = await ACC.createSession(pool, accountId, req);
      await pool.query('update sessions set oidc_id_token = $2 where id = $1', [sid, idToken]); // server side only
      await ACC.event(pool, accountId, created ? 'account_created' : 'signin', { via: PROVIDER }, req);
      // auth_time from the verified token: the step-up window for sensitive admin actions (server.js stepUp)
      const au = Number.isFinite(claims.auth_time) ? claims.auth_time : 0;
      const added = addAccount(req, res, { k: 'g', email, name, gn: who.gn, fn: who.fn, aid: accountId, sid, at: Date.now(), via: PROVIDER, mfa: amr.includes('mfa'), au });
      if (!added) { await ACC.revoke(pool, [sid]); return res.status(409).send('Đã có 5 tài khoản trên thiết bị này. Đăng xuất bớt tài khoản để thêm.'); }
      res.redirect(to);
    } catch (e) {
      console.error('customer id callback', e.message);
      res.status(401).send('Tài khoản REIKA từ chối đăng nhập.');
    }
  });
}

// The provider's end-session URL for these server sessions (their id_token as id_token_hint), or null: not Customer ID,
// no id_token kept, or the provider's discovery is not reachable (then the sign-out stays on this site only).
async function endSessionUrl(pool, sids) {
  const c = cfg();
  if (!c || !sids.length) return null;
  const { rows: [r] } = await pool.query('select oidc_id_token from sessions where id = any($1) and oidc_id_token is not null limit 1', [sids]);
  if (!r) return null;
  try {
    const doc = await discovery(c);
    if (typeof doc.end_session_endpoint !== 'string') return null;
    const u = new URL(doc.end_session_endpoint);
    u.searchParams.set('id_token_hint', r.oidc_id_token);
    u.searchParams.set('post_logout_redirect_uri', new URL('/', c.redirect).href);
    return u.toString();
  } catch (e) { console.error('customer id end_session', e.message); return null; }
}

module.exports = { mount, cfg, verifyIdToken, resolveIdentity, endSessionUrl };
