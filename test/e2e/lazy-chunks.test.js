'use strict';
// Route code loads on first use (CHUNKS in web/js/app.js; budget: scripts/js-budget.mjs). Mocked API, no database.
// The first screen asks for no route chunk; opening the map, the fan chart, the hub, settings, the form and the book still
// draws them; MapLibre comes from /vendor/maplibre/ (never unpkg.com) and only when a map opens.
//   NODE_PATH=<dir with playwright> node --test test/e2e/lazy-chunks.test.js
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { setBase, openIn } = require('./_form-mock');
const { mockApi, FONTS } = require('./_book-mock');

let srv; let base; let browser;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; base = w.base; setBase(base);
  browser = await launch();
});
test.after(async () => { await browser?.close(); srv?.close(); });

const CHUNK = /\/js\/(app-[a-z]+|fan|news|council|trash-ui|invite|account|consistency|relpath|twostep|package|contacts-import|addflow|gov-g2|fed-links|yearmap|succession|events-ui|book)\.js$/;
// A context that records every request (path, or the full URL off this origin) from the first one on.
async function ctxWithLog(viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport });
  const reqs = [];
  ctx.on('request', (r) => { const u = new URL(r.url()); reqs.push(u.origin === base ? u.pathname : r.url()); });
  await ctx.route(/^https:\/\/tiles\.openfreemap\.org\//, (r) => r.abort()); // no internet here: the base map tiles fail fast
  return { ctx, reqs };
}
const offOrigin = (reqs) => reqs.filter((u) => /^https?:/.test(u) && /unpkg\.com|jsdelivr|cdnjs/.test(u));

test('first screen (tree): no route chunk and no MapLibre is requested', { skip }, async () => {
  const { ctx, reqs } = await ctxWithLog();
  try {
    const { page, log } = await openIn(ctx, { role: 'owner', path: '#/duong/tree', ready: '#main .tree, #main #cv, #main h1' });
    await page.waitForTimeout(600);
    const js = reqs.filter((u) => u.endsWith('.js'));
    assert.ok(js.includes('/js/app.js'), 'the app entry loaded');
    assert.deepStrictEqual(js.filter((u) => CHUNK.test(u) && !/succession|news|council/.test(u)), [], 'no route chunk on the first screen');
    assert.ok(!reqs.some((u) => u.includes('/vendor/maplibre/')), 'MapLibre is not loaded at boot');
    assert.deepStrictEqual(offOrigin(reqs), [], 'nothing from a CDN');
    assert.deepStrictEqual(log.errors, [], 'no page errors');
  } finally { await ctx.close(); }
});

test('map: MapLibre loads from /vendor/maplibre/ when the map opens; nothing from unpkg.com', { skip }, async () => {
  const { ctx, reqs } = await ctxWithLog();
  try {
    const { page, log } = await openIn(ctx, { role: 'owner', path: '#/duong/tree' });
    assert.ok(!reqs.some((u) => u.includes('/vendor/maplibre/')), 'not before the map opens');
    await page.evaluate(() => { location.hash = '#/duong/map'; });
    await page.waitForSelector('#mapc', { timeout: 15000 });
    await page.waitForFunction(() => !!window.maplibregl, null, { timeout: 15000 });
    assert.ok(reqs.includes('/vendor/maplibre/maplibre-gl.js') && reqs.includes('/vendor/maplibre/maplibre-gl.css'), 'the vendored copy');
    assert.ok(reqs.includes('/js/app-map.js'), 'the map chunk');
    assert.strictEqual(reqs.filter((u) => /unpkg\.com/.test(u)).length, 0, 'no request to unpkg.com');
    // the stylesheet sits before the app's own (app.css still overrides it)
    const order = await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => new URL(l.href).pathname));
    assert.ok(order.indexOf('/vendor/maplibre/maplibre-gl.css') < order.indexOf('/app.css'), `stylesheet order: ${order.join(' ')}`);
    assert.ok(await page.locator('#maplist').count() === 1, 'the list beside the map');
    assert.deepStrictEqual(log.errors.filter((e) => !/webgl/i.test(e)), [], 'no page errors (WebGL may be missing in headless Chrome)');
  } finally { await ctx.close(); }
});

test('fan chart, hub, settings and the person form draw from their chunks', { skip }, async () => {
  const { ctx, reqs } = await ctxWithLog({ width: 390, height: 844 });
  try {
    const { page, log } = await openIn(ctx, { role: 'owner', path: '#/duong/tree' });
    const go = async (hash, sel, chunk) => {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await page.waitForSelector(sel, { timeout: 15000 });
      assert.ok(reqs.includes(chunk), `${hash}: ${chunk} loaded`);
    };
    await go('#/duong/quat/K1?n=3', 'svg.fan', '/js/fan.js');
    await go('#/duong/members', 'nav.ptabs a.ptab', '/js/app-members.js');
    assert.ok((await page.locator('nav.ptabs a.ptab').allTextContents()).map((t) => t.trim()).includes('Thành viên'), 'the hub tabs');
    await go('#/duong/settings', 'input[name="thm"]', '/js/app-settings.js');
    await go('#/duong/cai-dat-dong-ho', 'nav.ptabs[aria-label="Cài đặt dòng họ"]', '/js/app-settings.js');
    await go('#/duong/sua/K2', '#fpform', '/js/app-form.js');
    await go('#/duong/person/K2?tab=life', '#tl-body, .skel', '/js/app-life.js');
    assert.deepStrictEqual(offOrigin(reqs), [], 'nothing from a CDN');
    assert.deepStrictEqual(log.errors, [], 'no page errors');
  } finally { await ctx.close(); }
});

test('book: the book page opens (its own entry, book.js), nothing from unpkg.com', { skip }, async () => {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  try {
    const page = await ctx.newPage(); const reqs = []; const errors = [];
    page.on('request', (r) => reqs.push(r.url())); page.on('pageerror', (e) => errors.push(e.message));
    await page.route(FONTS, (r) => r.abort());
    await mockApi(page, []);
    await page.goto(base + '/book?embed=1');
    await page.waitForSelector('.pg .cover', { state: 'visible', timeout: 15000 });
    assert.ok(reqs.some((u) => u.endsWith('/js/book.js')), 'book.js');
    assert.ok(!reqs.some((u) => u.endsWith('/js/app.js')), 'the book does not load the app');
    assert.strictEqual(reqs.filter((u) => /unpkg\.com/.test(u)).length, 0, 'no request to unpkg.com');
    assert.deepStrictEqual(errors, []);
  } finally { await ctx.close(); }
});
