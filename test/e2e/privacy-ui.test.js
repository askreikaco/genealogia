// E2E: privacy UI on Thêm › Tài khoản (#tai-khoan/vung-nguy-hiem) and the policy page (/quyen-rieng-tu).
// Checks: "Tải dữ liệu của tôi" is a download link and the export is JSON with the account id; "Xóa tài khoản" stays
// disabled until the typed name matches, then requests the deletion, shows the pending date and "Hủy xóa tài khoản",
// which brings the page back to normal; the pending state survives a reload (read from the export); a family owner sees
// the transfer message and no delete button; a stale sign-in asks to sign in again; /quyen-rieng-tu is the policy page.
// Screenshots (account, pending, dialog, policy; 390 and 1280, light and dark) only when GP_SHOT_DIR is set.
// Invented names only. Real server + own schema e2e_privacy_ui.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DB_URL = process.env.GP_TEST_DATABASE_URL || '';
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const SHOT = process.env.GP_SHOT_DIR || '';
let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const skip = !DB_URL ? 'set GP_TEST_DATABASE_URL (scratch DB) to run'
  : !chromium ? 'playwright not installed (NODE_PATH)' : false;

const OWNER = 'owner-privui-e2e@test.local';
const MEMBER = 'member-privui-e2e@test.local';
const MEMBER_NAME = 'Thành viên Thử';
const STALE = 'stale-privui-e2e@test.local';
let base, pool, srv, browser, iso;
const { isolatedDb } = require('./_isolated-db');

test.before(async () => {
  if (skip) return;
  iso = isolatedDb(DB_URL, 'privacy_ui');
  await iso.create();
  process.env.DATABASE_URL = iso.url; process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET ||= crypto.randomBytes(32).toString('hex');
  const { app, pool: p } = require('../../server/server');
  pool = p;
  const dir = path.join(__dirname, '..', '..', 'server', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into persons (id, family_id, data, updated_by) values ('P001','duong',$1,'e2e') on conflict do nothing", [{ name: 'Dương Văn Tổ Thử', sex: 'm', gen: 1, died: '1900' }]);
  await pool.query("insert into members (email, name, family_id, role, status) values ($1,'Chủ họ Thử','duong','owner','active') on conflict (family_id, email) do nothing", [OWNER]);
  srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
test.after(async () => {
  if (skip) return;
  await browser?.close(); srv?.close();
  await pool?.end().catch(() => {});
  await iso?.drop().catch(() => {});
});

// A signed-in page for an account (email, display name, age of the last sign-in in ms, viewport and theme).
async function signedPage({ email, name, authAge = 0, width = 390, scheme = 'light' }) {
  const r = await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name, sub: 'e2e-sub-' + email, auth_age_ms: authAge }) });
  const [pair] = r.headers.get('set-cookie').split(';');
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, colorScheme: scheme, serviceWorkers: 'block' });
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (route) => route.abort());
  await ctx.addCookies([{ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: base }]);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}
const shot = (page, name) => (SHOT ? page.screenshot({ path: path.join(SHOT, name), fullPage: true }) : null);
// Opens a subpage by hash and waits until it is drawn (the loading line is gone) and the element is there.
async function openSub(page, hash, ready) {
  await page.goto(base + '/#' + hash);
  await page.waitForSelector('.acc-root');
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => !document.body.innerText.includes('Đang tải'));
  await page.locator(ready).first().waitFor({ state: 'visible' });
}
const DANGER = 'tai-khoan/vung-nguy-hiem';

test('download: the export is a JSON attachment with the account id', { skip }, async () => {
  const { ctx, page, errors } = await signedPage({ email: MEMBER, name: MEMBER_NAME });
  try {
    await openSub(page, DANGER, 'a[download][href="/api/me/data-export"]');
    const out = await page.evaluate(async () => {
      const r = await fetch('/api/me/data-export', { cache: 'no-store' });
      return { status: r.status, type: r.headers.get('content-type'), cd: r.headers.get('content-disposition'), j: await r.json() };
    });
    assert.equal(out.status, 200);
    assert.match(out.type, /application\/json/);
    assert.match(out.cd, /^attachment/);
    assert.match(out.j.account.id, /^[0-9a-f-]{36}$/);
    assert.equal(out.j.account.delete_requested_at, null);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('delete: confirm waits for the name; request → pending + cancel → normal', { skip }, async () => {
  const { ctx, page, errors } = await signedPage({ email: MEMBER, name: MEMBER_NAME, scheme: 'dark' });
  try {
    await openSub(page, DANGER, '[data-acct-delete]');
    await page.click('[data-acct-delete]');
    await page.waitForSelector('dialog#dcf[open]');
    const ok = 'dialog#dcf [data-rds-confirm]';
    assert.equal(await page.locator(ok).isDisabled(), true, 'disabled before the name is typed');
    await page.fill('dialog#dcf [data-rds-type]', 'Thành viên');
    assert.equal(await page.locator(ok).isDisabled(), true, 'disabled for a partial name');
    await page.fill('dialog#dcf [data-rds-type]', MEMBER_NAME);
    assert.equal(await page.locator(ok).isDisabled(), false, 'enabled once the name matches');
    await page.click(ok);
    await page.waitForFunction(() => !document.querySelector('dialog#dcf[open]'));
    await page.waitForSelector('[data-acct-cancel-del]');
    assert.match(await page.textContent('.acc-root'), /Tài khoản sẽ bị xóa vào \d{2}\/\d{2}\/\d{4}/);
    assert.equal(await page.locator('[data-acct-delete]').count(), 0, 'no second delete while pending');
    // the pending state is read again after a reload (from the export)
    await page.reload();
    await page.waitForSelector('[data-acct-cancel-del]');
    await page.click('[data-acct-cancel-del]');
    await page.waitForSelector('[data-acct-delete]');
    assert.equal(await page.locator('[data-acct-cancel-del]').count(), 0);
    assert.doesNotMatch(await page.textContent('.acc-root'), /Tài khoản sẽ bị xóa vào/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('owner: the transfer message, no delete button', { skip }, async () => {
  const { ctx, page, errors } = await signedPage({ email: OWNER, name: 'Chủ họ Thử' });
  try {
    await openSub(page, DANGER, '.acc-root');
    const t = await page.textContent('.acc-root');
    assert.match(t, /Cần chuyển quyền Chủ họ trước/);
    assert.match(t, /Họ Dương|Dương/);
    assert.equal(await page.locator('[data-acct-delete]').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('stale sign-in: the dialog asks to sign in again', { skip }, async () => {
  const { ctx, page, errors } = await signedPage({ email: STALE, name: 'Thử Cũ', authAge: 11 * 60e3 });
  try {
    await openSub(page, DANGER, '[data-acct-delete]');
    await page.click('[data-acct-delete]');
    await page.waitForSelector('dialog#dcf[open]');
    await page.fill('dialog#dcf [data-rds-type]', 'Thử Cũ');
    await page.click('dialog#dcf [data-rds-confirm]');
    await page.waitForSelector('dialog#dcf .rds-confirm__error:not([hidden])');
    assert.match(await page.textContent('dialog#dcf .rds-confirm__error'), /Đăng nhập lại/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('policy page: /quyen-rieng-tu is served as the standalone page', { skip }, async () => {
  const r = await fetch(base + '/quyen-rieng-tu');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Phiên bản 1/);
  assert.match(html, /<title>Chính sách quyền riêng tư<\/title>/);
  assert.doesNotMatch(html, /id="app"/, 'not the SPA shell');
});

// Screenshots only (GP_SHOT_DIR): account, dialog, pending and policy at 390 and 1280, light and dark.
test('screenshots: account, dialog, pending, policy', { skip: skip || !SHOT }, async () => {
  for (const width of [390, 1280]) for (const scheme of ['light', 'dark']) {
    const tag = `${width}-${scheme}`;
    const name = 'Ảnh Thử ' + tag;
    const { ctx, page } = await signedPage({ email: `shots-${tag}@test.local`, name, width, scheme });
    try {
      await openSub(page, 'tai-khoan', '.acc-head');
      await shot(page, `account-${tag}.png`);
      await openSub(page, DANGER, '[data-acct-delete]');
      await page.click('[data-acct-delete]');
      await page.waitForSelector('dialog#dcf[open]');
      await page.fill('dialog#dcf [data-rds-type]', name);
      await shot(page, `delete-dialog-${tag}.png`);
      await page.click('dialog#dcf [data-rds-confirm]');
      await page.waitForSelector('[data-acct-cancel-del]');
      await shot(page, `account-pending-${tag}.png`);
      await page.goto(base + '/quyen-rieng-tu');
      await page.waitForLoadState('networkidle');
      await shot(page, `policy-${tag}.png`);
    } finally { await ctx.close(); }
  }
});
