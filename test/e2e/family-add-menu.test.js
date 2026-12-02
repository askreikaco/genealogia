// E2E (mocked API, no database): the family list's "+" opens one choice sheet "Thêm dòng họ" with the three entries
// (create, import a package, follow a tree). The page body has no import or follow rows; each row opens its page; Esc
// and an outside tap close the sheet; the sheet works at 390 (bottom sheet) and 1600 (centred). Screenshots when
// GP_SHOT_DIR is set: addmenu-390-page.png, addmenu-390-sheet.png, addmenu-1600-page.png, addmenu-1600-sheet.png.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/family-add-menu.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { FAM: BASE_FAM } = require('./_hidden-mock');

const ROWS = ['#lap-gia-pha', '#/tat-ca/nhap-goi', '#/tat-ca/theo-doi'];
const TITLES = ['Lập gia phả mới', 'Nhập gói (.zip) từ máy chủ khác', 'Theo dõi cây ở máy chủ khác'];

let srv; let baseUrl = '';
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; baseUrl = w.base; });
test.after(() => { srv?.close(); });

async function openAt(browser, width, hash) {
  const height = width > 900 ? 900 : 844;
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor: 2, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') return json({ ok: true });
    if (p === '/api/me') return json({ editor: null, role: 'guest', status: null, person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: {} });
    if (p === '/api/families') return json({ items: [{ ...BASE_FAM, my_role: 'owner' }] });
    if (p.startsWith('/api/families/')) return json(BASE_FAM);
    if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: [], next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  await page.goto(baseUrl + '/#' + hash);
  await page.waitForSelector('[data-addfam]', { timeout: 10000 });
  await page.waitForTimeout(300);
  return { page, ctx, errors };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); };

test('the family list body has no import or follow rows; the list follows the toolbar', { skip }, async () => {
  const b = await launch();
  try {
    for (const width of [390, 1600]) {
      const { page, ctx, errors } = await openAt(b, width, '/tat-ca/tree');
      assert.equal(await page.locator('#main a[href="#/tat-ca/nhap-goi"]').count(), 0, `no import row at ${width}`);
      assert.equal(await page.locator('#main a[href="#/tat-ca/theo-doi"]').count(), 0, `no follow row at ${width}`);
      assert.equal(await page.locator('#main .calm', { hasText: 'Nhập gói' }).count(), 0);
      assert.equal(await page.locator('.lbar').evaluate((el) => el.nextElementSibling.id), 'flist', 'the list is the first content after the toolbar');
      const add = page.locator('[data-addfam]');
      assert.equal(await add.getAttribute('aria-label'), 'Thêm dòng họ');
      assert.equal(await page.locator('#main a[href="#lap-gia-pha"].fbtn').count(), 0, 'the + is a button, not a link');
      if (width === 390) await shot(page, 'addmenu-390-page.png');
      else await shot(page, 'addmenu-1600-page.png');
      assert.deepStrictEqual(errors, []);
      await ctx.close();
    }
  } finally { await b.close(); }
});

test('"+" opens the sheet with the three choices in order; each row opens its page', { skip }, async () => {
  const b = await launch();
  try {
    const { page, ctx, errors } = await openAt(b, 390, '/tat-ca/tree');
    await page.locator('[data-addfam]').click();
    const dlg = page.locator('dialog#addfam');
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await dlg.locator('.rds-sheet-d__title').innerText(), 'Thêm dòng họ');
    const links = dlg.locator('a.calm');
    assert.equal(await links.count(), 3);
    assert.deepEqual(await links.evaluateAll((els) => els.map((e) => e.getAttribute('href'))), ROWS);
    for (let i = 0; i < 3; i++) assert.ok((await links.nth(i).innerText()).includes(TITLES[i]), `row ${i + 1} title`);
    assert.ok((await links.nth(1).innerText()).includes('Tạo dòng họ mới từ gói đã tải về'));
    assert.ok((await links.nth(2).innerText()).includes('Xem hoặc giữ bản sao phần công khai'));
    await shot(page, 'addmenu-390-sheet.png');
    await links.nth(1).click();
    await page.waitForSelector('#pkgfile', { timeout: 8000 });
    assert.equal(await page.evaluate(() => location.hash), '#/tat-ca/nhap-goi');
    await ctx.close();

    for (const [i, marker] of [[0, null], [2, '#follow-form']]) {
      const again = await openAt(b, 390, '/tat-ca/tree');
      await again.page.locator('[data-addfam]').click();
      await again.page.locator('dialog#addfam a.calm').nth(i).click();
      if (marker) await again.page.waitForSelector(marker, { timeout: 8000 });
      else await again.page.waitForFunction(() => location.hash === '#lap-gia-pha', null, { timeout: 8000 });
      assert.equal(await again.page.evaluate(() => location.hash), ROWS[i]);
      assert.deepStrictEqual(again.errors, []);
      await again.ctx.close();
    }
    assert.deepStrictEqual(errors, []);
  } finally { await b.close(); }
});

test('Esc and an outside tap close the sheet, at 390 and at 1600', { skip }, async () => {
  const b = await launch();
  try {
    for (const width of [390, 1600]) {
      const { page, ctx, errors } = await openAt(b, width, '/tat-ca/tree');
      const dlg = page.locator('dialog#addfam');
      await page.locator('[data-addfam]').click();
      await dlg.waitFor({ state: 'visible', timeout: 5000 });
      const box = await dlg.boundingBox();
      if (width === 390) assert.ok(box.width >= 350 && box.width <= 390, `bottom sheet nearly full width (${box.width})`);
      else assert.ok(box.width >= 320 && box.width <= 720, `centred modal, not full width (${box.width})`);
      if (width === 1600) await shot(page, 'addmenu-1600-sheet.png');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.getElementById('addfam'), null, { timeout: 5000 });
      // reopen, then an outside tap (the scrim above the sheet)
      await page.locator('[data-addfam]').click();
      await dlg.waitFor({ state: 'visible', timeout: 5000 });
      await page.mouse.click(5, 5);
      await page.waitForFunction(() => !document.getElementById('addfam'), null, { timeout: 5000 });
      assert.equal(await page.evaluate(() => location.hash), '#/tat-ca/tree', 'closing does not navigate');
      assert.deepStrictEqual(errors, []);
      await ctx.close();
    }
  } finally { await b.close(); }
});

// Row menu (⋯) on "Dòng họ của bạn": per role items, the visibility switch saves through PATCH and the tag follows,
// a member sees no settings items, and the row link still opens the tree. The mock keeps the families in memory.
// the permanent short uid of each fixture family (the server sends it; the page links carry it)
const SHORTS = { duong: '0123abcd1234', 'kha-ben': 'abcdef012345' };
function famRec(id, slug, name, extra = {}) {
  return { id, slug, name, han: '', visibility: 'public', has_emblem: false, people: 3, short_uid: SHORTS[id] || null, ...extra };
}
async function openRows(browser, state, hash = '/tat-ca/tree') {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = []; const patches = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() === 'PATCH' && p.startsWith('/api/families/')) {
      const slug = decodeURIComponent(p.split('/').pop()); const body = JSON.parse(req.postData() || '{}');
      patches.push({ slug, body });
      const f = state.families.find((x) => x.slug === slug); Object.assign(f, body);
      return json({ family: f });
    }
    if (req.method() !== 'GET') return json({ ok: true });
    if (p === '/api/me') return json({ editor: null, role: 'guest', status: null, person_id: null, email: 't@test.local', name: 'Tester', google: true, roles: state.roles });
    if (p === '/api/families') return json({ items: state.families });
    if (p.startsWith('/api/families/')) return json(state.families.find((x) => x.slug === decodeURIComponent(p.split('/').pop())) || state.families[0]);
    if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: [], next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  await page.goto(baseUrl + '/#' + hash);
  await page.waitForSelector('#flist .cay-h', { timeout: 10000 });
  await page.waitForTimeout(300);
  return { page, ctx, errors, patches };
}
const menuItems = async (page) => page.locator('[role="menu"] [role="menuitem"]').allInnerTexts();
const rowOf = (page, name) => page.locator('#flist .cay-item', { hasText: name });

test('row ⋯ menu: owner gets the settings tabs and the visibility switch; the switch saves and the tag follows', { skip }, async () => {
  const b = await launch();
  try {
    const state = { roles: { duong: 'owner' }, families: [famRec('duong', 'duong', 'Họ Dương', { my_role: 'owner' })] };
    const { page, ctx, errors, patches } = await openRows(b, state);
    const row = rowOf(page, 'Họ Dương');
    // wait for the painted row (its role tag) and for the ⋯ button to be visible and enabled, then click
    await row.locator('.rds-tag, .tag', { hasText: 'Chủ họ' }).waitFor({ state: 'visible', timeout: 10000 });
    const more = row.locator('[data-fam-menu]');
    await more.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction((el) => el && !el.disabled, await more.elementHandle(), { timeout: 10000 });
    assert.match(await row.locator('.rds-tag, .tag').allInnerTexts().then((t) => t.join('|')), /Chủ họ.*Công khai/);
    await more.click();
    assert.deepEqual(await menuItems(page), ['Mở cây', 'Sửa thông tin', 'Quyền riêng tư', 'Ai thấy: Công khai']);
    await page.getByRole('menuitem', { name: 'Sửa thông tin' }).click();
    await page.waitForFunction(() => location.hash === '#/t/0123abcd1234/cai-dat-dong-ho?tab=thong-tin', null, { timeout: 5000 });
    await page.goBack();
    await page.waitForSelector('#flist .cay-h', { timeout: 10000 });
    const again = rowOf(page, 'Họ Dương');
    await again.locator('.rds-tag, .tag', { hasText: 'Chủ họ' }).waitFor({ state: 'visible', timeout: 10000 });
    await again.locator('[data-fam-menu]').waitFor({ state: 'visible', timeout: 10000 });
    await again.locator('[data-fam-menu]').click();
    await page.getByRole('menuitem', { name: 'Ai thấy: Công khai' }).click();
    const dlg = page.locator('dialog#visfam');
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    // a click, not check(): a saved choice closes the sheet, so check()'s state verify would find the radio gone
    await dlg.locator('input[name=vis][value="link"]').click();
    await page.waitForFunction(() => !document.getElementById('visfam'), null, { timeout: 5000 });
    assert.deepEqual(patches, [{ slug: 'duong', body: { visibility: 'link' } }]);
    await page.waitForFunction(() => /Có đường dẫn/.test(document.querySelector('#flist')?.textContent || ''), null, { timeout: 5000 });
    assert.match(await rowOf(page, 'Họ Dương').locator('.rds-tag, .tag').allInnerTexts().then((t) => t.join('|')), /Có đường dẫn/);
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});

test('row ⋯ menu: a member sees only Mở cây; a follower who is no member sees Đang theo dõi and Bỏ theo dõi; the row opens the tree', { skip }, async () => {
  const b = await launch();
  try {
    const state = { roles: { 'kha-ben': 'member' }, families: [
      famRec('kha-ben', 'kha-ben', 'Họ Kha Bến', { my_role: 'member' }),
      famRec('duong', 'duong', 'Họ Dương', { my_role: null }) ] };
    const { page, ctx, errors } = await openRows(b, state);
    const member = rowOf(page, 'Họ Kha Bến');
    assert.equal(await member.locator('.rds-tag, .tag', { hasText: 'Thành viên' }).count(), 1);
    await member.locator('[data-fam-menu]').click();
    assert.deepEqual(await menuItems(page), ['Mở cây']);
    await page.keyboard.press('Escape');
    const follower = rowOf(page, 'Họ Dương');
    assert.equal(await follower.locator('.rds-tag, .tag').count(), 1, 'non-member: one tag');
    assert.equal(await follower.locator('.rds-tag, .tag', { hasText: 'Đang theo dõi' }).count(), 1);
    await follower.locator('[data-fam-menu]').click();
    assert.deepEqual(await menuItems(page), ['Mở cây', 'Bỏ theo dõi']);
    await page.keyboard.press('Escape');
    await member.locator('a.calm').click();
    await page.waitForFunction(() => location.hash === '#/t/abcdef012345/tree', null, { timeout: 5000 });
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});
