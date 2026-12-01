'use strict';
// Navigation and account chrome in the person form and the app: sign-out confirmation, the Thêm groups, the back bar and its scroll restore. Mocked API (no database).
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { PERSONS, P, setBase, open, wait } = require('./_form-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });


test('sign-out: Huỷ keeps the session, Đăng xuất logs out (confirm on Thêm)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#more' });
    await s.page.click('main #logout');
    await s.page.waitForSelector('dialog#cfm');
    assert.equal(await s.page.textContent('dialog#cfm h2'), 'Đăng xuất khỏi tài khoản này?');
    assert.match(await s.page.textContent('dialog#cfm'), /Bạn sẽ cần đăng nhập lại/);
    await s.page.click('.rds-btn--ghost');
    assert.equal(s.log.logout, 0, 'cancel keeps the session');
    await s.page.click('main #logout');
    await s.page.click('[data-rds-confirm]');
    for (let i = 0; i < 40 && s.log.logout < 1; i++) await wait(s.page, 100);
    assert.equal(s.log.logout, 1, 'confirm logs out');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Thêm: groups, account card at the bottom, Đăng xuất is its own row with the logout icon', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#more' });
    const heads = await s.page.$$eval('.mg-h', (els) => els.map((e) => e.textContent.trim()));
    assert.deepEqual(heads, ['Xem', 'Dòng họ', 'Dữ liệu', 'Ứng dụng'], 'editor: Xem, Dòng họ, Dữ liệu, Ứng dụng');
    assert.equal(await s.page.locator('main .calm', { hasText: 'Thành viên & quản trị' }).count(), 1, 'editor sees the hub (its Nhận quản lý tab only)');
    assert.ok(await s.page.locator('main #logout svg path').count() > 0);
    const adm = await open(browser, { role: 'admin', path: '#more' });
    assert.deepEqual(await adm.page.$$eval('.mg-h', (els) => els.map((e) => e.textContent.trim())), ['Xem', 'Dòng họ', 'Dữ liệu', 'Ứng dụng'], 'admin: same groups');
    assert.equal(await adm.page.locator('main .calm', { hasText: 'Thành viên & quản trị' }).count(), 1, 'admin sees the hub in Dòng họ');
    await adm.ctx.close();
    await s.ctx.close();
    const g = await open(browser, { role: 'guest', path: '#more' });
    assert.equal(await g.page.locator('main #logout').count(), 0, 'guest has no sign-out');
    assert.equal(await g.page.locator('main #login').count(), 1, 'guest sees Đăng nhập');
    await g.ctx.close();
  } finally { await browser.close(); }
});

test('back: deep link goes to the parent; inner pages show the chevron, root pages the switcher', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#/duong/sua/K2' });
    assert.equal(await s.page.isVisible('#cbback'), true, 'chevron on the form page');
    assert.equal(await s.page.isVisible('#swbtn'), true, 'switcher stays on phone sub-pages');
    await s.page.click('#cbback');
    await s.page.waitForFunction(() => location.hash === '#/t/0123abcd1234/person/K2');
    await s.page.evaluate(() => { location.hash = '#tree'; });
    await s.page.waitForFunction(() => location.hash === '#/t/0123abcd1234/tree');
    assert.equal(await s.page.isVisible('#cbback'), false, 'root page: no chevron');
    assert.equal(await s.page.isVisible('#swbtn'), true, 'root page: switcher');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('top bar: switcher is always the first child of #cbl; back follows it on sub-pages only', { skip }, async () => {
  const browser = await launch();
  try {
    const order = (page) => page.$$eval('#cbl > *', (els) => els.map((e) => e.id));
    for (const viewport of [{ width: 360, height: 740 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      const s = await open(browser, { role: 'editor', path: '#/duong/sua/K2', viewport });
      assert.deepEqual(await order(s.page), ['swbtn', 'cbback'], `sub-page at ${viewport.width}: switcher first, back second`);
      const fit = await s.page.evaluate(() => ({ title: document.querySelector('.cbar-title')?.scrollWidth ?? 0, doc: document.documentElement.scrollWidth }));
      assert.ok(fit.title <= viewport.width, `title scrollWidth ${fit.title} within ${viewport.width}`);
      assert.ok(fit.doc <= viewport.width, `no horizontal page scroll at ${viewport.width} (scrollWidth ${fit.doc})`);
      await s.page.evaluate(() => { location.hash = '#tree'; });
      await s.page.waitForFunction(() => location.hash === '#/t/0123abcd1234/tree');
      assert.deepEqual(await order(s.page), ['swbtn'], `root at ${viewport.width}: switcher only`);
      await s.ctx.close();
    }
  } finally { await browser.close(); }
});

test('back: list, open a person, Back returns to the list with its scroll kept', { skip }, async () => {
  const browser = await launch();
  try {
    const many = PERSONS.concat(Array.from({ length: 80 }, (_, i) => P('X' + i, { name: 'Người ' + i, gen: 7, parent: 'PA', order: 10 + i, born: '1990' })));
    const s = await open(browser, { role: 'editor', path: '#list', persons: many });
    await s.page.waitForTimeout(300);
    await s.page.evaluate(() => window.scrollTo(0, 400));
    await s.page.waitForTimeout(100);
    await s.page.evaluate(() => { location.hash = '#person/X3'; });
    await s.page.waitForFunction(() => location.hash === '#/t/0123abcd1234/person/X3');
    await s.page.waitForTimeout(300);
    await s.page.click('#cbback');
    await s.page.waitForFunction(() => location.hash === '#/t/0123abcd1234/list');
    await s.page.waitForTimeout(300);
    assert.ok(await s.page.evaluate(() => window.scrollY) > 200, 'list scroll kept');
    await s.ctx.close();
  } finally { await browser.close(); }
});
