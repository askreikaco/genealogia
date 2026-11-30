// E2E: the entry pattern of the book's index lists (.ie: Cần bổ sung, xác minh, Lịch giỗ, Tra tên). On a phone (390 px,
// iPhone 13 emulation) and on a wide screen (1600 px): the person name is the book's serif (not monospace) and larger than
// the issue after it; the page does not scroll sideways. Mocked API, no database:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/book-entry-type.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { FONTS, staticServer, mockApi } = require('./_book-mock');

let pw = null;
try { pw = require('playwright'); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !pw ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;

let base; let srv; let browser;
test.before(async () => {
  if (skip) return;
  srv = staticServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
});
test.after(async () => { await browser?.close().catch(() => {}); srv?.close(); });

// Opens the book, waits until the appendix entries are rendered (every page is lazy), then returns the page at vp.
async function openBook(vp, device) {
  const ctx = await browser.newContext({ ...(device || {}), serviceWorkers: 'block', viewport: vp });
  const page = await ctx.newPage();
  await page.route(FONTS, (r) => r.abort());
  await mockApi(page);
  await page.goto(base + '/book?inapp=1');
  await page.waitForSelector('.pg .cover', { state: 'visible' });
  await page.setViewportSize({ width: vp.width, height: 30000 });
  await page.waitForFunction(() => document.querySelectorAll('.ie').length > 0, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  return { ctx, page };
}

const sizes = (page) => page.evaluate(() => {
  const row = [...document.querySelectorAll('.ie')].find((e) => e.querySelector(':scope > span > .ie-nm') && e.querySelector(':scope > span > .ie-why'));
  if (!row) return null;
  const name = getComputedStyle(row.querySelector(':scope > span > .ie-nm'));
  const why = getComputedStyle(row.querySelector(':scope > span > .ie-why'));
  return { nameSize: parseFloat(name.fontSize), nameFamily: name.fontFamily, nameWeight: name.fontWeight, whySize: parseFloat(why.fontSize), whyColor: why.color, nameColor: name.color };
});

const overflowX = (page) => page.evaluate(() => ({
  vw: document.documentElement.clientWidth,
  docW: document.documentElement.scrollWidth,
  bodyW: document.body.scrollWidth,
}));

test('the name is larger than the issue and not monospace (phone and wide)', { skip }, async (t) => {
  for (const [label, vp, dev] of [
    ['phone', { width: 390, height: 844 }, pw && pw.devices['iPhone 13']],
    ['wide', { width: 1600, height: 900 }, null],
  ]) {
    const { ctx, page } = await openBook(vp, dev);
    try {
      const s = await sizes(page);
      assert.ok(s, `${label}: an entry with a name and an issue is rendered`);
      assert.ok(s.nameSize > s.whySize, `${label}: name ${s.nameSize}px is larger than the issue ${s.whySize}px`);
      assert.ok(!/mono/i.test(s.nameFamily), `${label}: the name is not monospace (${s.nameFamily})`);
      assert.equal(s.nameWeight, '600', `${label}: the name is semibold`);
    } finally { await ctx.close(); }
  }
});

test('the phone page does not scroll sideways', { skip }, async () => {
  const { ctx, page } = await openBook({ width: 390, height: 844 }, pw.devices['iPhone 13']);
  try {
    const o = await overflowX(page);
    assert.ok(o.docW <= o.vw, `document width ${o.docW} fits the ${o.vw}px viewport`);
  } finally { await ctx.close(); }
});
