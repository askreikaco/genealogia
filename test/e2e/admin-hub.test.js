'use strict';
// Thành viên & quản trị: one hub row on Thêm (Dòng họ group), the hub's tabs per role, and every old address landing on its tab.
// Mocked API (no database). Tabs: Thành viên (admin) · Biểu quyết (member) · Hiệu đính (member) · Nhận quản lý (signed in).
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

const HUB = 'Thành viên & quản trị';
const MEMBERS_MOCK = (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], counts: { pending: 0 }, me: 'owner', family: 'duong' }) });
// The titles of the rows on the page (the first text node of each row's title)
const rowTitles = (page, scope = '#main') => page.$$eval(`${scope} a.calm .calm-n`, (els) => els.map((e) => e.childNodes[0].textContent.trim()));
const groupTitles = (page) => page.$$eval('#main .mg-h', (els) => els.map((e) => e.textContent.trim()));
const tabTitles = (page) => page.$$eval('nav.ptabs a.ptab', (els) => els.map((e) => e.textContent.trim()));
const activeTab = (page) => page.$eval('nav.ptabs a.ptab.on', (e) => e.textContent.trim());
const hashOf = (page) => page.evaluate(() => location.hash);
const waitHub = (page) => page.waitForSelector('nav.ptabs a.ptab', { timeout: 8000 });

test('Thêm: one "Thành viên & quản trị" row in Dòng họ; none of the four old rows; Dữ liệu group in order', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'owner', path: '#more' });
    await s.page.waitForSelector('#main .mg-g');
    assert.deepStrictEqual(await groupTitles(s.page), ['Xem', 'Dòng họ', 'Dữ liệu', 'Ứng dụng'], 'groups');
    const rows = await rowTitles(s.page);
    assert.deepStrictEqual(rows.filter((t) => t === HUB), [HUB], 'exactly one hub row');
    for (const old of ['Thành viên & quyền', 'Nhận quản lý cây', 'Biểu quyết', 'Người hiệu đính']) {
      assert.ok(!rows.includes(old), `old row gone: ${old}`);
    }
    const sec = (title) => s.page.locator('#main section.mg', { has: s.page.locator('.mg-h', { hasText: title }) }).locator('.calm-n');
    const dongTitles = (await sec('Dòng họ').allTextContents()).map((t) => t.trim());
    assert.ok(dongTitles[0].startsWith('Tìm / lập dòng họ') && dongTitles[1].startsWith(HUB), `Dòng họ order: ${dongTitles.join(' | ')}`);
    const dataTitles = (await sec('Dữ liệu').allTextContents()).map((t) => t.trim());
    assert.ok(dataTitles[0].startsWith('Góp ý') && dataTitles[1].startsWith('Nguồn tài liệu') && dataTitles[2].startsWith('Nhập danh bạ') && dataTitles[3].startsWith('Thùng rác'), `Dữ liệu order: ${dataTitles.join(' | ')}`);
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('the hub row has the new subtitle and the user icon', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'owner', path: '#more' });
    const row = s.page.locator('#main a.calm', { hasText: HUB });
    assert.strictEqual(await row.locator('.calm-s').textContent(), 'Thành viên, biểu quyết, hiệu đính, nhận quản lý');
    assert.ok(await row.locator('svg').count() > 0, 'has an icon');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Nguồn tài liệu has its own icon (book), not the note icon', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#more' });
    const row = s.page.locator('#main a.calm', { hasText: 'Nguồn tài liệu' });
    const d = await row.locator('svg path').first().getAttribute('d');
    const note = await s.page.evaluate(() => { const r = document.querySelector('#main a.calm[href*="gop-y"]'); return r ? r.querySelector('svg path').getAttribute('d') : null; });
    assert.ok(d && d !== note, 'Nguồn tài liệu icon differs from Góp ý');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('hub tabs per role: the owner sees four, a member three (no Thành viên), each tab opens', { skip }, async () => {
  const browser = await launch();
  try {
    const o = await open(browser, { role: 'owner', path: '#members' });
    await o.page.route('**/api/members**', MEMBERS_MOCK);
    await o.page.reload(); await waitHub(o.page);
    assert.deepStrictEqual(await tabTitles(o.page), ['Thành viên', 'Biểu quyết', 'Hiệu đính', 'Nhận quản lý'], 'owner tabs');
    assert.match(await hashOf(o.page), /members\?tab=thanh-vien$/, 'default tab is the first visible (Thành viên)');
    assert.strictEqual(await activeTab(o.page), 'Thành viên');
    for (const [label, tab] of [['Biểu quyết', 'bieu-quyet'], ['Hiệu đính', 'hieu-dinh'], ['Nhận quản lý', 'nhan-quan-ly']]) {
      await o.page.click(`nav.ptabs a.ptab:has-text("${label}")`);
      await o.page.waitForFunction((l) => document.querySelector('nav.ptabs a.ptab.on')?.textContent.trim() === l, label, { timeout: 8000 });
      assert.match(await hashOf(o.page), new RegExp(`tab=${tab}$`), `${label} address`);
      assert.strictEqual(await activeTab(o.page), label, `${label} opens`);
      assert.strictEqual(await o.page.locator('#main h1').count(), 0, `${label}: no page h1 (the top bar has the title)`);
    }
    assert.strictEqual((await o.page.textContent('#cbtitle')).trim(), HUB, 'top bar title');
    await o.ctx.close();

    const m = await open(browser, { role: 'member', path: '#members' });
    await m.page.route('**/api/members**', MEMBERS_MOCK);
    await m.page.reload(); await waitHub(m.page);
    assert.deepStrictEqual(await tabTitles(m.page), ['Biểu quyết', 'Hiệu đính', 'Nhận quản lý'], 'member tabs');
    assert.match(await hashOf(m.page), /members\?tab=bieu-quyet$/, 'member default tab');
    assert.strictEqual(await m.page.locator('nav.ptabs a.ptab', { hasText: 'Thành viên' }).count(), 0, 'no Thành viên tab for a member');
    await m.page.goto(m.page.url().split('#')[0] + '#/duong/members?tab=thanh-vien');
    await m.page.waitForFunction(() => location.hash.endsWith('tab=bieu-quyet'), null, { timeout: 8000 });
    await m.ctx.close();
  } finally { await browser.close(); }
});

test('old addresses land on their hub tab (members, bieu-quyet, nguoi-hieu-dinh, nhan-quan-ly)', { skip }, async () => {
  const browser = await launch();
  try {
    const cases = [
      ['#members', /members\?tab=thanh-vien$/, 'Thành viên'],
      ['#/duong/members', /members\?tab=thanh-vien$/, 'Thành viên'],
      ['#/duong/bieu-quyet', /members\?tab=bieu-quyet$/, 'Biểu quyết'],
      ['#/duong/nguoi-hieu-dinh', /members\?tab=hieu-dinh$/, 'Hiệu đính'],
      ['#nhan-quan-ly', /members\?tab=nhan-quan-ly$/, 'Nhận quản lý'],
    ];
    for (const [hash, want, tab] of cases) {
      const s = await open(browser, { role: 'owner', path: hash });
      await s.page.route('**/api/members**', MEMBERS_MOCK);
      await s.page.reload();
      await s.page.waitForFunction((l) => document.querySelector('nav.ptabs a.ptab.on')?.textContent.trim() === l, tab, { timeout: 8000 });
      assert.match(await hashOf(s.page), want, `${hash} forwards`);
      assert.strictEqual(await activeTab(s.page), tab, `${hash} opens the ${tab} tab`);
      await s.ctx.close();
    }
  } finally { await browser.close(); }
});

test('signed out: no hub row on Thêm', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#more' });
    await s.page.waitForSelector('#main .mg-g', { timeout: 8000 }).catch(() => {});
    assert.strictEqual(await s.page.locator('#main a.calm', { hasText: HUB }).count(), 0);
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Thành viên: a join request is one dense row (Từ chối, Duyệt); Duyệt opens the role sheet; links are one row; no thresholds here', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'owner', path: '#members' });
    const approved = [];
    await s.page.route('**/api/members**', (route) => {
      const req = route.request();
      if (/\/approve/.test(req.url())) { approved.push(req.postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [
        { id: 4, email: 'join@example.test', name: 'Lê Văn Xin', role: 'guest', status: 'pending', created_at: new Date().toISOString() }], counts: { pending: 1 }, me: 'owner', family: 'duong' }) });
    });
    await s.page.reload(); await waitHub(s.page);
    await s.page.waitForSelector('.mreq', { timeout: 15000 });
    assert.deepStrictEqual(await groupTitles(s.page), ['Chờ duyệt · 1', 'Thành viên · 0'], 'section headings with counts');
    const req = s.page.locator('.mreq');
    assert.equal(await req.count(), 1, 'one row per request');
    assert.deepStrictEqual((await req.locator('[data-mact]').allTextContents()).map((t) => t.trim()), ['Từ chối', 'Duyệt']);
    assert.match(await req.locator('[data-mact="reject"]').getAttribute('class'), /\bgh\b/, 'Từ chối is a ghost button');
    assert.doesNotMatch(await req.locator('[data-mact="approve"]').getAttribute('class'), /\bgh\b|\bter\b/, 'Duyệt stays primary');
    assert.match(await req.locator('.calm-s').textContent(), /join@example\.test · gửi .+ · Chưa có trong gia phả/, 'one subtitle line');
    await req.locator('[data-mact="approve"]').click();
    await s.page.waitForSelector('dialog[open] select[name="mrl-4"]', { timeout: 8000 });
    assert.match(await s.page.textContent('dialog[open]'), /Vai trò khi duyệt/, 'Duyệt opens the role sheet');
    assert.equal(approved.length, 0, 'nothing is sent before the sheet is confirmed');
    await s.page.locator('dialog[open] button.btn:not(.gh)').click();
    await s.page.waitForTimeout(400);
    assert.deepStrictEqual(approved.map((b) => b.role), ['member'], 'the sheet sends the chosen role');
    const links = await s.page.textContent('#minvrow');
    assert.match(links, /Liên kết mời/); assert.match(links, /Mỗi người một liên kết riêng/);
    assert.equal(await s.page.locator('#invbox, #mthr, #g2thr').count(), 0, 'no list box and no thresholds on the members tab');
    await s.ctx.close();
  } finally { await browser.close(); }
});
