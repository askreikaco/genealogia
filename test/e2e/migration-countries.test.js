// E2E (mocked API, MapLibre stubbed): the Bản đồ page has one map per country, Vietnam first and then the others by their
// people, each with its heading "Tên nước · N nơi · M người"; Vietnam's map alone has the compliance note. No geo JSON is fetched.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/migration-book.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;
const { staticServer, mockApi } = require('./_book-mock.js');
const { MAPLIBRE_STUB } = require('./_maplibre-stub.js');

const EXTRA = [
  { id: 'M1', v: 1, deleted: false, data: { name: 'Dương Văn Di', sex: 'm', gen: 1, born: '1900', place: 'Củ Chi' } },
  { id: 'M2', v: 1, deleted: false, data: { name: 'Dương Thị Chuyển', sex: 'f', gen: 2, born: '1930', parent: 'M1', place: 'Mỹ' } },
  { id: 'M3', v: 1, deleted: false, data: { name: 'Dương Văn Ba', sex: 'm', gen: 2, born: '1935', parent: 'M1', place: 'Sài Gòn' } },
];
// the year rows the server sends (yearRowsOf): place and year
const ROWS = [
  { person_id: 'M1', place: 'Củ Chi', year: 1900 },
  { person_id: 'M1', place: 'Huế', year: 1925 },
  { person_id: 'M2', place: 'Huế', year: 1930 },
  { person_id: 'M2', place: 'Mỹ', year: 1955 },
  { person_id: 'M3', place: 'Sài Gòn', year: 1935 },
];
// The base style the app uses, reduced to what the print style reads (the same OpenMapTiles source and layer names).
const BASE_STYLE = { version: 8, sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '© OpenStreetMap contributors' } }, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', layers: [
  { id: 'background', type: 'background', paint: { 'background-color': 'rgb(242, 239, 233)' } },
  { id: 'landcover', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover', paint: { 'fill-color': 'rgb(200, 230, 200)' } },
  { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': 'rgb(170, 210, 240)' } },
  { id: 'transportation', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': 'rgb(255, 255, 255)' } },
  { id: 'boundary_2', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary', paint: { 'line-color': 'rgb(150, 150, 150)' } },
  { id: 'label_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name:latin}', 'text-size': 14 }, paint: { 'text-color': 'rgb(40, 40, 40)' } },
  { id: 'label_village', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name:latin}' } },
  { id: 'poi_bus', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', layout: { 'text-field': '{name:latin}' } },
] };

let srv; let base;
test.before(async () => {
  if (skip) return;
  srv = staticServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv?.close(); });

const MIXED = [
  { id: 'C1', v: 1, deleted: false, data: { name: 'Dương Văn A', sex: 'm', gen: 1, born: '1900', place: 'Huế' } },
  { id: 'C2', v: 1, deleted: false, data: { name: 'Dương Văn B', sex: 'm', gen: 1, born: '1901', place: 'Huế' } },
  { id: 'C3', v: 1, deleted: false, data: { name: 'Dương Văn C', sex: 'm', gen: 2, born: '1930', place: 'Mỹ' } },
  { id: 'C4', v: 1, deleted: false, data: { name: 'Dương Văn D', sex: 'm', gen: 2, born: '1931', place: 'Mỹ' } },
  { id: 'C5', v: 1, deleted: false, data: { name: 'Dương Văn E', sex: 'm', gen: 2, born: '1932', place: 'Pháp' } },
];

async function openBook(b, persons) {
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(MAPLIBRE_STUB);
  const page = await ctx.newPage();
  await page.route('https://tiles.openfreemap.org/styles/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BASE_STYLE) }));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await mockApi(page, [], { persons, migRows: [] });
  return { ctx, page };
}

test('book: one map per country, Vietnam first, then by people; the Vietnam map alone has the compliance note', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const srv = staticServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const { ctx, page } = await openBook(b, MIXED);
    await page.goto(`http://127.0.0.1:${srv.address().port}/book?embed=1`);
    // the pages are filled as they come near the viewport: the country maps are on the pages after the first
    for (let i = 0; i < 30 && (await page.locator('.bkblock').count()) < 3; i++) {
      await page.evaluate(() => document.querySelectorAll('.mapg')[document.querySelectorAll('.mapg').length - 1]?.scrollIntoView());
      await page.waitForTimeout(300);
    }
    await page.waitForFunction(() => document.querySelectorAll('.bkblock .bkmain img.bkimg').length >= 3, null, { timeout: 60000 });
    const heads = await page.$$eval('.bkblock .bkch', (hs) => hs.map((h) => h.textContent.replace(/\s+/g, ' ').trim()));
    const names = heads.map((h) => h.replace(/\s+\d+ nơi.*$/, '').trim());
    assert.deepStrictEqual(names.slice(0, 3), ['Việt Nam', 'Hoa Kỳ', 'Pháp'], 'Vietnam first, then the others by their people');
    assert.ok(heads.some((h) => /^Hoa Kỳ 1 nơi · 2 người$/.test(h)), 'the heading names the country, its places and people');
    assert.equal(await page.locator('.bkblock[data-vn="1"] .bkarrow').count(), 1, 'the Vietnam map has the compliance note');
    assert.equal(await page.locator('.bkblock[data-vn=""] .bkarrow').count(), 0, 'the other countries have none');
    const others = await page.evaluate(() => window.__maps.filter((m) => m.cls.includes('bkmain') && !m.container.closest('.bkblock[data-vn="1"]')).map((m) => !!m.src.ov));
    assert.ok(others.length === 2 && others.every((x) => x === false), 'no compliance names on the other maps');
    await ctx.close();
  } finally { await b.close(); srv.close(); }
});

test('book: one country, one map and no country heading', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const srv = staticServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const only = MIXED.filter((p) => p.data.place === 'Huế');
    const { ctx, page } = await openBook(b, only);
    await page.goto(`http://127.0.0.1:${srv.address().port}/book?embed=1`);
    await page.waitForSelector('.bkblock .bkmain img.bkimg', { state: 'attached', timeout: 30000 });
    assert.equal(await page.locator('.bkblock').count(), 1, 'one map');
    assert.equal(await page.locator('.bkch').count(), 0, 'no country heading');
    assert.match(await page.textContent('.mapkey'), /\d+ nơi · \d+ người/, 'the legend line: places and people');
    assert.doesNotMatch(await page.textContent('.mapkey'), /năm/, 'no year wording');
    await ctx.close();
  } finally { await b.close(); srv.close(); }
});
