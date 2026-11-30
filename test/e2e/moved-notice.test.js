// E2E (mocked API, no database): the "moved" notice (federation F0). Everyone sees the banner on the tree; a manager sees
// the settings card with the move form (https only, confirmed in the danger dialog) and the undo; a member sees neither.
// Screenshots at 390 (light) with GP_SHOT_DIR: moved-tree-390.png, moved-settings-390.png.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/moved-notice.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { PERSONS, FAM: BASE_FAM } = require('./_hidden-mock');

const MOVED = 'https://gia-pha.example.test/#/duong';
const FAM = { ...BASE_FAM, moved_to: MOVED, moved_at: '2026-11-01T00:00:00Z' };
const FAM_UNMOVED = { ...BASE_FAM, moved_to: null, moved_at: null };
const MSG = { banner: 'Dòng họ này đã chuyển đến', card: 'Chuyển sang máy chủ khác', bad: 'Cần địa chỉ bắt đầu bằng https://' };

let srv; let baseUrl = '';
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; baseUrl = w.base; });
test.after(() => { srv?.close(); });

// one page as role ('guest' | 'member' | 'owner'), family as given; /api/families/* answers the family, writes are recorded
async function openAs(browser, role, hash, fam = FAM) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = []; const writes = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname; const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') { writes.push(`${req.method()} ${p}`); return json({ ok: true, moved_to: MOVED, moved_at: fam.moved_at }); }
    if (p === '/api/me') return json({ editor: null, role, status: role === 'guest' ? null : 'active', person_id: null, email: role === 'guest' ? null : 't@test.local', name: 'Tester', google: false, roles: role === 'guest' ? {} : { duong: role } });
    if (p.startsWith('/api/families/')) return json(fam);
    if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: PERSONS, next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  await page.goto(baseUrl + '/#/duong/' + hash);
  await page.waitForFunction(() => !/Đang tải/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
  return { page, ctx, errors, writes };
}

test('the tree shows the moved banner to a guest and a member, with the new address as a link', { skip }, async () => {
  const browser = await launch();
  try {
    for (const role of ['guest', 'member']) {
      const { page, ctx, errors } = await openAs(browser, role, 'tree');
      const bar = page.locator('[data-moved]');
      await bar.waitFor({ timeout: 8000 });
      assert.match(await bar.innerText(), new RegExp(MSG.banner));
      assert.equal(await bar.locator('a').getAttribute('href'), MOVED, role);
      assert.deepEqual(errors, [], `page errors (${role})`);
      if (role === 'member' && SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'moved-tree-390.png') }); }
      await ctx.close();
    }
  } finally { await browser.close(); }
});

test('no banner on a tree that has not moved', { skip }, async () => {
  const browser = await launch();
  try {
    const { page, ctx } = await openAs(browser, 'member', 'tree', FAM_UNMOVED);
    await page.waitForTimeout(400);
    assert.equal(await page.locator('[data-moved]').count(), 0);
    await ctx.close();
  } finally { await browser.close(); }
});

test('settings: a manager gets the move form (and no hidden controls); a member gets no card', { skip }, async () => {
  const browser = await launch();
  try {
    const owner = await openAs(browser, 'owner', 'cai-dat-dong-ho?tab=nang-cao', FAM_UNMOVED);
    await owner.page.locator('#moved-form').waitFor({ timeout: 8000 });
    assert.equal(await owner.page.locator('#moved-form input[name=url]').count(), 1);
    // the card's own controls are all visible (the page's other owner-only controls are not this card's business)
    const hidden = await owner.page.evaluate(() => [...document.querySelectorAll('#moved-form input, #moved-form button, #moved-form select')].filter((el) => !el.offsetParent).length);
    assert.equal(hidden, 0, 'no hidden control in the move form');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await owner.page.locator('.dzone', { hasText: MSG.card }).screenshot({ path: path.join(SHOTS, 'moved-settings-390.png') }); }
    // an http address is refused before the dialog opens
    await owner.page.fill('#moved-form input[name=url]', 'http://gia-pha.example.test/');
    await owner.page.locator('#moved-form button[type=submit]').click();
    await owner.page.waitForSelector('#moved-form .err:not([hidden])');
    assert.equal(await owner.page.locator('#moved-form .err').innerText(), MSG.bad);
    assert.equal(await owner.page.locator('dialog#dcf[open]').count(), 0, 'no dialog for a bad address');
    // a good address: the danger dialog asks, and only its confirm writes
    await owner.page.fill('#moved-form input[name=url]', MOVED);
    await owner.page.locator('#moved-form button[type=submit]').click();
    await owner.page.locator('dialog#dcf[open]').waitFor({ timeout: 4000 });
    assert.equal(owner.writes.filter((w) => w.includes('/moved')).length, 0, 'nothing sent to /moved before the confirm');
    await owner.ctx.close();

    const member = await openAs(browser, 'member', 'cai-dat-dong-ho?tab=nang-cao', FAM_UNMOVED);
    await member.page.waitForFunction(() => /Cài đặt dòng họ/.test(document.body.innerText), null, { timeout: 8000 });
    await member.page.waitForTimeout(300);
    assert.equal(await member.page.locator('#moved-form').count(), 0, 'a member has no move form');
    assert.equal(await member.page.locator('#moved-undo').count(), 0);
    await member.ctx.close();
  } finally { await browser.close(); }
});

test('settings for a moved tree: the manager sees the notice and the undo', { skip }, async () => {
  const browser = await launch();
  try {
    const owner = await openAs(browser, 'owner', 'cai-dat-dong-ho?tab=nang-cao', FAM);
    await owner.page.locator('#moved-undo').waitFor({ timeout: 8000 });
    assert.equal(await owner.page.locator('#moved-form').count(), 0);
    assert.match(await owner.page.locator('.dzone').first().innerText(), new RegExp(MSG.card));
    await owner.ctx.close();
  } finally { await browser.close(); }
});
