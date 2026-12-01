// App 2b: a family on its own domain. Pure rules always run: domain normalisation and refusal (IP, localhost, wildcard, port, our
// own PUBLIC_URL host), the token, the DNS TXT check with a stubbed resolver (match, mismatch, missing, timeout, error), and the
// Host header reader. The DB part (manager-only PATCH, unique per family, verify, Host routing) needs GP_TEST_DATABASE_URL
// (a scratch DB; the test creates and drops its own database).
'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const FD = require('../family-domain');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skipDb = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run the DB part';
const realResolve = FD.resolveTxt;
const OWN = 'giapha.example.test';
const TOKEN = 'a'.repeat(32);
const WANT = `giapha-verify=${TOKEN}`;
test.afterEach(() => { FD.resolveTxt = realResolve; });

test('normalise: lowercase, a pasted scheme/path/dot are dropped, empty is no domain', () => {
  assert.deepEqual(FD.normalizeDomain('  Giaphadoan.VN '), { ok: true, domain: 'giaphadoan.vn' });
  assert.deepEqual(FD.normalizeDomain('https://a.b.vn/x?y#z'), { ok: true, domain: 'a.b.vn' });
  assert.deepEqual(FD.normalizeDomain('gia-pha.example.vn.'), { ok: true, domain: 'gia-pha.example.vn' });
  assert.deepEqual(FD.normalizeDomain(''), { ok: true, domain: null });
  assert.deepEqual(FD.normalizeDomain(null), { ok: true, domain: null });
});

test('normalise: refuses IP addresses, localhost, wildcards, ports, our own host and malformed names', () => {
  const bad = ['1.2.3.4', '10.0.0.1', 'localhost', 'x.localhost', '*.example.vn', 'a.vn:8080', '[::1]', 'me@a.vn',
    'bad_name.vn', 'a..vn', '-a.vn', 'a-.vn', 'justone', 'a.123', `${OWN}`, `https://${OWN}/path`, 'a b.vn'];
  for (const x of bad) {
    const r = FD.normalizeDomain(x, OWN);
    assert.equal(r.ok, false, `should refuse ${x}`);
    assert.equal(typeof r.error, 'string');
  }
  assert.equal(FD.normalizeDomain('a'.repeat(64) + '.vn').ok, false, 'a label over 63 characters');
});

test('ownHost reads PUBLIC_URL; an unset or broken one gives no own host', () => {
  assert.equal(FD.ownHost('https://Giapha.Example.test:8443/'), 'giapha.example.test');
  assert.equal(FD.ownHost(''), null);
  assert.equal(FD.ownHost(undefined), null);
  assert.equal(FD.ownHost('not a url'), null);
});

test('token: 32 hex characters, different each time; record name and value', () => {
  const a = FD.newToken(); const b = FD.newToken();
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, b);
  assert.equal(FD.txtName('giaphadoan.vn'), '_giapha.giaphadoan.vn');
  assert.equal(FD.txtValue(TOKEN), WANT);
});

test('DNS check: a matching TXT (split into chunks) verifies', async () => {
  FD.resolveTxt = async (name) => { assert.equal(name, '_giapha.giaphadoan.vn'); return [['giapha-verify=', TOKEN], ['other']]; };
  assert.deepEqual(await FD.checkTxt({ domain: 'giaphadoan.vn', token: TOKEN }), { verified: true, reason: 'ok' });
});

test('DNS check: records that do not match are a mismatch; no record is missing', async () => {
  FD.resolveTxt = async () => [[`giapha-verify=${'b'.repeat(32)}`]];
  assert.deepEqual(await FD.checkTxt({ domain: 'x.vn', token: TOKEN }), { verified: false, reason: 'mismatch' });
  FD.resolveTxt = async () => { throw Object.assign(new Error('no'), { code: 'ENODATA' }); };
  assert.deepEqual(await FD.checkTxt({ domain: 'x.vn', token: TOKEN }), { verified: false, reason: 'missing' });
});

test('DNS check: a resolver that does not answer in time times out (not a no)', async () => {
  FD.resolveTxt = () => new Promise(() => {});
  const t0 = Date.now();
  assert.deepEqual(await FD.checkTxt({ domain: 'x.vn', token: TOKEN, timeoutMs: 50 }), { verified: false, reason: 'timeout' });
  assert.ok(Date.now() - t0 < 2000);
});

test('DNS check: any other resolver failure is an error', async () => {
  FD.resolveTxt = async () => { throw Object.assign(new Error('refused'), { code: 'ESERVFAIL' }); };
  assert.deepEqual(await FD.checkTxt({ domain: 'x.vn', token: TOKEN }), { verified: false, reason: 'error' });
});

test('Host: the Host header without its port, lowercase; X-Forwarded-Host is never read', () => {
  assert.equal(FD.hostOf({ headers: { host: 'Gia.Doan.VN:443' } }), 'gia.doan.vn');
  assert.equal(FD.hostOf({ headers: { 'x-forwarded-host': 'evil.vn' } }), '');
  assert.equal(FD.hostOf({ headers: { host: 'a.vn', 'x-forwarded-host': 'evil.vn' } }), 'a.vn');
});

// ---- DB part: the server in this process on a scratch DB.
test('DB: manager-only domain, unique per family, verify, and Host routing', { skip: skipDb }, async (t) => {
  const { Pool } = require('pg');
  const TAG = crypto.randomBytes(3).toString('hex');
  const dbName = `giapha_dom_${TAG}`;
  const u = new URL(URL_); const admin = new Pool({ connectionString: URL_, max: 1 });
  await admin.query(`create database "${dbName}"`);
  u.pathname = '/' + dbName; process.env.DATABASE_URL = u.href; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.PUBLIC_URL = `https://${OWN}`;
  const { app, pool } = require('../server');
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`; const port = srv.address().port;
  const OWNER = `owner.${TAG}@example.test`; const MEM = `mem.${TAG}@example.test`; const DOM = `fam-${TAG}.example.vn`; const DOM2 = `two-${TAG}.example.vn`;
  const SLUG = `dom-${TAG}`; const SLUG2 = `dom2-${TAG}`;
  try {
    await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Họ Thử','public'), ($2,$2,'Họ Thử hai','public')", [SLUG, SLUG2]);
    await pool.query("insert into members (email, name, role, status, family_id) values ($1,'owner','owner','active',$3), ($2,'mem','member','active',$3)", [OWNER, MEM, SLUG]);
    const call = async (method, p, body, cookie, host) => {
      const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
      return { status: r.status, json };
    };
    const session = async (email) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email }) })).headers.get('set-cookie').split(';')[0];
    const cOwner = await session(OWNER); const cMem = await session(MEM);
    const patch = (cookie, body) => call('PATCH', `/api/families/${SLUG}`, body, cookie);

    await t.test('a member cannot set the domain; the owner can, and gets the token', async () => {
      assert.equal((await patch(cMem, { custom_domain: DOM })).status, 403);
      const none = await patch(cOwner, { custom_domain: '' });
      assert.equal(none.status, 200, 'saving an empty field with no domain is not an error');
      assert.equal(none.json.family.custom_domain, null);
      const r = await patch(cOwner, { custom_domain: `HTTPS://${DOM}/` });
      assert.equal(r.status, 200);
      assert.equal(r.json.family.custom_domain, DOM);
      assert.match(r.json.family.domain_token, /^[0-9a-f]{32}$/);
      assert.equal(r.json.family.domain_verified_at, null);
      const seen = await call('GET', `/api/families/${SLUG}`, undefined, cMem);
      assert.equal(seen.json.custom_domain, DOM, 'the domain is public');
      assert.equal('domain_token' in seen.json, false, 'the token is never sent to a member');
    });
    await t.test('the same domain keeps its token; a changed one gets a new token and loses verification', async () => {
      const tok = (await pool.query('select domain_token from families where id=$1', [SLUG])).rows[0].domain_token;
      await patch(cOwner, { custom_domain: DOM });
      assert.equal((await pool.query('select domain_token from families where id=$1', [SLUG])).rows[0].domain_token, tok);
      await patch(cOwner, { custom_domain: DOM2 });
      const row = (await pool.query('select domain_token, domain_verified_at from families where id=$1', [SLUG])).rows[0];
      assert.notEqual(row.domain_token, tok);
      assert.equal(row.domain_verified_at, null);
    });
    await t.test('a domain is unique across families (409) and a bad one is refused (400)', async () => {
      assert.equal((await patch(cOwner, { custom_domain: DOM })).status, 200);
      const dup = await call('PATCH', `/api/families/${SLUG2}`, { custom_domain: DOM }, cOwner);
      assert.equal(dup.status, 403, 'the owner of SLUG has no say in SLUG2');
      await pool.query("insert into members (email, name, role, status, family_id) values ($1,'owner2','owner','active',$2)", [`o2.${TAG}@example.test`, SLUG2]);
      const cO2 = await session(`o2.${TAG}@example.test`);
      assert.equal((await call('PATCH', `/api/families/${SLUG2}`, { custom_domain: DOM }, cO2)).status, 409);
      for (const bad of ['1.2.3.4', 'localhost', '*.example.vn', `${OWN}`, 'x.vn:8080']) assert.equal((await patch(cOwner, { custom_domain: bad })).status, 400, bad);
    });
    await t.test('verify: a manager checks the TXT record; a member cannot', async () => {
      assert.equal((await call('POST', `/api/families/${SLUG}/domain/verify`, {}, cMem)).status, 403);
      const tok = (await pool.query('select domain_token from families where id=$1', [SLUG])).rows[0].domain_token;
      FD.resolveTxt = async (name) => { assert.equal(name, `_giapha.${DOM}`); return [[`giapha-verify=${tok}`]]; };
      const ok = await call('POST', `/api/families/${SLUG}/domain/verify`, {}, cOwner);
      assert.equal(ok.json.verified, true); assert.equal(ok.json.reason, 'ok');
      assert.ok(ok.json.family.domain_verified_at);
      FD.resolveTxt = async () => [['giapha-verify=wrong']];
      const bad = await call('POST', `/api/families/${SLUG}/domain/verify`, {}, cOwner);
      assert.equal(bad.json.verified, false); assert.equal(bad.json.reason, 'mismatch');
      assert.equal(bad.json.family.domain_verified_at, null, 'a wrong record clears the verification');
      FD.resolveTxt = () => new Promise(() => {}); // the real timeout is 5 s; this check waits for it
      await pool.query('update families set domain_verified_at = now() where id=$1', [SLUG]);
      const slow = await call('POST', `/api/families/${SLUG}/domain/verify`, {}, cOwner);
      assert.equal(slow.json.reason, 'timeout');
      assert.ok(slow.json.family.domain_verified_at, 'a timeout keeps the verification as it was');
    });
    await t.test('Host routing: a verified domain opens its family; an unverified or unknown host is unchanged', async () => {
      const get = (host) => new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: '/', method: 'GET', headers: { host } }, (res) => { res.resume(); resolve({ status: res.statusCode, location: res.headers.location || null }); });
        req.on('error', reject); req.end();
      });
      const hit = await get(DOM);
      assert.equal(hit.status, 302); assert.equal(hit.location, `/#/t/${(await pool.query('select uid from families where id=$1', [SLUG])).rows[0].uid.replace(/-/g, '').slice(0, 12)}/tree`);
      const unverified = await get(DOM2);
      assert.equal(unverified.status, 200, 'not verified: served as before');
      const unknown = await get(`nobody-${TAG}.example.vn`);
      assert.equal(unknown.status, 200);
      const other = await get(`${DOM}:443`);
      assert.equal(other.status, 302, 'the port is ignored');
      const xf = await new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: '/', headers: { host: 'nobody.example.vn', 'x-forwarded-host': DOM } }, (res) => { res.resume(); resolve(res.statusCode); });
        req.on('error', reject); req.end();
      });
      assert.equal(xf, 200, 'X-Forwarded-Host is not trusted for routing');
    });
  } finally {
    await new Promise((r) => srv.close(r));
    await pool.end(); await admin.query(`drop database if exists "${dbName}"`); await admin.end();
  }
});
