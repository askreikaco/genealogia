'use strict';
// G1 (owner 2026-11-30): the Honor Code is given when the account is created. The consent line shows only where an account
// is created (the sign-in and the invite-accept screens) and links to the public Cam kết page, which shows the date and how.
// Screenshots at 390 px and 1600 px with GP_SHOT_DIR.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');

const AGREED = { pledged_at: '2026-11-30T03:00:00.000Z', pledged_how: 'khi tạo tài khoản' };
const VPS = [{ width: 390, height: 844, tag: '390' }, { width: 1600, height: 1000, tag: '1600' }];
let srv, base = '';
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; base = w.base; setBase(w.base);
});
test.after(() => { srv?.close(); });

const shot = (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); return page.screenshot({ path: path.join(SHOTS, name) }); } };
const account = () => ({ name: 'Tester', given_name: 'Tester', family_name: '', initial: 'T', emails: [{ id: 'e1', email: 'tester@test.local', primary: true, verified: true }],
  linked: [], passkeys: [], sessions: [{ id: 's1', current: true, label: 'Trình duyệt này', last_seen_at: AGREED.pledged_at }], families: [], memberships: [], events: [], totp: { enabled: false } });

// The account's own answers: /api/me carries the date and how; /api/account is the signed-in account (401 for a guest).
async function mocks(page, { signedIn }) {
  await page.route('**/api/**', (route, req) => {
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: signedIn ? 'owner' : null, status: signedIn ? 'active' : null, person_id: null, email: signedIn ? 'tester@test.local' : null, name: signedIn ? 'Tester' : '', google: false, roles: signedIn ? { duong: 'owner' } : {}, acct: signedIn ? 'g-test' : null, accounts: signedIn ? 1 : 0, pledged_at: signedIn ? AGREED.pledged_at : null, pledged_how: signedIn ? AGREED.pledged_how : null });
    if (p === '/api/account') return signedIn ? json(account()) : json({ error: 'Đăng nhập để xem.' }, 401);
    if (p.startsWith('/api/offers/')) return json({ family: 'Họ Dương', email: 'nguoi-moi@example.com', expires_at: '2099-01-01T00:00:00.000Z' });
    return route.fallback();
  });
}

test('sign-in: the consent line links to the commitment page; a guest reads it there (text, no status)', { skip }, async () => {
  const browser = await launch();
  browser.pledgeOff = true;
  try {
    for (const vp of VPS) {
      const { page } = await open(browser, { role: 'guest', path: '#tai-khoan', viewport: { width: vp.width, height: vp.height } });
      await mocks(page, { signedIn: false });
      await page.reload();
      await page.waitForSelector('.pledge-note', { timeout: 15000 });
      assert.equal(await page.getAttribute('.pledge-note a', 'href'), '#tai-khoan/cam-ket', 'the line links to the page');
      await shot(page, `signin-notice-${vp.tag}.png`);
      await page.locator('.pledge-note a').evaluate((el) => el.click());
      await page.waitForSelector('.acc-root :text("Năm điều")', { timeout: 15000 });
      assert.match(await page.textContent('.acc-root'), /Ghi nguồn khi có thể/, 'the text is shown to a guest');
      assert.equal(await page.locator('.acc-root :text("Đã đồng ý")').count(), 0, 'no status for a guest');
      await page.context().close();
    }
  } finally { await browser.close(); }
});

test('invite-accept: the consent line is on the invitation screen', { skip }, async () => {
  const browser = await launch();
  browser.pledgeOff = true;
  try {
    for (const vp of VPS) {
      const { page } = await open(browser, { role: 'guest', path: '#offer/TOKEN-THU', viewport: { width: vp.width, height: vp.height } });
      await mocks(page, { signedIn: false });
      await page.reload();
      await page.waitForSelector('.pledge-note', { timeout: 15000 });
      assert.match(await page.textContent('.pledge-note'), /Khi tiếp tục, bạn đồng ý với Cam kết đóng góp\./);
      await shot(page, `invite-accept-notice-${vp.tag}.png`);
      await page.context().close();
    }
  } finally { await browser.close(); }
});

test('Tài khoản: the row shows the date; the Cam kết page shows the date and how, with no button', { skip }, async () => {
  const browser = await launch();
  browser.pledgeOff = true;
  try {
    for (const vp of VPS) {
      const { page } = await open(browser, { role: 'owner', path: '#tai-khoan', viewport: { width: vp.width, height: vp.height } });
      await mocks(page, { signedIn: true });
      await page.reload();
      await page.waitForSelector('a[href="#tai-khoan/cam-ket"]', { timeout: 15000 });
      assert.match(await page.textContent('a[href="#tai-khoan/cam-ket"]'), /Đã đồng ý ngày 30\/11\/2026/, 'the row shows the date');
      await shot(page, `camket-row-${vp.tag}.png`);
      await page.evaluate(() => { location.hash = '#tai-khoan/cam-ket'; });
      await page.waitForSelector('.acc-root :text("Năm điều")', { timeout: 15000 });
      assert.match(await page.textContent('.acc-root'), /Đã đồng ý ngày 30\/11\/2026 \(khi tạo tài khoản\)/, 'the date and how');
      assert.equal(await page.locator('[data-pledge-agree]').count(), 0, 'no agree button');
      await shot(page, `camket-page-${vp.tag}.png`);
      await page.context().close();
    }
  } finally { await browser.close(); }
});
