// E2E (mocked API, MapLibre stubbed, the base style served by a fixture): the book's Bản đồ page is the shared map in the
// print style (outlines only, no base text), with black people-count dots labelled "Huế · 22 người", the compliance names
// and the attribution, and the canvas swapped for an image for print. One map per country (Vietnam first). No geo JSON is fetched.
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

test('book: the Bản đồ page is the print style of the shared map, fitted to the family\'s places; gray dots labelled, island names, attribution, an image for print; the arrow note to the islands', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(MAPLIBRE_STUB);
    const page = await ctx.newPage();
    const errors = []; const requested = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => requested.push(r.url()));
    await page.route('https://tiles.openfreemap.org/styles/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BASE_STYLE) }));
    await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
    await mockApi(page, [], { persons: EXTRA, migRows: ROWS });
    await page.goto(base + '/book?embed=1');
    await page.waitForSelector('.toc a[href^="#p"]', { state: 'attached', timeout: 30000 });
    assert.match(await page.textContent('.toc'), /Bản đồ/);
    // the map is drawn once, then kept as an image; the canvases are gone
    await page.waitForSelector('.bkmain img.bkimg', { state: 'attached', timeout: 30000 });
    assert.equal(await page.locator('.bkmap canvas').count(), 0, 'the canvases are gone: images are printed');
    // the main map: the print style, fitted to the family's places (not the whole of Vietnam)
    const main = await page.evaluate(() => {
      const m = window.__maps.find((x) => x.cls.includes('bkmain') && x.container.closest('.bkblock[data-vn="1"]'));
      const colours = []; const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (typeof v === 'string' && /^rgba?\(/.test(v)) colours.push(v); };
      for (const l of m.opts.style.layers) for (const [k, v] of Object.entries(l.paint || {})) if (/color/.test(k)) walk(v);
      return { style: typeof m.opts.style === 'object', preserve: m.opts.preserveDrawingBuffer, pixelRatio: m.opts.pixelRatio, compact: m.opts.attributionControl.compact,
        layers: m.opts.style.layers.map((l) => l.id), symbols: m.opts.style.layers.filter((l) => l.type === 'symbol').map((l) => l.id), colours, sourceType: m.opts.style.sources.openmaptiles.type, bounds: m.bounds, yr: m.src.yr.features.map((f) => f.properties), ov: m.src.ov.features.map((f) => f.properties.name), olbl: window.__layers['ov-lbl'], ylbl: window.__layers['yr-lbl'] };
    });
    assert.ok(main.style, 'the print style');
    assert.equal(main.preserve, true, 'preserveDrawingBuffer, for the snapshot');
    assert.equal(main.pixelRatio, 2, 'drawn at two device pixels per CSS pixel');
    assert.equal(main.sourceType, 'vector', 'the same vector source as the app');
    assert.ok(!main.layers.some((l) => /road|poi|landcover|building/.test(l)), 'no roads, POIs or land fills');
    for (const c of main.colours) { const g = c.match(/^rgb\((\d+), (\d+), (\d+)\)$/); assert.ok(g && g[1] === g[2] && g[2] === g[3], `colour is gray: ${c}`); }
    assert.equal(main.compact, false, 'the attribution is shown');
    // the bounds lie within the family's places (Sài Gòn 106.7, Củ Chi 106.49, Huế 107.59 to 16.46) plus a margin, not the whole of Vietnam
    const [[w0, s0], [e0, n0]] = main.bounds;
    assert.ok(w0 >= 105.9 && e0 <= 108.2 && s0 >= 10.2 && n0 <= 17.1, `the frame is the family's places plus a margin: ${JSON.stringify(main.bounds)}`);
    assert.ok(e0 - w0 >= 1 - 1e-9 && e0 - w0 < 3, 'at least 1° across, and not the whole of Vietnam');
    // the dots: the grouped label names both places; Huế by name and year; Mỹ is overseas (in the text)
    assert.deepStrictEqual(main.yr.map((x) => x.lbl).sort(), ['Huế · 22 người', 'Đồng Nai · 13 người\nTây Ninh · 11 người\nLong An · 8 người\nBình Dương · 6 người\nCủ Chi · 1 người\nSài Gòn · 1 người']);
    const size = (name) => main.yr.find((x) => x.lbl.startsWith(name)).img;
    assert.equal(size('Huế'), 'cnt-L', '22 people: a large dot');
    assert.equal(size('Đồng Nai'), 'cnt-L', 'the group of 6 places: 13 + 11 + 8 + 6 + 1 + 1 people: a large dot');
    // no base-map text at all: the only labels are the family's places and the compliance names
    assert.deepStrictEqual(main.symbols, [], 'no base symbol (text) layer in the print style');
    assert.ok(main.ylbl && main.ylbl.layout['text-field'], 'the family labels exist');
    assert.ok(main.ov.includes('Quần đảo Hoàng Sa') && main.ov.includes('Quần đảo Trường Sa') && main.ov.includes('Biển Đông') && main.ov.includes('Côn Đảo') && main.ov.includes('Phú Quốc'), 'the compliance names');
    assert.equal(main.olbl.layout['text-size'], 7, 'the compliance names at the smallest caption size');
    assert.equal(main.olbl.paint['text-color'], 'rgb(110, 110, 110)', 'the compliance names in gray');
    // no locator inset: the island groups are outside the family's frame, so a tiny note points to them at the right edge
    assert.equal(await page.locator('.bkinset').count(), 0, 'no locator inset');
    assert.equal(await page.textContent('.bkarrow'), '→ Quần đảo Hoàng Sa, Quần đảo Trường Sa', 'the arrow note names both island groups');
    assert.match(await page.textContent('.mapkey'), /© OpenStreetMap contributors/, 'attribution text under the map');
    // one map per country: Vietnam, then the other country (Hoa Kỳ, with its own heading and count)
    // the later pages are filled as they come near the viewport
    for (let i = 0; i < 30 && (await page.locator('.bkblock').count()) < 2; i++) {
      await page.evaluate(() => { const g = document.querySelectorAll('.mapg'); g[g.length - 1]?.scrollIntoView(); });
      await page.waitForTimeout(300);
    }
    assert.equal(await page.locator('.bkblock').count(), 2, 'a map for each country');
    assert.match(await page.textContent('.bkblock[data-vn=""] .bkch'), /Hoa Kỳ/);
    assert.ok(!requested.some((u) => /geo-vn-world|\/data\//.test(u)), 'no geo JSON is fetched');
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.bkmain img.bkimg').count(), 2, 'the maps (Vietnam and the other country) are in print as images');
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});
