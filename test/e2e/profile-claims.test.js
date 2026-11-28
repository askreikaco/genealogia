// E2E (PR B1): profile claims on a mocked API (no database). The profile ⋯ offers "Đây là tôi" for a living person and
// "Tôi là con cháu người này" for a deceased one; the self claim form ticks its checklist and sends the evidence and the
// file; the profile row "Người quản lý hồ sơ: <name>" shows the names to a signed-in viewer and only the count to a guest;
// a guest who picks a claim is asked to sign in. No hidden interactive element on the profile (AUDIT).
// Screenshots into GP_SHOT_DIR when set: 390 light (menu, form, row) and 1280 dark (row).
//   NODE_PATH=<dir with playwright> node --test test/e2e/profile-claims.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { AUDIT } = require('./_hidden-mock');

const LIV = 'P901'; const DEAD = 'P902'; const ROOT = 'P903';
const PERSONS = [
  { id: ROOT, deleted: false, v: 1, data: { gen: 3, sex: 'm', name: 'Lê Văn Tổ', born: '1870', died: '1930', order: 0 } },
  { id: DEAD, deleted: false, v: 1, data: { gen: 4, sex: 'm', name: 'Lê Văn Mất', born: '1900', died: '1950', parent: ROOT, order: 1 } },
  { id: LIV, deleted: false, v: 1, data: { gen: 4, sex: 'm', name: 'Lê Văn Sống', born: '1990', parent: ROOT, order: 2 } },
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', visibility: 'public' };
const EVID = 'Ảnh chụp giấy tờ tùy thân và sổ hộ khẩu do chính tôi giữ, có tên tôi.';

// The claim state the server gives for one person and viewer (managers: names for a signed-in member only).
const claimState = (id, signedIn) => {
  const dead = id === DEAD;
  return { person_id: id, kind: dead ? 'descendant' : 'self', dead, signed_in: signedIn, can_claim: signedIn,
    block: signedIn ? null : 'Cần đăng nhập bằng Google để nhận quản lý hồ sơ.', my_claim: null, open: null, managers_count: 1,
    managers: signedIn ? [{ name: 'Lê Thị Quản', role: null }] : null, managed_by_me: false, pending_suggestions: 0 };
};

function setup(browser, { signedIn, width = 390, height = 844, scheme = 'light' }) {
  return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, colorScheme: scheme }).then(async (ctx) => {
    const page = await ctx.newPage();
    const calls = []; const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
    await page.route('**/api/**', (route, req) => {
      const u = new URL(req.url()); const p = u.pathname; const m = req.method();
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      if (m !== 'GET') calls.push({ method: m, path: p, body });
      const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
      if (p === '/api/me') return json(signedIn
        ? { editor: null, role: 'member', status: 'active', person_id: null, email: 'tester@example.test', name: 'Tester', google: true, roles: { duong: 'member' } }
        : { editor: null, role: 'guest', status: null, person_id: null, email: null, name: null, google: false, roles: {} });
      if (p.startsWith('/api/families/')) return json(FAM);
      const cm = p.match(/^\/api\/persons\/(P\d+)\/claim$/);
      if (cm && m === 'GET') return json(claimState(cm[1], signedIn));
      if (cm && m === 'POST') return json({ ok: true, id: 9, kind: cm[1] === DEAD ? 'descendant' : 'self', notice_until: Date.now() + 30 * 86400e3 });
      if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: PERSONS, next_since: 1 } : { items: [], next_since: Number(since) }); }
      if (p.startsWith('/api/suggestions') || p.endsWith('/suggestions')) return json({ items: [], counts: {} });
      return json({});
    });
    return { ctx, page, calls, errors };
  });
}
// one static server for the file (web/ on a free port), closed after the last test
let web = null;
test.before(async () => { if (!skip) web = await startWeb(); });
test.after(() => web?.srv.close());
async function openProfile(page, id) {
  await page.goto(`${web.base}/#/duong/person/${id}`);
  await page.waitForSelector('[data-menu][data-menu-ctx="prof"]', { timeout: 10000 });
  await page.waitForTimeout(250);
}
const menuItems = (page) => page.$$eval('.rds-menu__item, [role=menuitem]', (els) => els.map((e) => e.textContent.trim()));

test('the ⋯ on a living person: "Đây là tôi" and not "Tôi là con cháu"; on a deceased one the reverse', { skip }, async (t) => {
  const browser = await launch(); t.after(() => browser.close());
  const a = await setup(browser, { signedIn: true }); t.after(() => a.ctx.close());
  await openProfile(a.page, LIV);
  await a.page.click(`[data-menu="${LIV}"][data-menu-ctx="prof"]`);
  await a.page.waitForTimeout(200);
  const live = await menuItems(a.page);
  assert.ok(live.includes('Đây là tôi'), `living: ${live.join(' | ')}`);
  assert.ok(!live.includes('Tôi là con cháu người này'), 'a living person is not a deceased one');
  await a.page.keyboard.press('Escape');
  await openProfile(a.page, DEAD);
  await a.page.click(`[data-menu="${DEAD}"][data-menu-ctx="prof"]`);
  await a.page.waitForTimeout(200);
  const dead = await menuItems(a.page);
  assert.ok(dead.includes('Tôi là con cháu người này'), `deceased: ${dead.join(' | ')}`);
  assert.ok(!dead.includes('Đây là tôi'), 'a deceased person is never "Đây là tôi"');
  if (SHOTS) { await openProfile(a.page, LIV); await a.page.click(`[data-menu="${LIV}"][data-menu-ctx="prof"]`); await a.page.waitForTimeout(200); await a.page.screenshot({ path: path.join(SHOTS, 'profile-claim-menu-390-light.png') }); }
  assert.deepStrictEqual(a.errors, [], 'no page errors');
});

test('the self claim form: the checklist ticks, the evidence and the file are sent to the person’s claim route', { skip }, async (t) => {
  const browser = await launch(); t.after(() => browser.close());
  const a = await setup(browser, { signedIn: true }); t.after(() => a.ctx.close());
  await openProfile(a.page, LIV);
  await a.page.click(`[data-menu="${LIV}"][data-menu-ctx="prof"]`);
  await a.page.getByText('Đây là tôi', { exact: true }).first().click();
  await a.page.waitForSelector('dialog.dlg[open] [data-checks]');
  const done = () => a.page.$$eval('[data-checks] li', (els) => els.map((e) => e.dataset.done === '1'));
  assert.deepStrictEqual(await done(), [false, false], 'both to do at first');
  assert.strictEqual(await a.page.locator('dialog.dlg[open] select[name=relation]').count(), 0, 'no relation to pick: it follows the kind');
  await a.page.fill('dialog.dlg[open] textarea[name=evidence]', 'Sổ gia phả bản chép tay, trang 3.');
  assert.deepStrictEqual(await done(), [false, false], 'under 40 characters: not yet');
  await a.page.fill('dialog.dlg[open] textarea[name=evidence]', EVID);
  assert.strictEqual((await done())[0], true, '40+ characters: met');
  await a.page.setInputFiles('dialog.dlg[open] input[name=file]', { name: 'giay-to.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 thu') });
  assert.deepStrictEqual(await done(), [true, true]);
  if (SHOTS) await a.page.screenshot({ path: path.join(SHOTS, 'profile-claim-form-390-light.png') });
  assert.strictEqual(await a.page.locator('dialog.dlg[open] button.btn:not(.gh):not(.ter)').count(), 1, 'one primary button in the sheet');
  await a.page.click('dialog.dlg[open] button.btn:not(.gh):not(.ter)');
  await a.page.waitForTimeout(300);
  const post = a.calls.find((c) => c.method === 'POST' && c.path === `/api/persons/${LIV}/claims`);
  assert.ok(post, 'the claim goes to the person’s claim route');
  assert.strictEqual(post.body.evidence, EVID);
  assert.strictEqual(post.body.file.name, 'giay-to.pdf');
  assert.deepStrictEqual(a.errors, [], 'no page errors');
});

test('the profile row: the managers’ names for a signed-in viewer; only the count for a guest', { skip }, async (t) => {
  const browser = await launch(); t.after(() => browser.close());
  const a = await setup(browser, { signedIn: true, width: 390 }); t.after(() => a.ctx.close());
  await openProfile(a.page, DEAD);
  await a.page.waitForSelector('.claim-prof');
  assert.match(await a.page.textContent('.claim-prof'), /Người quản lý hồ sơ: Lê Thị Quản/);
  assert.strictEqual(await a.page.locator('.claim-prof button').count(), 0, 'no claim button for someone who does not manage it');
  const audit = await a.page.evaluate(AUDIT);
  assert.deepStrictEqual(audit, [], `hidden interactive elements: ${audit.join(' ; ')}`);
  if (SHOTS) await a.page.screenshot({ path: path.join(SHOTS, 'profile-claim-row-390-light.png'), fullPage: true });

  const g = await setup(browser, { signedIn: false, width: 1280, height: 900, scheme: 'dark' }); t.after(() => g.ctx.close());
  await openProfile(g.page, DEAD);
  await g.page.waitForSelector('.claim-prof');
  const row = await g.page.textContent('.claim-prof');
  assert.match(row, /Có người quản lý hồ sơ/);
  assert.doesNotMatch(row, /Lê Thị Quản/, 'a guest sees no names');
  if (SHOTS) await g.page.screenshot({ path: path.join(SHOTS, 'profile-claim-row-1280-dark.png'), fullPage: true });
});

test('a guest who picks a claim is asked to sign in; nothing is sent', { skip }, async (t) => {
  const browser = await launch(); t.after(() => browser.close());
  const g = await setup(browser, { signedIn: false }); t.after(() => g.ctx.close());
  await openProfile(g.page, LIV);
  await g.page.click(`[data-menu="${LIV}"][data-menu-ctx="prof"]`);
  await g.page.getByText('Đây là tôi', { exact: true }).first().click();
  await g.page.waitForTimeout(300);
  assert.strictEqual(await g.page.locator('dialog.dlg[open] [data-checks]').count(), 0, 'no claim sheet for a guest');
  assert.ok(await g.page.locator('dialog[open]').count() > 0, 'a sign-in prompt opens instead');
  assert.strictEqual(g.calls.filter((c) => c.method === 'POST').length, 0, 'nothing sent');
  assert.deepStrictEqual(g.errors, [], 'no page errors');
});
