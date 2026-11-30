// E2E (mocked API, MapLibre stubbed): the Di cư layer on the Bản đồ page, the person filter (with the line of
// ancestors), the generation range, the popup of a line, a hidden person kept out, the profile's Hành trình mini-map
// and no overflow at 390 px. Needs playwright and Chrome:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/migration-map.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;
const WEB = path.join(__dirname, '..', '..', 'web');

// MapLibre stand-in (the CDN is blocked here): sources keep their GeoJSON, layers keep their visibility, popups keep HTML.
const { MAPLIBRE_STUB } = require('./_maplibre-stub.js');

const P = (id, data) => ({ id, deleted: false, v: 1, data: { gen: 1, ...data } });
const PERSONS = [
  P('A1', { name: 'Dương Văn A', sex: 'm', gen: 1, thu: '1', order: 0, born: '1950', died: '2000', place: 'Củ Chi' }),
  P('B1', { name: 'Dương Thị B', sex: 'f', gen: 2, thu: '1', parent: 'A1', order: 1, born: '1960', place: 'Mỹ' }),
  P('C1', { name: 'Dương Văn C', sex: 'm', gen: 2, thu: '2', parent: 'A1', order: 2, born: '1962' }),
  P('E1', { name: 'Dương Ẩn Danh', sex: 'm', gen: 2, thu: '3', parent: 'A1', order: 3, born: '1958' }),
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public', people: PERSONS.length, generations: 2 };
// What the server sends (yearRowsOf): one row per place with its year (null when undated). E1 is hidden from this viewer:
// no row of E1 is sent, so E1 adds no point.
const ROWS = [
  { person_id: 'A1', place: 'Củ Chi', year: 1950 },
  { person_id: 'A1', place: 'Huế', year: 1975 },
  { person_id: 'A1', place: 'Củ Chi', year: 2000 },
  { person_id: 'B1', place: 'Huế', year: 1960 },
  { person_id: 'B1', place: 'Mỹ', year: 1990 },
  { person_id: 'C1', place: 'Sài Gòn', year: null }, // undated: '?'
];
const EVENTS_B1 = [
  { id: 3, person_id: 'B1', type: 'chuyen_nha', title: '', date_text: '', date_kind: null, date_from: null, date_to: null, lunar: '', date_cal: '', place: 'Sài Gòn', place_new: '', description: '', people: [], sources: [], photos: [], is_preferred: true, alt_of: null, created_by: '', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
  { id: 1, person_id: 'B1', type: 'sinh', title: '', date_text: '1960', date_kind: null, date_from: '1960', date_to: null, lunar: '', date_cal: '', place: 'Huế', place_new: '', description: '', people: [], sources: [], photos: [], is_preferred: true, alt_of: null, created_by: '', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
  { id: 2, person_id: 'B1', type: 'chuyen_nha', title: '', date_text: '1990', date_kind: null, date_from: '1990', date_to: null, lunar: '', date_cal: '', place: 'Mỹ', place_new: '', description: '', people: [], sources: [], photos: [], is_preferred: true, alt_of: null, created_by: '', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
];

let base; let srv;
test.before(async () => {
  if (skip) return;
  srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const pn = u.pathname === '/' ? '/index.html' : u.pathname; const f = path.join(WEB, pn);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv?.close(); });

async function open(browser, hash, width = 390) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 844 } });
  await ctx.addInitScript(MAPLIBRE_STUB);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|tiles\.openfreemap\.org)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: { duong: 'member' } });
    if (p === '/api/families') return json({ items: [{ ...FAM, my_role: 'member' }] });
    if (p.startsWith('/api/families/')) return json({ ...FAM, my_role: 'member' });
    if (p === '/api/persons') { const since = Number(u.searchParams.get('since')); return since === 0 ? json({ items: PERSONS, next_since: PERSONS.length }) : json({ items: [], next_since: since }); }
    if (p === '/api/places/years') return json({ items: ROWS });
    if (p === '/api/events') return json({ hidden: false, items: u.searchParams.get('person') === 'B1' ? EVENTS_B1 : [], stories: [], role: 'member' });
    if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
    if (p === '/api/me/prefs') return json({ prefs: {} });
    return json({});
  });
  await page.goto(base + '/#' + hash);
  await page.waitForSelector('#main', { state: 'attached' });
  await page.waitForFunction(() => document.querySelector('#sync')?.textContent.includes('Đã đồng bộ'));
  return { ctx, page, errors };
}
const launch = () => chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
// The Hành trình map's year dots: the label and the opacity, in the order of the source.
const dots = (page) => page.evaluate(() => (window.__src.yr?.features || []).map((f) => ({ lbl: f.properties.lbl, op: f.properties.op, key: f.properties.key })));

test('Hành trình: year dots (faded by age), "?" for an undated place, the overlay names, the attribution, cooperative gestures', { skip }, async () => {
  const b = await launch();
  try {
    const { ctx, page, errors } = await open(b, '/duong/person/B1');
    await page.click('[data-ptab="life"]');
    await page.waitForFunction(() => window.__maps.some((m) => m.opts.interactive !== false && m.container?.classList?.contains('hanh-map')));
    const map = await page.evaluate(() => { const m = window.__maps.find((x) => x.container?.classList?.contains('hanh-map')); return { compact: m.opts.attributionControl.compact, coop: m.opts.cooperativeGestures, style: m.opts.style }; });
    assert.equal(map.compact, true, 'the attribution is the compact ⓘ button (its text opens on tap)');
    assert.equal(map.coop, true, 'two fingers to move: the card does not take the page scroll');
    assert.match(map.style, /styles\/positron$/, 'the same base style as the Bản đồ page');
    await page.waitForFunction(() => (window.__calls || []).length > 0);
    const calls = await page.evaluate(() => window.__calls || []);
    assert.ok(calls.some(([id, k, v]) => id === 'place_city' && k === 'text-field' && JSON.stringify(v).includes('name:vi')), 'the base names are Vietnamese on this map');
    const lbl = await page.evaluate(() => window.__layers['yr-lbl']);
    assert.equal(lbl['symbol-sort-key'] ?? lbl.layout['symbol-sort-key'], 3, 'the year labels are above the base labels');
    assert.equal(lbl.layout['text-allow-overlap'], true, 'the year labels always draw');
    await page.waitForFunction(() => (window.__src.yr?.features || []).length === 2);
    const d = await dots(page);
    assert.deepStrictEqual(d.map((x) => x.lbl).sort(), ['1960', '?'], 'Huế by year, Sài Gòn undated; Mỹ is overseas, in the text');
    const op = (lbl) => d.find((x) => x.lbl === lbl).op;
    assert.ok(op('?') <= op('1960'), 'the undated place is the faintest');
    assert.ok(Math.abs(op('?') - 0.35) < 1e-9, '"?" at the faintest level');
    const ov = await page.evaluate(() => window.__src.ov.features.map((f) => f.properties.name));
    assert.deepStrictEqual(ov, ['Quần đảo Hoàng Sa', 'Quần đảo Trường Sa', 'Biển Đông']);
    assert.match(await page.textContent('.hanh-ov'), /Ngoài nước: Mỹ \(1990\)/);
    const items = await page.$$eval('.hanh-l li', (els) => els.map((e) => e.textContent.trim()));
    assert.deepStrictEqual(items, ['1 Huế · 1960', '2 Mỹ · 1990', '3 Sài Gòn · ?']);
    assert.equal(await page.locator('.hanh svg').count(), 0, 'no outline drawn in SVG');
    // a tap on a dot: the place and the year
    const key = await page.evaluate(() => window.__src.yr.features.find((f) => f.properties.lbl === '1960').properties.key);
    await page.evaluate((k) => window.__handlers['click:yr-dot']({ features: [{ properties: { key: k } }], lngLat: { lng: 0, lat: 0 } }), key);
    const popup = await page.evaluate(() => window.__popups[window.__popups.length - 1]);
    assert.match(popup, /Huế/);
    assert.match(popup, /Năm 1960/);
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});

test('390 px: the Hành trình card does not overflow sideways; its list is one line per stop', { skip }, async () => {
  const b = await launch();
  try {
    const { ctx, page } = await open(b, '/duong/person/B1', 390);
    await page.click('[data-ptab="life"]'); await page.waitForSelector('.hanh-map');
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 390, `profile scrollWidth ${w}`);
    const lines = await page.$$eval('.hanh-l li', (els) => els.map((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize)));
    assert.ok(lines.every((x) => x < 1.8), `legend lines ${lines}`);
    await ctx.close();
  } finally { await b.close(); }
});
