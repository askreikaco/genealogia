// E2E: Customer ID on the web (390 px). The sign-in dialog and the signed-out account page show "Đăng nhập bằng tài khoản
// REIKA" only while /api/auth/providers says customer_id is on; the dialog button sits ABOVE the Google one and links to
// /auth/oidc/start. A signed-in account lists its REIKA identity under Cách đăng nhập with an unlink menu.
// Real server, own schema e2e_customer_id_ui (_isolated-db.js). The feature is switched by its env names (read per
// request); no provider is reached (the button is only a link, the page is not clicked through).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DB_URL = process.env.GP_TEST_DATABASE_URL || '';
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const skip = !DB_URL ? 'set GP_TEST_DATABASE_URL (scratch DB) to run'
  : !chromium ? 'playwright not installed (NODE_PATH)' : false;
const ENV_NAMES = ['CUSTOMER_ID_ISSUER', 'CUSTOMER_ID_CLIENT_ID', 'CUSTOMER_ID_CLIENT_SECRET', 'CUSTOMER_ID_REDIRECT'];
const OWNER = 'owner-cid-ui@test.local';
let base; let pool; let srv; let browser; let iso;
const { isolatedDb } = require('./_isolated-db');

const setFeature = (on) => {
  for (const k of ENV_NAMES) delete process.env[k];
  if (on) Object.assign(process.env, {
    CUSTOMER_ID_ISSUER: 'https://id.example.test', CUSTOMER_ID_CLIENT_ID: 'test-client',
    CUSTOMER_ID_CLIENT_SECRET: 'cid-ui-secret-not-real', CUSTOMER_ID_REDIRECT: 'https://app.example.test/auth/oidc/callback',
  });
};

test.before(async () => {
  if (skip) return;
  iso = isolatedDb(DB_URL, 'customer_id_ui');
  await iso.create();
  process.env.DATABASE_URL = iso.url; process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET ||= crypto.randomBytes(32).toString('hex');
  const { app, pool: p } = require('../../server/server');
  pool = p;
  const dir = path.join(__dirname, '..', '..', 'server', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into members (email, name, family_id, role, status) values ($1,'Chủ họ CID','duong','owner','active') on conflict (family_id, email) do nothing", [OWNER]);
  srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
test.after(async () => {
  if (skip) return;
  setFeature(false);
  await browser?.close(); srv?.close();
  await pool?.end().catch(() => {});
  await iso?.drop().catch(() => {});
});

async function anonPage(scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: scheme, serviceWorkers: 'block' });
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (route) => route.abort());
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}

test('feature on: the sign-in dialog shows the REIKA button above Google, linked to /auth/oidc/start', { skip }, async () => {
  setFeature(true);
  const { ctx, page, errors } = await anonPage();
  try {
    await page.goto(base + '/#tai-khoan');
    await page.waitForSelector('[data-oidc]:not([hidden])', { timeout: 15000 });
    const resp = page.waitForResponse((r) => r.url().includes('/api/auth/providers'));
    await page.locator('[data-acct="in"]').click();
    await resp;
    const reika = page.locator('.oidcsep a');
    await reika.waitFor({ state: 'visible', timeout: 10000 });
    assert.equal((await reika.innerText()).trim(), 'Đăng nhập bằng tài khoản REIKA');
    assert.match(await reika.getAttribute('href'), /^\/auth\/oidc\/start(\?next=.*)?$/);
    const above = await page.evaluate(() => {
      const a = document.querySelector('.oidcsep'); const g = document.querySelector('.gsep');
      return !!(a && g && (a.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    assert.equal(above, true, 'REIKA button is above the Google button');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('feature off: no REIKA button in the dialog or on the signed-out account page', { skip }, async () => {
  setFeature(false);
  const { ctx, page, errors } = await anonPage();
  try {
    await page.goto(base + '/#tai-khoan');
    await page.waitForSelector('.acc-out', { timeout: 15000 });
    const resp = page.waitForResponse((r) => r.url().includes('/api/auth/providers'));
    await page.locator('[data-acct="in"]').click();
    const body = await (await resp).json();
    assert.deepEqual(body, { customer_id: false });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.oidcsep a:visible, [data-oidc] a:visible').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('a signed-in account lists its REIKA identity with an unlink menu', { skip }, async () => {
  setFeature(true);
  const r = await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: OWNER, name: 'Chủ họ CID', sub: 'cid-ui-owner-sub' }) });
  const [pair] = r.headers.get('set-cookie').split(';');
  const aid = (await pool.query("select account_id from identities where type = 'email' and value_norm = $1", [OWNER])).rows[0].account_id;
  await pool.query("insert into identities (account_id, type, value_norm, provider_sub, verified_at, last_used_at) values ($1,'customer_id',$2,'cid-ui-sub',now(),now()) on conflict do nothing", [aid, OWNER]);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (route) => route.abort());
  await ctx.addCookies([{ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: base }]);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(base + '/#tai-khoan/dang-nhap');
    await page.waitForSelector('text=Tài khoản REIKA', { timeout: 15000 });
    await page.locator('[data-idm][aria-label*="Tài khoản REIKA"]').first().click();
    await page.waitForSelector('text=Gỡ liên kết', { timeout: 5000 });
    assert.match(await page.textContent('body'), /Gỡ liên kết/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

// Step-up (store.js handleStepUp/resumeStepUp): a sensitive call answered 401 {step_up, url} goes to that sign-in once and
// the page comes back to where it was. Mocked answers: the call, the sign-in start (which returns to the app root).
const STEP_UP_401 = { error: 'Cần đăng nhập lại bằng tài khoản REIKA để thực hiện việc này.', step_up: true, url: '/auth/oidc/start?step_up=1' };
async function stepUpCase(page, startHash, trigger, pattern) {
  await page.route(pattern, (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify(STEP_UP_401) }));
  let signInHit = 0;
  await page.route('**/auth/oidc/start**', (r) => { signInHit++; r.fulfill({ status: 302, headers: { location: '/' } }); });
  await page.goto(base + startHash);
  // the app may rewrite the family hash to its canonical slug form (#/t/<slug>/tree): wait for it, then compare to that
  await page.waitForFunction(() => /^#\/t\/[^/]+\/tree$/.test(location.hash), null, { timeout: 15000 });
  const home = await page.evaluate(() => location.hash);
  void page.evaluate(trigger).catch(() => {}); // the page leaves: the evaluation ends with the navigation
  await page.waitForURL((u) => u.pathname.startsWith('/auth/oidc/start') || u.href.includes('step_up'), { timeout: 15000 }).catch(() => {});
  await page.waitForURL((u) => !u.href.includes('step_up') && !u.pathname.startsWith('/auth/oidc'), { timeout: 15000 });
  await page.waitForLoadState('load');
  return { home, signInHit, storedKey: await page.evaluate(() => sessionStorage.getItem('gp_step_up_return')) };
}

test('step-up: role change and member removal go to the sign-in once and come back to the page', { skip }, async () => {
  const { ctx, page, errors } = await anonPage();
  try {
    const hash = '/#/duong/tree';
    const role = await stepUpCase(page, hash, () => import('/js/store.js').then((S) => S.setMemberRole('m-cid-1', 'editor', 'duong')), '**/api/members/m-cid-1/role**');
    assert.equal(role.signInHit, 1, 'one trip to the sign-in');
    assert.equal(new URL(page.url()).hash, role.home, 'back on the page it came from');
    assert.equal(role.storedKey, null, 'the return key is cleared');
    const rm = await stepUpCase(page, hash, () => import('/js/store.js').then((S) => S.removeMember('m-cid-1', 'duong')), '**/api/members/m-cid-1/remove**');
    assert.equal(rm.signInHit, 1);
    assert.equal(new URL(page.url()).hash, rm.home);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('step-up: trash purge and family export go to the sign-in and come back to the page', { skip }, async () => {
  const { ctx, page } = await anonPage();
  try {
    const hash = '/#/duong/tree';
    const purge = await stepUpCase(page, hash, () => import('/js/trash-ui.js').then((T) => T.api('POST', '/api/trash/t-cid-1/purge?family=duong', { confirm: 'x' })), '**/api/trash/t-cid-1/purge**');
    assert.equal(purge.signInHit, 1);
    assert.equal(new URL(page.url()).hash, purge.home);
    const exp = await stepUpCase(page, hash, () => import('/js/package.js').then((P) => P.downloadPackage('duong', { download: () => {} })), '**/api/families/duong/package**');
    assert.equal(exp.signInHit, 1);
    assert.equal(new URL(page.url()).hash, exp.home);
  } finally { await ctx.close(); }
});
