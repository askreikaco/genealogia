// E2E (mocked API, no database): "Nguồn tài liệu" and "Thùng rác" in the compact shape. One toolbar with the one add
// icon (editor only); dense rows with a trailing ⋯ menu; the add / edit form opens in a sheet; the menu holds Mở liên kết,
// Sửa, Xóa (Xóa explains why it is blocked when a source is used). Thùng rác: an intro line, three counted sections
// (Chờ duyệt xóa · n, Đã xóa · n, Lưu trữ · n), one row per item with its main button and the ⋯ menu for the rest, the
// danger zone last, styled empty states. 390 px light.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/sources-trash-compact.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');

const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const iso = (n) => new Date(Date.now() + n * 86400e3).toISOString();
const SRC = { items: [
  { id: 's1', title: 'Gia phả Dương tộc (bản chép tay 1932)', kind: 'gia_pha', author: 'Dương Văn Hiếu', year: 1932, url: '', note: '', uses: 12 },
  { id: 's2', title: 'Bia mộ Dương Văn Tổ, xã Vĩnh Lộc', kind: 'bia_mo', author: '', year: 1958, url: 'https://example.test/bia-mo', note: '', uses: 0 },
  { id: 's3', title: 'Lời kể của cụ Dương Thị Hai', kind: 'loi_ke', author: 'Dương Thị Hai', year: 1990, url: '', note: '', uses: 3 },
  { id: 's4', title: 'Giấy khai sinh bản sao (xã Củ Chi)', kind: 'giay_to', author: 'UBND xã Củ Chi', year: 1951, url: '', note: '', uses: 1 },
  { id: 's5', title: 'Sách lịch sử làng Vĩnh Lộc', kind: 'khac', author: 'Nhiều tác giả', year: 2005, url: '', note: '', uses: 0 } ] };
const TRASH = { days: { trash: 30 }, can_archive: true, can_purge: true, items: [
  { id: 1, kind: 'person', kind_vi: 'Người', label: 'Trần Văn Bốn', reason: 'Nhập trùng hồ sơ', state: 'pending', requested_by: 'Quản trị B', requested_at: iso(-1), due_at: null, mine: false, impact: { descendants: 3, relations: 4, events: 2 } },
  { id: 4, kind: 'person', kind_vi: 'Người', label: 'Võ Văn Bảy', reason: 'Dữ liệu sai', state: 'pending', requested_by: 'Chủ họ', requested_at: iso(-2), due_at: iso(1), mine: true, impact: null },
  { id: 2, kind: 'event', kind_vi: 'Sự kiện', label: 'Giỗ cụ Tổ 2019', reason: null, state: 'trash', deleted_by: 'Chủ họ', deleted_at: iso(-3), days_left: 27, mine: false },
  { id: 5, kind: 'event', kind_vi: 'Sự kiện', label: 'Đám cưới 1955', reason: 'Trùng sự kiện', state: 'trash', deleted_by: 'Quản trị A', deleted_at: iso(-6), days_left: 24, mine: false },
  { id: 3, kind: 'person', kind_vi: 'Người', label: 'Lê Thị Năm', reason: 'Sai người', state: 'archive', deleted_by: 'Chủ họ', deleted_at: iso(-40), mine: false, living: false },
  { id: 7, kind: 'event', kind_vi: 'Sự kiện', label: 'Nghề thợ mộc 1960', reason: null, state: 'archive', deleted_by: 'Quản trị A', deleted_at: iso(-50), mine: false } ] };

let base; let srv; let browser;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; base = w.base; setBase(base); browser = await launch(); });
test.after(async () => { await browser?.close(); srv?.close(); });

// A page as owner (or another role) with the mocked routes; reload so the routes answer the first fetch.
async function pageFor(hash, { role = 'owner', src = SRC, trash = TRASH } = {}) {
  const s = await open(browser, { role, path: hash, viewport: { width: 390, height: 844 }, scheme: 'light' });
  const p = s.page;
  await p.route('**/api/families/*/sources**', (r) => (r.request().method() === 'GET' ? json(r, src) : json(r, { ok: true })));
  await p.route(/\/api\/trash\/count/, (r) => json(r, { pending: 2, unread: 0 }));
  await p.route(/\/api\/trash\/seen/, (r) => json(r, { ok: true }));
  await p.route(/\/api\/trash\?/, (r) => json(r, trash));
  s.log.errors.length = 0; await p.reload();
  await p.waitForLoadState('networkidle'); // the app paints a page twice on a first visit: wait until it settles
  return s;
}
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const menuTexts = (p) => p.locator('.rds-menu [role=menuitem]').allInnerTexts();

test('Nguồn tài liệu: one toolbar with the one add icon; "Nguồn · n" heading; dense single-line rows with a ⋯ menu', { skip }, async () => {
  const s = await pageFor('#nguon-tai-lieu');
  const p = s.page;
  try {
    await p.waitForSelector('.srcl-row', { timeout: 15000 });
    assert.equal(await p.locator('.lbar [data-sp-new]').count(), 1, 'one add control, in the toolbar');
    assert.equal(await p.locator('.lbar .srch input').count(), 1, 'search in the toolbar');
    assert.equal((await p.locator('#main .mg-h').allInnerTexts()).join('|'), 'Nguồn · 5');
    assert.equal(await p.locator('.srcl-row').count(), 5, 'one row per source');
    const heights = await p.locator('.srcl-row').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    for (const h of heights) assert.ok(h <= 84, `a dense row, not a card (${Math.round(h)} px)`);
    const sub = await p.locator('.srcl-row .calm-s').evaluateAll((els) => els.map((e) => ({ ws: getComputedStyle(e).whiteSpace, h: e.getBoundingClientRect().height })));
    for (const x of sub) { assert.equal(x.ws, 'nowrap', 'the subtitle is one line'); assert.ok(x.h < 24, `one line tall (${Math.round(x.h)} px)`); }
    assert.match(await p.locator('.srcl-row').first().innerText(), /Gia phả \(sách\)/, 'kind tag in the subtitle');
    assert.equal(await p.locator('.srcl-row .calm-act').count(), 5, 'every row has its ⋯ button (editor)');
    assert.equal(await noSideScroll(p), true, 'no sideways scroll at 390');
    await p.locator('.srcl-row').nth(0).locator('[data-sp-more]').nth(1).click();
    await p.waitForSelector('.rds-menu [role=menuitem]');
    const items = await menuTexts(p);
    assert.ok(items.includes('Sửa') && items.includes('Xóa'), `menu: ${items.join(' | ')}`);
    assert.equal(await p.locator('.rds-menu [data-sp-del]').getAttribute('data-danger'), '', 'Xóa is the red item');
    await p.keyboard.press('Escape');
    assert.deepEqual(s.log.errors, []);
  } finally { await s.ctx.close(); }
});

test('Nguồn tài liệu: the add and edit form opens in a sheet; a used source says why Xóa is blocked; a link opens from ⋯', { skip }, async () => {
  const s = await pageFor('#nguon-tai-lieu');
  const p = s.page;
  try {
    await p.waitForSelector('.srcl-row', { timeout: 15000 });
    await p.click('.lbar [data-sp-new]');
    await p.waitForSelector('dialog.dlg[open] [data-sr="title"]', { timeout: 5000 });
    assert.equal(await p.locator('[data-sp-body] [data-sr="title"]').count(), 0, 'the form is not inline on the page');
    await p.click('dialog.dlg[open] [data-sr-cancel]');
    await p.waitForFunction(() => !document.querySelector('dialog.dlg[open]'));
    // a used source: the ⋯ menu shows the reason under the list
    await p.locator('.calm-row', { hasText: 'Gia phả Dương tộc' }).locator('[data-sp-more]').last().click();
    await p.waitForSelector('.rds-menu');
    assert.match(await p.locator('.rds-menu').innerText(), /Đang dùng ở 12 sự kiện/);
    await p.keyboard.press('Escape');
    // a source with a link: Mở liên kết is in its ⋯ menu
    await p.locator('.calm-row', { hasText: 'Bia mộ' }).locator('[data-sp-more]').last().click();
    await p.waitForSelector('.rds-menu');
    assert.ok((await menuTexts(p)).includes('Mở liên kết'), 'the link entry');
    await p.keyboard.press('Escape');
    assert.equal(await noSideScroll(p), true);
    assert.deepEqual(s.log.errors, []);
  } finally { await s.ctx.close(); }
});

test('Nguồn tài liệu: a viewer sees rows and no add control; an empty list shows a styled empty state', { skip }, async () => {
  const v = await pageFor('#nguon-tai-lieu', { role: 'member' });
  try {
    await v.page.waitForSelector('.srcl-row', { timeout: 15000 });
    assert.equal(await v.page.locator('[data-sp-new]').count(), 0, 'no add control for a viewer');
    assert.equal(await v.page.locator('.srcl-row .calm-act').count(), 1, 'only the link row has a menu');
  } finally { await v.ctx.close(); }
  const e = await pageFor('#nguon-tai-lieu', { src: { items: [] } });
  try {
    await e.page.waitForSelector('[data-sp-body] .rds-empty', { timeout: 15000 });
    const box = await e.page.locator('[data-sp-body] .rds-empty').boundingBox();
    assert.ok(box && box.height >= 40, 'the empty state has room around its text');
    assert.match(await e.page.locator('[data-sp-body] .mg-h').innerText(), /Nguồn · 0/);
  } finally { await e.ctx.close(); }
});

test('Thùng rác: intro line, three counted sections, one dense row per item, ⋯ for the rest, danger zone last', { skip }, async () => {
  const s = await pageFor('#thung-rac');
  const p = s.page;
  try {
    await p.waitForSelector('.tr-row', { timeout: 15000 });
    assert.equal((await p.locator('#main [data-tr-sec] > .mg-h').allInnerTexts()).join('|'), 'Chờ duyệt xóa · 2|Đã xóa · 2|Lưu trữ · 2');
    assert.equal(await p.locator('#main .tr-row').count(), 6, 'one row per item');
    assert.equal(await p.locator('.tr-row .tr-acts [data-tr-act=approve][data-danger]').count(), 1, 'the pending row: a danger Duyệt xóa');
    assert.equal(await p.locator('.tr-row .tr-acts [data-tr-act=reject]').count(), 1, 'and a ghost Từ chối');
    assert.equal(await p.locator('.tr-row .tr-acts [data-tr-act=restore].gh').count(), 4, 'ghost Khôi phục on trash and archive rows');
    // a plain row is one name line, one muted line and the buttons; a pending row adds its impact line and two buttons
    const rows = await p.locator('#main .tr-row').evaluateAll((els) => els.map((e) => ({ h: e.getBoundingClientRect().height, pending: !!e.querySelector('[data-tr-act=approve]') })));
    for (const r of rows) assert.ok(r.h <= (r.pending ? 150 : 100), `a row, not a card (${Math.round(r.h)} px)`);
    assert.equal(await noSideScroll(p), true, 'no sideways scroll at 390');
    // ⋯ on a trash row: Dọn (red) and Xóa vĩnh viễn ngay (red, owner)
    await p.locator('.tr-row', { hasText: 'Giỗ cụ Tổ' }).locator('[data-tr-more]').click();
    await p.waitForSelector('.rds-menu [role=menuitem]');
    const items = await menuTexts(p);
    assert.ok(items.includes('Dọn') && items.includes('Xóa vĩnh viễn ngay'), `menu: ${items.join(' | ')}`);
    assert.equal(await p.locator('.rds-menu [data-danger]').count(), 2, 'both destructive items are red');
    await p.keyboard.press('Escape');
    // the danger zone is the last block of the page
    assert.equal(await p.evaluate(() => document.querySelector('#main').lastElementChild.classList.contains('dzone')), true, 'danger zone last');
    assert.deepEqual(s.log.errors, []);
  } finally { await s.ctx.close(); }
});

test('Thùng rác: an empty trash shows a styled empty state under "Đã xóa · 0"', { skip }, async () => {
  const s = await pageFor('#thung-rac', { trash: { ...TRASH, items: TRASH.items.filter((t) => t.state === 'pending') } });
  const p = s.page;
  try {
    await p.waitForSelector('[data-tr-sec="trash"]', { timeout: 15000 });
    assert.match(await p.locator('[data-tr-sec="trash"] > .mg-h').innerText(), /Đã xóa · 0/);
    const box = await p.locator('[data-tr-sec="trash"] .tr-empty .rds-empty').boundingBox();
    assert.ok(box && box.height >= 40, 'the empty state has room around its text');
    assert.match(await p.locator('.tr-empty').innerText(), /Thùng rác trống/);
  } finally { await s.ctx.close(); }
});
