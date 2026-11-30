// E2E, LIVE (real MapLibre and the OpenFreeMap style; needs the network): the book's Bản đồ map, drawn once, has no two of its
// labels overlapping on screen; the grouped label names both places; the island names are drawn. The label boxes are estimated
// from the rendered features (their projected position and text size: 6.6 px a character at 12 px, 14 px a line), since
// MapLibre does not expose the placed boxes. Runs only with GP_E2E_LIVE=1:
//   GP_E2E_LIVE=1 NODE_PATH=<dir with playwright> node --test test/e2e/migration-book-live.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !process.env.GP_E2E_LIVE ? 'live only (GP_E2E_LIVE=1)' : !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;
const { staticServer, mockApi } = require('./_book-mock.js');
const RECORD = fs.readFileSync(path.join(__dirname, '_live-record.js'), 'utf8');

const EXTRA = [
  { id: 'M1', v: 1, deleted: false, data: { name: 'Dương Văn Di', sex: 'm', gen: 1, born: '1900', place: 'Củ Chi' } },
  { id: 'M2', v: 1, deleted: false, data: { name: 'Dương Thị Chuyển', sex: 'f', gen: 2, born: '1930', parent: 'M1', place: 'Mỹ' } },
  { id: 'M3', v: 1, deleted: false, data: { name: 'Dương Văn Ba', sex: 'm', gen: 2, born: '1935', parent: 'M1', place: 'Sài Gòn' } },
];
const ROWS = [{ person_id: 'M1', place: 'Củ Chi', year: 1900 }, { person_id: 'M1', place: 'Huế', year: 1925 }, { person_id: 'M2', place: 'Huế', year: 1930 }, { person_id: 'M2', place: 'Mỹ', year: 1955 }, { person_id: 'M3', place: 'Sài Gòn', year: 1935 }];

test('book Bản đồ, live: no two rendered labels overlap; the group names both places; the island names are drawn', { skip }, async () => {
  const srv = staticServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1600, height: 1000 } });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(RECORD);
    await mockApi(page, [], { persons: EXTRA, migRows: ROWS });
    await page.goto(`http://127.0.0.1:${srv.address().port}/book?embed=1`);
    await page.waitForSelector('.bkmap img.bkimg', { state: 'attached', timeout: 120000 });
    await page.waitForFunction(() => document.querySelectorAll('.bkmain').length > 0 && document.querySelectorAll('.bkmain').length === document.querySelectorAll('.bkmain img.bkimg').length, null, { timeout: 120000 });
    const live = await page.evaluate(() => ({ all: window.__liveAll || [], err: window.__liveErr }));
    assert.equal(live.err, undefined, 'the recorder ran');
    const main = live.all.find((r) => r.cls.includes('bkmain') && r.boxes.some((b) => b.text.includes('Huế')));
    assert.ok(main, 'the main map was recorded');
    live.live = main;
    const boxes = main.boxes;
    const labels = boxes.map((x) => x.text);
    assert.ok(labels.some((t) => t.split('\n').includes('Củ Chi · 1 người') && t.split('\n').includes('Sài Gòn · 1 người')), 'the grouped label names both places, a line each');
    assert.ok(labels.some((t) => t === 'Huế · 22 người'), 'Huế is labelled by name and its people');
    // the compliance names: on the main map when its frame holds the island groups; otherwise a tiny note at the right edge
    const ISLANDS = ['Quần đảo Hoàng Sa', 'Quần đảo Trường Sa', 'Biển Đông'];
    const note = await page.locator('.bkarrow').count();
    if (note) {
      assert.equal(await page.textContent('.bkarrow'), '→ Quần đảo Hoàng Sa, Quần đảo Trường Sa', 'the arrow note names both island groups');
    } else {
      const mainNames = boxes.filter((x) => x.id === 'ov-lbl').map((x) => x.text);
      assert.ok(ISLANDS.every((n) => mainNames.includes(n)), 'the island and sea names are drawn on the main map');
    }
    // every map on the page (the Vietnam map and the country maps): no two of its labels overlap
    const maps = live.all.filter((r) => r.cls.includes('bkmain'));
    assert.ok(maps.length >= 1, 'the maps were recorded');
    for (const map of maps) {
      const mb = map.boxes; const hit = [];
      for (let i = 0; i < mb.length; i++) for (let j = i + 1; j < mb.length; j++) {
        const a = mb[i]; const c = mb[j];
        if (a.x0 < c.x1 && a.x1 > c.x0 && a.y0 < c.y1 && a.y1 > c.y0) hit.push([a.text, c.text]);
      }
      assert.deepStrictEqual(hit, [], 'no two of our labels overlap (estimated boxes), on each map');
    }
    assert.equal(main.base.includes('Thành phố Hồ Chí Minh'), false, 'the base label under the group yields');
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); srv.close(); }
});
