// Family permanent link and custom URL on the book share sheet. Mocked book API, no database.
//   NODE_PATH=<dir with playwright> [GP_SHOT_DIR=<dir>] [GP_SLUG_W=1600] node --test test/e2e/family-slug-share.test.js
// The sheet shows "Sao chép đường dẫn" (the custom URL) and "Sao chép đường dẫn cố định" (/#/t/<short uid>, never changes).
// The permanent one copies the address with the short uid of the family; following it opens the family's current URL.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { FONTS, mockApi, staticServer } = require('./_book-mock');
const { skip, launch, SHOTS } = require('./_e2e-harness');

const SHORT = '0123abcd1234';
const W = Number(process.env.GP_SLUG_W) || 390;

let base; let srv;
test.before(async () => {
  if (skip) return;
  srv = staticServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv?.close(); });

test('the book share sheet: the custom URL and the permanent link, the permanent one copies /#/t/<short uid>', { skip }, async () => {
  const b = await launch();
  try {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: W, height: 900 }, deviceScaleFactor: 2 });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const page = await ctx.newPage();
    await page.route(FONTS, (r) => r.abort());
    const log = [];
    await mockApi(page, log);
    // the family the sheet's permanent link reads (the book mock serves the other /api routes)
    await page.route('**/api/families/duong', (route) => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ id: 'duong', slug: 'ho-duong-phu-my', name: 'Họ Dương', short_uid: SHORT }) }));
    await page.goto(base + '/book?inapp=1');
    await page.waitForSelector('#bshare', { state: 'visible', timeout: 20000 });
    await page.click('#bshare');
    await page.waitForSelector('#shdlg[open]');
    const copy = await page.textContent('#bcopy');
    const perm = await page.textContent('#bperm');
    assert.match(copy, /Sao chép đường dẫn/);
    assert.equal(perm.trim(), 'Sao chép đường dẫn cố định');
    assert.match(await page.textContent('#shdlg'), /Không bao giờ đổi — dùng để in, mã QR/);
    if (SHOTS) await page.locator('#shdlg').screenshot({ path: path.join(SHOTS, `slug-share-menu-${W}.png`) });
    await page.click('#bperm');
    await page.waitForFunction(() => /Đã sao chép đường dẫn/.test(document.getElementById('bperm').textContent));
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(clip, `${base}/#/t/${SHORT}`);
    await ctx.close();
  } finally { await b.close(); }
});

test('the share sheet shows only the permanent link when the family has no custom URL', { skip }, async () => {
  const b = await launch();
  try {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: W, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.route(FONTS, (r) => r.abort());
    await mockApi(page, []);
    // no custom URL: the slug is the family's own id
    await page.route('**/api/families/duong', (route) => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ id: 'duong', slug: 'duong', name: 'Họ Dương', short_uid: SHORT }) }));
    await page.goto(base + '/book?inapp=1');
    await page.waitForSelector('#bshare', { state: 'visible', timeout: 20000 });
    await page.click('#bshare');
    await page.waitForSelector('#shdlg[open]');
    await page.waitForFunction(() => document.getElementById('bcopy').hidden === true);
    assert.equal(await page.locator('#bcopy').isVisible(), false, 'no custom URL item');
    assert.match(await page.textContent('#bperm'), /Sao chép đường dẫn cố định/);
    await ctx.close();
  } finally { await b.close(); }
});
