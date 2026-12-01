// Hành trình's year dots (web/js/migration.js, web/js/yearmap.js pure parts) and the book's Bản đồ section (people per
// country, web/js/bookplan.js countsByCountry + the SECTIONS entry). Pure functions only: the browser parts are in
// test/e2e/migration-map.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');

const mod = (f) => import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', f)).href);
const at = (lat, lon) => ({ lat, lon, key: `${lat},${lon}` });
const HUE = at(16.46, 107.59); const CUCHI = at(10.97, 106.49); const MY = at(39.8, -98.6); const PHAP = at(46.2, 2.2);

test('yearOf reads the year of ISO dates, bare years and typed dates', async () => {
  const m = await mod('migration.js');
  assert.equal(m.yearOf('1976-07-02'), 1976);
  assert.equal(m.yearOf('1950'), 1950);
  assert.equal(m.yearOf('02/07/1976'), 1976);
  assert.equal(m.yearOf('khoảng 1950'), 1950);
  assert.equal(m.yearOf(''), null);
  assert.equal(m.yearOf(null), null);
});

test('a place is one point labelled with its earliest dated year; an undated place is "?"', async () => {
  const m = await mod('migration.js');
  const pts = m.yearPoints([
    { at: HUE, name: 'Huế', year: 1975, person: 'A' },
    { at: HUE, name: 'Huế', year: 1960, person: 'B' },
    { at: CUCHI, name: 'Củ Chi', year: null, person: 'A' },
    { at: null, name: 'Không rõ', year: 1900, person: 'C' }, // no place on the map: skipped
  ]);
  assert.equal(pts.length, 2);
  const hue = pts.find((p) => p.name === 'Huế');
  assert.equal(hue.label, '1960', 'the earliest year at the place');
  assert.deepStrictEqual(hue.people.sort(), ['A', 'B']);
  assert.equal(pts.find((p) => p.name === 'Củ Chi').label, '?');
});

test('opacity runs from the oldest year (0.35) to the latest (1), in year order; undated at the faintest', async () => {
  const m = await mod('migration.js');
  const pts = m.yearPoints([
    { at: HUE, name: 'Huế', year: 1990 }, { at: CUCHI, name: 'Củ Chi', year: 1950 }, { at: at(12, 108), name: 'Đà Lạt', year: 1970 },
    { at: at(11, 107), name: 'Không rõ', year: null },
  ]);
  const op = (n) => pts.find((p) => p.name === n).op;
  assert.ok(Math.abs(op('Củ Chi') - 0.35) < 1e-9, 'oldest is faint but visible');
  assert.ok(Math.abs(op('Huế') - 1) < 1e-9, 'latest is strong');
  assert.ok(op('Củ Chi') < op('Đà Lạt') && op('Đà Lạt') < op('Huế'), 'ordered by year');
  assert.ok(Math.abs(op('Không rõ') - 0.35) < 1e-9, 'undated is at the faintest level');
});

test('the overseas places are listed in text, oldest first; none when all are in Vietnam', async () => {
  const m = await mod('migration.js');
  const pts = m.yearPoints([{ at: MY, name: 'Mỹ', year: 1990 }, { at: PHAP, name: 'Pháp', year: 1975 }, { at: HUE, name: 'Huế', year: 1960 }]);
  assert.equal(m.overseasText(pts), 'Ngoài nước: Pháp (1975), Mỹ (1990)');
  assert.equal(m.overseasText(m.yearPoints([{ at: HUE, name: 'Huế', year: 1960 }])), '');
});

test('the map layer: year dots only (overseas is text), labelled with the year, faded by age', async () => {
  const y = await mod('yearmap.js');
  const pts = (await mod('migration.js')).yearPoints([
    { at: HUE, name: 'Huế', year: 1960 }, { at: CUCHI, name: 'Củ Chi', year: 1950 }, { at: MY, name: 'Mỹ', year: 1990 },
  ]);
  const f = y.yearFeatures(pts);
  assert.deepStrictEqual(f.features.map((x) => x.properties.lbl).sort(), ['1950', '1960'], 'Mỹ is overseas, not on the map');
  const ops = Object.fromEntries(f.features.map((x) => [x.properties.lbl, x.properties.op]));
  assert.ok(ops['1950'] < ops['1960'], 'faded by age');
});

test('the sea and island names are an overlay in Vietnamese; the style is the app\'s own', async () => {
  const y = await mod('yearmap.js');
  const names = y.overlayFeatures().features.map((f) => f.properties.name);
  assert.deepStrictEqual(names, ['Quần đảo Hoàng Sa', 'Quần đảo Trường Sa', 'Biển Đông']);
  assert.ok(!/South China Sea/i.test(JSON.stringify(y.OVERLAY_NAMES)), 'never the English name');
  assert.equal(y.styleUrl(false), 'https://tiles.openfreemap.org/styles/positron', 'the app style');
  assert.equal(y.styleUrl(true), 'https://tiles.openfreemap.org/styles/dark');
});

test('the Hành trình frame: the family\'s places plus a margin, at least 1° across; overseas places are not the frame', async () => {
  const y = await mod('yearmap.js');
  const b = y.placesBounds([{ lat: 10.97, lon: 106.49 }, { lat: 16.46, lon: 107.59 }], { pad: 0.08, minSpan: 1 });
  assert.ok(Math.abs((b[1][0] - b[0][0]) - 1.1 * 1.16) < 1e-9, 'the places plus 8 % on each side');
  assert.ok(b[0][0] < 106.49 && b[1][0] > 107.59, 'the places are inside');
  const one = y.placesBounds([{ lat: 10.8, lon: 106.7 }], { pad: 0.08, minSpan: 1 });
  assert.ok(Math.abs((one[1][0] - one[0][0]) - 1) < 1e-9, 'one place is at least 1° across');
  assert.deepStrictEqual(y.placesBounds([{ lat: 10, lon: 100, overseas: true }]), y.VN_EXTENT, 'no place in Vietnam: the whole of Vietnam');
});

test('Bản đồ (book): people per country, a person once per country, Vietnam first, then by people', async () => {
  const b = await mod('bookplan.js');
  const { rows, people } = b.countsByCountry([
    { id: 'a', data: { place: 'Huế', birth_place: 'Mỹ' } }, // VN and US
    { id: 'b', data: { place: 'Củ Chi' } },
    { id: 'c', data: { place: 'Huế → Mỹ' } }, // a stop in the US: last segment decides
    { id: 'd', data: { place: 'Chưa rõ' } }, // no gazetteer place: not counted
  ]);
  assert.deepStrictEqual(rows, [{ code: 'VN', name: 'Việt Nam', people: 2 }, { code: 'US', name: 'Hoa Kỳ', people: 2 }]);
  assert.equal(people, 3, 'the distinct people located: a, b, c');
});

test('Bản đồ (book) is a registry section: one entry, fixed page with the country rows, none without a place', async () => {
  const b = await mod('bookplan.js');
  const sec = b.SECTIONS.find((s) => s.id === 'map');
  assert.ok(sec, 'the registry has the map section');
  const pages = sec.render({ people: [{ id: 'a', data: { place: 'Mỹ' } }] });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].kind, 'map');
  assert.equal(pages[0].countries[0].code, 'US');
  assert.deepStrictEqual(sec.render({ people: [{ id: 'z', data: { place: '' } }] }), []);
  assert.ok(b.SECTIONS.findIndex((s) => s.id === 'map') < b.SECTIONS.findIndex((s) => s.id === 'toc') + 1, 'printed after the cover pages');
});
