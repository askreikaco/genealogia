// E2E (mocked API, no database): Tùy chỉnh sách and the book's quick filter. The page is the real booksettings.js inside a
// harness page (the app shell is not needed); the quick filter is the real book page. The preset endpoints are mocked with the
// real validator (server/book-extras.js), so an import file is checked exactly as the server checks it.
//   NODE_PATH=<dir with playwright> node --test test/e2e/book-customize.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { mockApi, staticServer, FONTS, seedPlan } = require('./_book-mock');
const BX = require('../../server/book-extras');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;
const IDS = ['cover', 'lead', 'map', 'toc', 'fan', 'chart', 'flow', 'gen13', 'branches', 'gio', 'index', 'verify', 'refs', 'huong-dan', 'editors'];

// The harness page: the settings page alone, on the same origin as the static server (so localStorage is shared with /book).
const HARNESS = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/listui.css"><link rel="stylesheet" href="/app.css"></head>
<body style="background:#fff"><main id="m"></main><script type="module">
import { settingsPage } from '/js/booksettings.js';
settingsPage(document.getElementById('m'), { fam: 'duong' });
</script></body></html>`;

// Preset state of the fake server: the family default, the viewer's preset, whether the viewer is signed in, PUT count.
function presetApi(page, st) {
  const effective = () => BX.effectiveConfig(st.family, st.preset);
  return page.route(/\/api\/(families\/duong\/book\/preset|families\/duong\/book-config|book\/config\/check)(\?.*)?$/, async (route) => {
    const req = route.request(); const u = new URL(req.url());
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname.endsWith('/book/config/check')) {
      const r = BX.parseBookConfig(JSON.parse(req.postData() || 'null'), IDS, {});
      return r.error ? json(400, { error: r.error }) : json(200, { config: r.value, warnings: r.warnings });
    }
    if (u.pathname.endsWith('/book-config') && req.method() === 'PATCH') {
      const r = BX.parseBookConfig(JSON.parse(req.postData()), IDS, {}); if (r.error) return json(400, { error: r.error });
      st.family = BX.mergeBookConfig(st.family, r.value); st.patches = (st.patches || 0) + 1; return json(200, { ok: true, config: st.family });
    }
    if (req.method() === 'PUT') {
      const r = BX.parseBookConfig(JSON.parse(req.postData() || 'null'), IDS, {});
      if (r.error) return json(400, { error: r.error });
      if (!st.signed) return json(401, { error: 'Đăng nhập để lưu tùy chỉnh trên máy chủ.' });
      st.puts = (st.puts || 0) + 1; st.preset = r.value; return json(200, { ok: true, preset: r.value, warnings: r.warnings });
    }
    const pc = u.searchParams.get('pc');
    const guest = pc ? BX.presetFromParam(pc, IDS, {}) : null;
    const preset = st.signed ? st.preset : (guest || null);
    return json(200, { family: 'duong', slug: 'duong', signed: !!st.signed, canDefault: !!st.canDefault, preset, family_default: st.family, effective: BX.effectiveConfig(st.family, preset) });
  });
}

let base; let srv; let browser;
test.before(async () => {
  if (skip) return;
  srv = staticServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
test.after(async () => { await browser?.close(); srv?.close(); });

// A fresh browser context with the harness and the API fakes. st: the fake server state.
async function openSettings(st = {}, width = 1600, height = 1000) {
  const state = { family: {}, preset: null, signed: false, canDefault: false, ...st };
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.route(FONTS, (r) => r.abort());
  await page.route('**/tuy-test.html', (r) => r.fulfill({ contentType: 'text/html', body: HARNESS }));
  await presetApi(page, state);
  await page.goto(base + '/tuy-test.html');
  await page.waitForSelector('.bset-row');
  return { ctx, page, st: state };
}
const toggle = (page, id) => page.click(`[data-on="${id}"]`, { force: true });
const isOn = (page, id) => page.$eval(`[data-on="${id}"]`, (el) => el.checked);
const savedText = (page) => page.waitForFunction(() => document.getElementById('bst')?.textContent === 'Đã lưu', null, { timeout: 5000 });

test('the page groups the registry: Mở đầu, Nội dung, Tra cứu, Cuối sách, each row with a switch and a drag handle', { skip, timeout: 60000 }, async () => {
  const { ctx, page } = await openSettings();
  const heads = await page.$$eval('.bset-gh:not(#bg-display)', (hs) => hs.map((h) => h.textContent));
  assert.deepStrictEqual(heads, ['Mở đầu', 'Nội dung', 'Tra cứu', 'Cuối sách']);
  assert.strictEqual(await page.$$eval('[data-on]', (x) => x.length), IDS.length, 'one switch per section');
  assert.strictEqual(await page.$$eval('.bset-handle', (x) => x.length), IDS.length, 'one drag handle per row');
  assert.strictEqual(await page.$$eval('[data-up],[data-down]', (x) => x.length), 0, 'no arrow buttons');
  await ctx.close();
});

test('autosave: rapid toggles send one PUT after the last change (signed-in account)', { skip, timeout: 60000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true });
  await toggle(page, 'chart'); await toggle(page, 'gio'); await toggle(page, 'index');
  await savedText(page);
  assert.strictEqual(st.puts, 1, 'one PUT for the burst');
  assert.strictEqual(st.preset.sections.chart.on, false);
  assert.strictEqual(st.preset.sections.index.on, false);
  await ctx.close();
});

test('reload keeps the preset (signed-in: the server; guest: this device)', { skip, timeout: 60000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true });
  await toggle(page, 'verify'); await savedText(page);
  await page.reload(); await page.waitForSelector('.bset-row');
  assert.strictEqual(await isOn(page, 'verify'), false, 'kept after reload');
  await ctx.close();
  const g = await openSettings({ signed: false });
  await toggle(g.page, 'refs'); await savedText(g.page);
  await g.page.reload(); await g.page.waitForSelector('.bset-row');
  assert.strictEqual(await isOn(g.page, 'refs'), false, 'a guest preset persists on the device');
  assert.ok(await g.page.evaluate(() => localStorage.getItem('gp-book-preset:duong')), 'stored under the family');
  await g.ctx.close();
});

test('precedence: the preset beats the family default; reset returns to the family default', { skip, timeout: 60000 }, async () => {
  const { ctx, page } = await openSettings({ signed: true, family: { title: 'Họ mặc định', sections: { toc: { on: false } } }, preset: { title: 'Của tôi' } });
  assert.strictEqual(await page.inputValue('#bt'), 'Của tôi', 'the preset title');
  assert.strictEqual(await isOn(page, 'toc'), false, 'the family default fills the rest');
  await page.click('#bres'); await page.waitForTimeout(700);
  assert.strictEqual(await page.inputValue('#bt'), 'Họ mặc định', 'reset shows the family default');
  await ctx.close();
});

test('a guest preset is read by the book page quick filter and the settings page (sync)', { skip, timeout: 90000 }, async () => {
  const { ctx, page } = await openSettings({ signed: false });
  await page.evaluate(() => localStorage.removeItem('gp-book-preset:duong'));
  // the book page, standalone, on the same origin
  const book = await ctx.newPage();
  await book.route(FONTS, (r) => r.abort());
  await mockApi(book, [], {});
  await book.goto(base + '/book?inapp=1&family=duong');
  await book.waitForSelector('[data-qf="dead"]');
  await book.click('[data-qf="dead"]');
  // the save (about 500 ms) writes this device, then the book reloads with the new preset and says so
  await book.waitForFunction(() => localStorage.getItem('gp-book-preset:duong'), null, { timeout: 5000 });
  await book.waitForFunction(() => document.getElementById('qfst')?.textContent === 'Đã lưu', null, { timeout: 8000 });
  const stored = await book.evaluate(() => JSON.parse(localStorage.getItem('gp-book-preset:duong') || 'null'));
  assert.strictEqual(stored.filters.status, 'dead', 'the quick filter wrote the preset');
  assert.strictEqual(await book.getAttribute('[data-qf="dead"]', 'aria-pressed'), 'true', 'the tag shows the preset after reload');
  // the settings page reads the same preset (through the same device storage)
  await page.reload(); await page.waitForSelector('.bset-row');
  assert.strictEqual(await isOn(page, 'chart'), true);
  await ctx.close();
});

test('export then import is a round trip; an unknown section id and an unknown key survive', { skip, timeout: 90000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true });
  await toggle(page, 'editors'); await savedText(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('bexp').click())]);
  assert.match(dl.suggestedFilename(), /^sach-duong-tuy-chinh\.json$/);
  const file = await dl.path(); const exported = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(exported.schema, 'giapha.book-config'); assert.strictEqual(exported.version, 1);
  // import a file with an unknown section and an unknown key: the page shows the same content after the import
  const input = { ...exported, sections: { ...exported.sections, 'mo-moi': { on: true } }, 'khoa-la': { giu: 1 } };
  await page.evaluate(() => document.getElementById('bimp').click());
  await page.setInputFiles('#bfile', { name: 'sach.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(input)) });
  await page.waitForSelector('#bundo-go');
  await savedText(page);
  assert.ok(st.preset['khoa-la'], 'unknown key kept on the server');
  assert.ok(st.preset.sections['mo-moi'], 'unknown section id kept');
  const dl2 = await (async () => { const [d] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('bexp').click())]); return JSON.parse(fs.readFileSync(await d.path(), 'utf8')); })();
  assert.deepStrictEqual(dl2.sections['mo-moi'], { on: true }, 'the round trip keeps it');
  assert.strictEqual(dl2['khoa-la'].giu, 1);
  await ctx.close();
});

test('a bad file changes nothing; a newer version imports with a warning; undo restores', { skip, timeout: 90000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true, preset: { sections: { refs: { on: false } } } });
  const before = JSON.stringify(st.preset);
  await page.evaluate(() => document.getElementById('bimp').click());
  await page.setInputFiles('#bfile', { name: 'hong.json', mimeType: 'application/json', buffer: Buffer.from('{"title": 5}') });
  await page.waitForFunction(() => document.getElementById('bst')?.dataset.st === 'error', null, { timeout: 5000 });
  assert.strictEqual(JSON.stringify(st.preset), before, 'the preset is untouched');
  assert.strictEqual(await isOn(page, 'refs'), false);
  // a newer version, best-effort
  await page.evaluate(() => document.getElementById('bimp').click());
  await page.setInputFiles('#bfile', { name: 'moi.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ schema: 'giapha.book-config', version: 4, title: 'Từ bản mới', sections: { refs: { on: true } } })) });
  await page.waitForSelector('#bundo-go');
  assert.ok(await page.$('.bset-warn'), 'the warning is shown');
  assert.strictEqual(await page.inputValue('#bt'), 'Từ bản mới');
  await page.click('#bundo-go'); await page.waitForTimeout(700);
  assert.strictEqual(await isOn(page, 'refs'), false, 'undo restores the preset before the import');
  await ctx.close();
});

test('the page has no horizontal overflow at 390 px; one primary button per action group', { skip, timeout: 60000 }, async () => {
  const { ctx, page } = await openSettings({ signed: true, canDefault: true }, 390, 844);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(sw <= 390, 'scrollWidth ' + sw);
  assert.strictEqual(await page.$$eval('.bset-foot .btn:not(.gh)', (b) => b.length), 1, 'one primary in the foot');
  assert.strictEqual(await page.$$eval('.bset-hd .btn:not(.gh):not(.ter)', (b) => b.length), 0, 'no primary in the header (the ⋯ is tertiary)');
  await ctx.close();
});

test('the book page quick filter: at most five tags, and the Tùy chỉnh link', { skip, timeout: 60000 }, async () => {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.route(FONTS, (r) => r.abort());
  await mockApi(page, [], {});
  await page.goto(base + '/book?inapp=1&family=duong');
  await page.waitForSelector('.qf');
  assert.ok((await page.$$('[data-qf]')).length <= 5);
  assert.ok(await page.$('a#bset[href$="/sach/tuy-chinh"]'), 'the gear opens the page (the one entry point)');
  assert.strictEqual(await page.$('a.qf-set'), null, 'no separate Tùy chỉnh text link');
  assert.ok(await page.$('.tag.chip.sm[data-qf]'), 'the shared chip, sm size');
  const h = await page.$eval('.tag.chip.sm[data-qf]', (e) => e.getBoundingClientRect().height);
  assert.ok(h <= 32, 'tag height ' + h);
  const rowH = await page.$eval('.qf', (e) => e.getBoundingClientRect().height);
  assert.ok(rowH <= 48, 'one row: ' + rowH);
  const fam = await page.evaluate(() => { const p = document.createElement('p'); p.style.fontFamily = 'var(--sans)'; document.body.append(p); const f = getComputedStyle(p).fontFamily; p.remove(); return [f, getComputedStyle(document.querySelector('.tag.chip.sm[data-qf]')).fontFamily]; });
  assert.strictEqual(fam[1], fam[0], 'the tags use the app font stack');
  const left = await page.evaluate(() => [document.getElementById('bq').getBoundingClientRect().left, document.querySelector('.qf').getBoundingClientRect().left]);
  assert.ok(Math.abs(left[0] - left[1]) < 1, 'the quick filter starts where the search field starts: ' + left);
  const inFont = await page.evaluate(() => { const p = document.createElement('p'); p.style.fontFamily = 'var(--sans)'; document.body.append(p); const f = getComputedStyle(p).fontFamily; p.remove(); return [f, getComputedStyle(document.getElementById('bq')).fontFamily]; });
  assert.strictEqual(inFont[1], inFont[0], 'the search field uses the app sans font');
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(sw <= 390, 'no overflow on the book page: ' + sw);
  await ctx.close();
});

// ---- the drag handle (owner change): pointer, menu, keyboard, group-only, touch ----
const order = (st, id) => st.preset.sections[id].order;
test('pointer drag moves a row within its group and autosaves once', { skip, timeout: 60000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true });
  const h = await page.$('.bset-row[data-id="toc"] .bset-handle'); const b = await h.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y - 20, { steps: 4 });
  assert.ok(await page.$('.bset-drop'), 'a drop line shows where the row lands');
  const top = await (await page.$('.bset-row[data-group="Mở đầu"]')).boundingBox(); // the first row of the group: drop above its middle
  await page.mouse.move(b.x + b.width / 2, top.y + 2, { steps: 4 }); await page.mouse.up();
  await savedText(page);
  assert.ok(order(st, 'toc') < order(st, 'cover') && order(st, 'toc') < order(st, 'lead'), 'toc moved to the top of its group');
  assert.strictEqual(st.puts, 1, 'one PUT');
  await ctx.close();
});
test('the handle menu moves a row (single-pointer alternative)', { skip, timeout: 60000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true });
  await page.click('.bset-row[data-id="toc"] .bset-handle');
  await page.click('text=Lên đầu nhóm');
  await savedText(page);
  assert.ok(order(st, 'toc') < order(st, 'lead'));
  await ctx.close();
});
test('keyboard: Space picks up, arrows move, Space drops; the live region announces the new place', { skip, timeout: 60000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true });
  await page.focus('.bset-row[data-id="lead"] .bset-handle');
  await page.keyboard.press('Space'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Space');
  await savedText(page);
  assert.ok(order(st, 'lead') < order(st, 'cover'), 'lead moved above cover');
  assert.strictEqual(await page.textContent('#bannounce'), 'Đã chuyển Lời tựa lên vị trí 1');
  await ctx.close();
});
test('keyboard Esc cancels a pick-up: nothing moves, nothing saves', { skip, timeout: 60000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true });
  await page.focus('.bset-row[data-id="lead"] .bset-handle');
  await page.keyboard.press('Space'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  assert.strictEqual(st.puts || 0, 0, 'no save');
  await ctx.close();
});
test('a reorder stays inside its group: the other groups keep their order', { skip, timeout: 60000 }, async () => {
  const { ctx, page, st } = await openSettings({ signed: true });
  await page.click('.bset-row[data-id="toc"] .bset-handle');
  await page.click('text=Lên đầu nhóm');
  await savedText(page);
  assert.strictEqual(st.preset.sections.chart?.order ?? 40, 40, 'Nội dung untouched');
  assert.strictEqual(st.preset.sections.refs?.order ?? 110, 110, 'Tra cứu untouched');
  await ctx.close();
});
test('390 px touch emulation: a tap opens the handle menu and the row moves; no horizontal overflow', { skip, timeout: 60000 }, async () => {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.route(FONTS, (r) => r.abort());
  await page.route('**/tuy-test.html', (r) => r.fulfill({ contentType: 'text/html', body: HARNESS }));
  const st = { family: {}, preset: null, signed: true, canDefault: false };
  await presetApi(page, st);
  await page.goto(base + '/tuy-test.html'); await page.waitForSelector('.bset-row');
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'no overflow');
  await page.tap('.bset-row[data-id="toc"] .bset-handle');
  await page.tap('text=Lên đầu nhóm');
  await savedText(page);
  assert.ok(order(st, 'toc') < order(st, 'lead'));
  await ctx.close();
});
