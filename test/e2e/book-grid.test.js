// E2E: one column grid for every list section of the book (Tra tên, Cần bổ sung, Lịch giỗ, branch and member lists).
// Each list page has 3 column boxes at 1600 px and in print emulation; nothing runs sideways at 390 px.
// Prose and chart pages are not list pages (no .cols). Demo seed (server/seed/demo-persons.json), mocked API.
//   NODE_PATH=<dir with playwright> node --test test/e2e/book-grid.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { FONTS, seedPlan, staticServer, mockApi } = require('./_book-mock');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;

let base; let srv; let browser; let listPages = [];
test.before(async () => {
  if (skip) return;
  srv = staticServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  listPages = (await seedPlan('')).pages.filter((pg) => pg.kind === 'flow').map((pg) => pg.n);
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
});
test.after(async () => { await browser?.close(); srv?.close(); });

// The whole book rendered (a tall viewport puts every page in range), optionally with print media.
async function openFilled(width, height, print) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height } });
  const page = await ctx.newPage();
  await page.route(FONTS, (r) => r.abort());
  await mockApi(page);
  await page.goto(base + '/book?embed=1');
  await page.waitForSelector('.pg .cover');
  await page.setViewportSize({ width, height: 30000 });
  await page.waitForFunction(() => document.querySelectorAll('.pg').length && document.querySelectorAll('.pg[data-n]').length === document.querySelectorAll('.pg').length && [...document.querySelectorAll('.pg')].every((p) => p.children.length > (p.querySelector('.foot') ? 1 : 0)), null, { timeout: 20000 });
  await page.waitForTimeout(300);
  if (print) await page.emulateMedia({ media: 'print' });
  return { ctx, page };
}

// For each list page: the column boxes and the grid tracks of its .cols.
const columnsOf = (page, ns) => page.evaluate((list) => list.map((n) => {
  const pg = document.querySelector(`.pg[data-n="${n}"]`);
  const cols = pg?.querySelector(':scope > .cols');
  return { n, boxes: cols ? cols.querySelectorAll(':scope > .col').length : -1, tracks: cols ? getComputedStyle(cols).gridTemplateColumns.split(' ').length : -1 };
}), ns);

test('every list page has 3 column boxes at 1600 px and in print', { skip }, async () => {
  assert.ok(listPages.length >= 5, `expected several list pages, got ${listPages.length}`);
  for (const print of [false, true]) {
    const { ctx, page } = await openFilled(1600, 900, print);
    try {
      const got = await columnsOf(page, listPages);
      for (const g of got) {
        assert.equal(g.boxes, 3, `${print ? 'print' : 'screen'}: page ${g.n} has ${g.boxes} column boxes`);
        assert.equal(g.tracks, 3, `${print ? 'print' : 'screen'}: page ${g.n} has ${g.tracks} grid tracks`);
      }
    } finally { await ctx.close(); }
  }
});

test('no list page runs past its page or the screen at 390 px', { skip }, async () => {
  const { ctx, page } = await openFilled(390, 844, false);
  try {
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth; const bad = [];
      for (const pg of document.querySelectorAll('.pg')) {
        const pr = pg.getBoundingClientRect().right;
        for (const cols of pg.querySelectorAll(':scope > .cols')) {
          if (cols.getBoundingClientRect().right > pr + 1) bad.push(pg.dataset.n + ' cols past page');
          for (const col of cols.querySelectorAll(':scope > .col')) if (col.getBoundingClientRect().right > cols.getBoundingClientRect().right + 1) bad.push(pg.dataset.n + ' col past grid');
        }
      }
      return { vw, docW: document.documentElement.scrollWidth, bad: bad.slice(0, 8) };
    });
    assert.ok(r.docW <= r.vw + 1, `no horizontal page scroll (${r.docW} > ${r.vw})`);
    assert.deepEqual(r.bad, [], 'nothing past the page edge');
  } finally { await ctx.close(); }
});
