// E2E (mocked API): the book's section registry. Structure (the TOC, the order, the numbering, the contacts) is checked on
// the plan the server would send; the DOM checks scroll to the one page they read (book pages fill lazily and empty when
// far away). QR, 390 px overflow and print are checked on the real page. Demo seed; no database.
//   NODE_PATH=<dir with playwright> node --test test/e2e/book-sections.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { FONTS, seedPlan, staticServer, mockApi, GUIDE } = require('./_book-mock');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;

// Server-shaped extras (what the outline sends): sources, editors (contact only when opted in), admins, the QR.
// The real encoder's SVG for the permanent link (the same function the server uses).
const PERMA = 'https://tree.example.test/#/t/3f2a9c1e0b7d';
const SVG = require('../../server/book-extras').qrSvg(PERMA);
const BOOK = {
  url: PERMA, qr: SVG, guide: GUIDE,
  refs: [{ n: 1, title: 'Gia phả 1923', author: 'Ông A', year: 1923, url: '', uses: 2 }, { n: 2, title: 'Sổ đất', author: '', year: null, url: 'https://x.example/so', uses: 1 }],
  editors: { groups: { lead: [{ name: 'Chủ Hữu', contact: { email: 'chu.huu@example.test' } }, { name: 'Chủ Không' }], editor: [], member: [] }, hidden: { lead: 0, editor: 0, member: 1 } },
  externals: ['Trần Thị Bình'],
  admins: [{ name: 'Chủ Hữu', role: 'Chủ họ', contact: { email: 'chu.huu@example.test' } }],
};
const withCfg = (cfg) => ({ ...BOOK, cfg });

// The plan's TOC labels and the page of a kind/cls, from the same function the server runs.
async function planOf(book) { return seedPlan('', {}, [], book); }
const tocOf = (plan) => plan.toc.map(([l]) => l);
const pageOf = (plan, pred) => plan.pages.findIndex(pred) + 1;

test('the registry: the three new sections are in the TOC by default', { skip: false }, async () => {
  const toc = tocOf(await planOf(BOOK));
  for (const t of ['Tài liệu tham khảo', 'Hướng dẫn', 'Ban biên soạn']) assert.ok(toc.includes(t), t + ' in the TOC');
});

test('a section switched off in book_config disappears from the book and from the TOC', { skip: false }, async () => {
  const plan = await planOf(withCfg({ sections: { refs: { on: false } } }));
  assert.ok(!tocOf(plan).includes('Tài liệu tham khảo'));
  assert.ok(!plan.pages.some((pg) => pg.kind === 'flow' && pg.head?.type === 'refs'), 'no references page');
});

test('the order from book_config is respected', { skip: false }, async () => {
  const plan = await planOf(withCfg({ sections: { 'huong-dan': { order: 35 } } }));
  const toc = tocOf(plan);
  assert.ok(toc.indexOf('Hướng dẫn') < toc.indexOf('Tài liệu tham khảo'), 'Hướng dẫn (order 35) before Tài liệu tham khảo (110)');
  assert.ok(toc.indexOf('Hướng dẫn') > toc.indexOf('Mục lục'), 'after the TOC page');
});

test('the sources are numbered 1, 2 and carry no person id', { skip: false }, async () => {
  const plan = await planOf(BOOK);
  // a section may start inside a page (an inline 'sec' item), so the rows are found by their kind, not by the page head
  const items = plan.pages.filter((pg) => pg.kind === 'flow').flatMap((pg) => pg.cols.flat()).filter((it) => it[0] === 7);
  assert.deepStrictEqual(items.map((it) => [it[1], it[2]]), [[1, 'Gia phả 1923'], [2, 'Sổ đất']]);
  assert.ok(!JSON.stringify(items).includes('"id"'), 'no person ids in the reference rows');
});

test('Ban biên soạn: the contact of the opted-in person only; a non-opted member is named without contact', { skip: false }, async () => {
  const plan = await planOf(BOOK);
  const items = plan.pages.filter((pg) => pg.kind === 'flow').flatMap((pg) => pg.cols.flat()).filter((it) => it[0] === 8 || it[0] === 10);
  const text = JSON.stringify(items);
  assert.ok(text.includes('chu.huu@example.test'), 'opted-in contact shown');
  assert.ok(text.includes('Chủ Không'), 'a member who did not opt in is named');
  assert.ok(!text.includes('chu.khong@'), 'no contact for a member who did not opt in');
  assert.ok(text.includes('1 người có hồ sơ riêng tư'), 'a hidden profile is counted only');
});

test('Hướng dẫn: the QR and the tree URL are in the plan, and the admin contact only when opted in', { skip: false }, async () => {
  const plan = await planOf(BOOK);
  const items = plan.pages.filter((pg) => pg.kind === 'flow' && pg.cls === 'guide').flatMap((pg) => pg.cols.flat());
  assert.ok(items.some((it) => it[0] === 9 && it[1] === SVG && it[2] === PERMA), 'QR block shows the permanent link under the code');
  assert.ok(items.some((it) => it[0] === 8 && it[1] === 'gp' && it[2].includes('https://tree.example.test/#/t/3f2a9c1e0b7d')) || JSON.stringify(items).includes('https://tree.example.test/#/t/3f2a9c1e0b7d'), 'URL in the steps');
  const none = await planOf({ ...BOOK, admins: [] });
  const fallback = JSON.stringify(none.pages.filter((pg) => pg.cls === 'guide').flatMap((pg) => pg.cols.flat()));
  assert.ok(fallback.includes('Gửi góp ý trên tree.example.test'), 'fallback without an opted-in admin');
  assert.ok(fallback.includes('viewBox'), 'the QR again in the fallback');
});

test('the cover QR is on by default and off when book_config says so', { skip: false }, async () => {
  const on = await planOf(BOOK);
  assert.strictEqual(on.pages[0].qr, SVG);
  const off = await planOf(withCfg({ qr: false }));
  assert.strictEqual(off.pages[0].qr, '');
});

// ---- the page on screen (browser) ----
let base; let srv; let browser;
test.before(async () => {
  if (skip) return;
  srv = staticServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
test.after(async () => { await browser?.close(); srv?.close(); });

async function open(width, height, book, print = false) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height } });
  const page = await ctx.newPage();
  await page.route(FONTS, (r) => r.abort());
  await mockApi(page, [], { book });
  await page.goto(base + '/book?embed=1');
  await page.waitForFunction(() => document.querySelectorAll('#pages .pg').length > 0);
  if (print) await page.emulateMedia({ media: 'print' });
  return { ctx, page };
}
// Scroll to page n so it is filled (and wait for its content).
async function showPage(page, n) {
  await page.evaluate((k) => document.getElementById('p' + k).scrollIntoView(), n);
  await page.waitForFunction((k) => document.querySelector('#p' + k + ' .foot') && document.getElementById('p' + k).children.length > 1, n, { timeout: 5000 });
  await page.waitForTimeout(150);
}

test('the Hướng dẫn page shows the QR at 390 px with no horizontal overflow', { skip, timeout: 120000 }, async () => {
  const plan = await planOf(BOOK);
  const g = pageOf(plan, (pg) => pg.kind === 'flow' && pg.cls === 'guide');
  const { ctx, page } = await open(390, 844, BOOK);
  await showPage(page, g);
  assert.ok(await page.$(`#p${g} .qrbox svg`), 'QR on the guide page');
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(sw <= 390, 'scrollWidth ' + sw);
  await ctx.close();
});

test('print emulation: the QR on the guide page has print size', { skip, timeout: 120000 }, async () => {
  const plan = await planOf(BOOK);
  const g = pageOf(plan, (pg) => pg.kind === 'flow' && pg.cls === 'guide');
  const { ctx, page } = await open(1280, 900, BOOK, true);
  await showPage(page, g);
  const box = await (await page.$(`#p${g} .qrbox svg`)).boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0, 'QR has size in print');
  await ctx.close();
});

test('the cover shows the QR under the title', { skip, timeout: 120000 }, async () => {
  const { ctx, page } = await open(1280, 900, BOOK);
  await page.waitForFunction(() => document.querySelector('#p1 .cover'), null, { timeout: 5000 });
  assert.ok(await page.$('#p1 .coverqr svg'), 'cover QR');
  await ctx.close();
});

// Decode the QR as printed: a screenshot of the code on the page, read back with jsqr. It must be the permanent link.
const SERVER_NM = require('path').join(__dirname, '..', '..', 'server', 'node_modules');
test('the Hướng dẫn QR decodes, from the page, to the permanent link', { skip, timeout: 120000 }, async () => {
  const { PNG } = require(require.resolve('pngjs', { paths: [SERVER_NM] }));
  const jsQR = require(require.resolve('jsqr', { paths: [SERVER_NM] }));
  const plan = await planOf(BOOK);
  const g = pageOf(plan, (pg) => pg.kind === 'flow' && pg.cls === 'guide');
  const { ctx, page } = await open(1600, 900, BOOK);
  await showPage(page, g);
  const buf = await (await page.$(`#p${g} .qrbox svg`)).screenshot();
  const png = PNG.sync.read(buf);
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(code, 'the QR decodes from the screenshot');
  assert.strictEqual(code.data, PERMA, 'it encodes the permanent link');
  await ctx.close();
});

// Nothing is clipped: every column of the guide page holds its whole content, and each heading is fully inside its column.
test('Hướng dẫn: no text is clipped; every heading is fully visible on its page', { skip, timeout: 120000 }, async () => {
  const plan = await planOf(BOOK);
  const guidePages = plan.pages.map((pg, i) => [pg, i + 1]).filter(([pg]) => pg.kind === 'flow' && pg.cls === 'guide').map(([, n]) => n);
  const { ctx, page } = await open(1280, 900, BOOK);
  for (const n of guidePages) {
    await showPage(page, n);
    const r = await page.evaluate((k) => {
      const cols = [...document.querySelectorAll('#p' + k + ' .col')];
      const clipped = cols.filter((c) => c.scrollHeight > c.clientHeight + 1).length;
      const heads = [...document.querySelectorAll('#p' + k + ' .gh')];
      const outside = heads.filter((h) => { const col = h.closest('.col'); if (!col) return true; const a = h.getBoundingClientRect(); const b = col.getBoundingClientRect(); return a.bottom > b.bottom + 1; }).length;
      return { cols: cols.length, clipped, outside, heads: heads.length };
    }, n);
    assert.strictEqual(r.cols, 1, 'full width: one column on page ' + n);
    assert.strictEqual(r.clipped, 0, 'no clipped column on page ' + n);
    assert.strictEqual(r.outside, 0, 'every heading visible on page ' + n);
  }
  await ctx.close();
});

// Links in print use the text colour with an underline (not the browser's blue).
test('links on a page use the text colour with an underline', { skip, timeout: 120000 }, async () => {
  const plan = await planOf(BOOK);
  const refs = pageOf(plan, (pg) => pg.kind === 'flow' && pg.cols.some((col) => col.some((it) => it[0] === 7)));
  const { ctx, page } = await open(1280, 900, BOOK, true);
  await showPage(page, refs);
  const st = await page.evaluate((k) => { const a = document.querySelector('#p' + k + ' .ref a'); if (!a) return null; const cs = getComputedStyle(a); const p = getComputedStyle(a.parentElement); return { deco: cs.textDecorationLine, color: cs.color, parent: p.color }; }, refs);
  assert.ok(st, 'a link on the references page');
  assert.ok(st.deco.includes('underline'), 'underlined');
  assert.strictEqual(st.color, st.parent, 'text colour, not browser blue');
  await ctx.close();
});
