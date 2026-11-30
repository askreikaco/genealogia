// E2E (mocked API, MapLibre stubbed): the Bản đồ page (#/<fam>/map) is unchanged. Its DOM, its map's options, layers and the
// point features it draws are compared with a snapshot taken from master (test/e2e/fixtures/map-page.master.json).
// GP_WRITE_MAP_SNAPSHOT=1 writes the snapshot (run on master only). Needs playwright and Chrome:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/map-page-unchanged.test.js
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
const SNAP = path.join(__dirname, 'fixtures', 'map-page.master.json');
const { MAPLIBRE_STUB } = require('./_maplibre-stub.js');

const P = (id, data) => ({ id, deleted: false, v: 1, data: { gen: 1, ...data } });
const PERSONS = [
  P('A1', { name: 'Dương Văn A', sex: 'm', gen: 1, thu: '1', order: 0, born: '1950', died: '2000', place: 'Củ Chi' }),
  P('B1', { name: 'Dương Thị B', sex: 'f', gen: 2, thu: '1', parent: 'A1', order: 1, born: '1960', place: 'Mỹ' }),
  P('C1', { name: 'Dương Văn C', sex: 'm', gen: 2, thu: '2', parent: 'A1', order: 2, born: '1962', place: 'Huế' }),
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public', people: PERSONS.length, generations: 2 };
const ROWS = [{ person_id: 'A1', place: 'Củ Chi', year: 1950 }, { person_id: 'B1', place: 'Huế', year: 1960 }];

let base; let srv;
test.before(async () => {
  if (skip) return;
  srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const pn = u.pathname === '/' ? '/index.html' : u.pathname; const f = path.join(WEB, pn);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv?.close(); });

// What the page shows and draws: the DOM of the page, the map's options, layers and the features it is given.
async function capture() {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1600, height: 900 } });
    await ctx.addInitScript(MAPLIBRE_STUB);
    const page = await ctx.newPage();
    await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|tiles\.openfreemap\.org)\//, (r) => r.abort());
    await page.route('**/api/**', (route, req) => {
      const u = new URL(req.url()); const p = u.pathname;
      const json = (x, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(x) });
      if (p === '/api/me') return json({ editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: { duong: 'member' } });
      if (p === '/api/families') return json({ items: [{ ...FAM, my_role: 'member' }] });
      if (p.startsWith('/api/families/')) return json({ ...FAM, my_role: 'member' });
      if (p === '/api/persons') { const since = Number(u.searchParams.get('since')); return since === 0 ? json({ items: PERSONS, next_since: PERSONS.length }) : json({ items: [], next_since: since }); }
      if (p === '/api/places/years') return json({ items: ROWS });
      if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
      if (p === '/api/me/prefs') return json({ prefs: {} });
      return json({});
    });
    await page.goto(base + '/#/duong/map');
    await page.waitForSelector('#mapc'); await page.waitForFunction(() => window.__src.pp, null, { timeout: 30000 });
    await page.waitForTimeout(200);
    return await page.evaluate(() => {
      const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'container' ? undefined : v)));
      const map = window.__maps[0];
      return {
        main: document.querySelector('#main').innerHTML.replace(/\s+/g, ' ').trim(),
        options: strip(map.opts),
        layers: Object.keys(window.__layers).sort().map((id) => [id, strip(window.__layers[id])]),
        visibility: window.__vis,
        points: strip(window.__src.pp),
        overlay: window.__src.ov === undefined ? 'absent' : 'present',
      };
    });
  } finally { await b.close(); }
}

test('the Bản đồ page (#/<fam>/map) renders as on master: DOM, map options, layers and points', { skip }, async () => {
  const now = await capture();
  if (process.env.GP_WRITE_MAP_SNAPSHOT) { fs.mkdirSync(path.dirname(SNAP), { recursive: true }); fs.writeFileSync(SNAP, JSON.stringify(now, null, 1)); return; }
  assert.ok(fs.existsSync(SNAP), 'the master snapshot is in test/e2e/fixtures');
  const master = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  assert.equal(now.overlay, 'absent', 'the Bản đồ page draws no overlay names');
  assert.deepStrictEqual(now.layers.map((x) => x[0]), master.layers.map((x) => x[0]), 'the same layers');
  assert.deepStrictEqual(now.options, master.options, 'the same map options');
  assert.deepStrictEqual(now.points, master.points, 'the same points');
  assert.deepStrictEqual(now.layers, master.layers, 'the same layer specs');
  assert.deepStrictEqual(now.visibility, master.visibility, 'the same visibility');
  assert.equal(now.main, master.main, 'the same DOM');
});
