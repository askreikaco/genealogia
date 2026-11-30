// The map's year view (web/js/migration.js points, web/js/yearmap.js layers and overlay names). Pure functions only: the
// browser parts (the map itself) are checked in the e2e tests.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');

const mod = (f) => import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', f)).href);
const at = (lat, lon, key) => ({ lat, lon, key: key || `${lat},${lon}` });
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

test('a single dated year is fully strong', async () => {
  const m = await mod('migration.js');
  assert.equal(m.yearPoints([{ at: HUE, name: 'Huế', year: 1960 }])[0].op, 1);
});

test('the overseas places are listed in text, oldest first; none when all are in Vietnam', async () => {
  const m = await mod('migration.js');
  const pts = m.yearPoints([{ at: MY, name: 'Mỹ', year: 1990 }, { at: PHAP, name: 'Pháp', year: 1975 }, { at: HUE, name: 'Huế', year: 1960 }]);
  assert.equal(m.overseasText(pts), 'Ngoài nước: Pháp (1975), Mỹ (1990)');
  assert.equal(m.overseasText(m.yearPoints([{ at: HUE, name: 'Huế', year: 1960 }])), '');
});

test('the map layer: year dots only (no overseas), the year as label, or "Huế · 1960" when the name is wanted', async () => {
  const y = await mod('yearmap.js');
  const pts = (await mod('migration.js')).yearPoints([
    { at: HUE, name: 'Huế', year: 1960 }, { at: CUCHI, name: 'Củ Chi', year: 1950 }, { at: CUCHI, name: 'Củ Chi', year: null }, { at: MY, name: 'Mỹ', year: 1990 },
  ]);
  const f = y.yearFeatures(pts);
  assert.deepStrictEqual(f.features.map((x) => x.properties.lbl).sort(), ['1950', '1960'], 'Mỹ is overseas, not on the map');
  const named = y.yearFeatures(pts, { names: true });
  assert.ok(named.features.some((x) => x.properties.lbl === 'Huế · 1960'));
  assert.ok(named.features.some((x) => x.properties.lbl === 'Củ Chi · 1950'));
  const ops = Object.fromEntries(f.features.map((x) => [x.properties.lbl, x.properties.op]));
  assert.ok(ops['1950'] < ops['1960'], 'faded by age');
});

test('the island and sea names are an overlay: Quần đảo Hoàng Sa, Quần đảo Trường Sa, Biển Đông, in view of the frame', async () => {
  const y = await mod('yearmap.js');
  const names = y.overlayFeatures().features.map((f) => f.properties.name);
  assert.deepStrictEqual(names, ['Quần đảo Hoàng Sa', 'Quần đảo Trường Sa', 'Biển Đông']);
  const b = y.boundsOf([{ lat: 21.0, lon: 105.8, overseas: false }]);
  assert.ok(b[0][1] <= 9.6 && b[1][1] >= 16.5, 'the bounds take the island names in');
  assert.ok(b[0][0] <= 112.0 && b[1][0] >= 114.0, 'and their longitudes');
  assert.ok(!/South China Sea/i.test(JSON.stringify(y.OVERLAY_NAMES)), 'never the English name');
  assert.equal(y.styleUrl(false), 'https://tiles.openfreemap.org/styles/positron', 'the app style');
  assert.equal(y.styleUrl(true), 'https://tiles.openfreemap.org/styles/dark');
});

test('the print style: outlines and names only, every colour gray (no colour layers), the same source', async () => {
  const y = await mod('yearmap.js');
  const base = { version: 8, sources: { openmaptiles: { type: 'vector', url: 'x' } }, glyphs: 'g', layers: [
    { id: 'background', type: 'background', paint: { 'background-color': 'rgb(242, 239, 233)' } },
    { id: 'landcover_wood', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover', paint: { 'fill-color': 'rgb(200, 230, 200)' } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': 'rgb(170, 210, 240)' } },
    { id: 'road_primary', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': 'rgb(255, 255, 255)' } },
    { id: 'boundary_2', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary', paint: { 'line-color': 'rgb(150, 150, 150)' } },
    { id: 'label_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name}', 'text-font': ['f'], 'text-size': 14 }, paint: { 'text-color': 'rgb(40, 40, 40)' } },
    { id: 'label_country_1', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name}', 'text-size': 12 }, paint: { 'text-color': 'rgb(40, 40, 40)' } },
    { id: 'label_village', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': '{name}' } },
    { id: 'poi_bus', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', layout: { 'text-field': '{name}' } },
  ] };
  const p = y.printStyle(base);
  assert.deepStrictEqual(p.layers.map((l) => l.id), ['background', 'water', 'boundary_2'], 'no base-map text layer');
  assert.ok(!p.layers.some((l) => l.type === 'symbol'), 'no base symbol (text) at all');
  // every colour in the style (an expression's literals included) is a gray
  const colours = (v) => (Array.isArray(v) ? v.flatMap(colours) : typeof v === 'string' && /^rgba?\(/.test(v) ? [v] : []);
  for (const l of p.layers) for (const [k, v] of Object.entries(l.paint || {})) {
    if (!/color/.test(k)) continue;
    for (const c of colours(v)) {
      const m = c.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
      assert.ok(m && m[1] === m[2] && m[2] === m[3], `${l.id} ${k} is not gray: ${c}`);
    }
  }
  assert.ok(p.layers.find((l) => l.id === 'boundary_2').paint['line-dasharray'], 'the borders are dashed');
  assert.ok(JSON.stringify(p.layers.find((l) => l.id === 'boundary_2').filter).includes('admin_level'), 'country borders only (admin_level 2)');
  assert.deepStrictEqual(p.sources, base.sources, 'the same vector source');
});

test('the book dots: black, three sizes by the people at a place (1-2 small, 3-9 medium, 10 or more large); "Huế · 12 người"', async () => {
  const y = await mod('yearmap.js');
  const f = y.countFeatures([{ lat: 16.46, lon: 107.59, name: 'Huế', count: 12 }, { lat: 10.97, lon: 106.49, name: 'Củ Chi', count: 4 }, { lat: 10.78, lon: 106.70, name: 'Sài Gòn', count: 1 }, { lat: 39.8, lon: -98.6, name: 'Mỹ', count: 3, overseas: true }]);
  const img = Object.fromEntries(f.features.map((x) => [x.properties.lbl, x.properties.img]));
  assert.deepStrictEqual(img, { 'Huế · 12 người': 'cnt-L', 'Củ Chi · 4 người': 'cnt-M', 'Sài Gòn · 1 người': 'cnt-S' }, 'the sizes follow the count; Mỹ is overseas, not on the map');
  assert.ok(y.DOT_R.S < y.DOT_R.M && y.DOT_R.M < y.DOT_R.L, 'the three sizes grow');
});

test('the Vietnam cut: Huế, Đà Nẵng, Hồ Chí Minh, Hải Phòng, Nha Trang inside; Nam Ninh, Hồng Kông, Hải Nam, Vientiane, Phnôm Pênh, Bangkok outside', async () => {
  const y = await mod('yearmap.js');
  const ring = y.VN_POLY.coordinates[0];
  const inside = (lon, lat) => { // ray casting
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  for (const [name, lon, lat] of [['Huế', 107.6, 16.46], ['Đà Nẵng', 108.2, 16.05], ['TP Hồ Chí Minh', 106.7, 10.8], ['Hải Phòng', 106.7, 20.86], ['Nha Trang', 109.2, 12.24], ['Hà Nội', 105.85, 21.03], ['Cần Thơ', 105.78, 10.03], ['Sơn La', 104.0, 21.3], ['Hà Tĩnh', 105.9, 18.3]]) {
    assert.ok(inside(lon, lat), `${name} is in Vietnam`);
  }
  for (const [name, lon, lat] of [['Nam Ninh', 108.37, 22.82], ['Hồng Kông', 114.17, 22.3], ['Hải Nam', 109.5, 19.2], ['Vientiane', 102.6, 17.97], ['Khammouane', 104.8, 17.4], ['Borikhamxay', 104.15, 18.58], ['Phong Sa Lỳ', 102.28, 21.68], ['Phnôm Pênh', 104.9, 11.56], ['Bangkok', 100.5, 13.75]]) {
    assert.ok(!inside(lon, lat), `${name} is not in Vietnam`);
  }
});

test('the book groups the places within about 25 km into one dot: the people add up, a line per place, the larger count first', async () => {
  const y = await mod('yearmap.js');
  const groups = y.groupNearby([
    { at: null, lat: 10.97, lon: 106.49, name: 'Củ Chi', count: 1 }, { lat: 10.78, lon: 106.70, name: 'Sài Gòn', count: 2 },
    { lat: 16.46, lon: 107.59, name: 'Huế', count: 2 }, { lat: 39.8, lon: -98.6, name: 'Mỹ', count: 1, overseas: true },
  ]);
  assert.equal(groups.length, 2, 'Củ Chi and Sài Gòn are one dot; Huế is apart; Mỹ is overseas');
  const g = groups.find((x) => x.lines.length === 2);
  assert.equal(g.count, 3, 'the people add up');
  assert.deepStrictEqual(g.lines.map((l) => l.name), ['Sài Gòn', 'Củ Chi'], 'the larger count first');
  const lbl = y.countFeatures(groups).features.find((x) => x.properties.lbl.includes('Củ Chi')).properties;
  assert.equal(lbl.lbl, 'Sài Gòn · 2 người\nCủ Chi · 1 người', 'the grouped label, a line per place');
  assert.equal(lbl.img, 'cnt-M', 'three people: a medium dot');
});

test('the main frame is the family\'s places plus a margin of 8 % and at least 1° across; a point is held by a box', async () => {
  const y = await mod('yearmap.js');
  const pts = [{ lat: 10.97, lon: 106.49 }, { lat: 16.46, lon: 107.59 }];
  const b = y.placesBounds(pts, { pad: 0.08, minSpan: 1 });
  const lonSpan = b[1][0] - b[0][0]; const latSpan = b[1][1] - b[0][1];
  assert.ok(Math.abs(lonSpan - 1.1 * 1.16) < 1e-9 && latSpan > 5.4, 'the places plus 8 % on each side');
  assert.ok(b[0][0] < 106.49 && b[1][0] > 107.59, 'the places are inside');
  assert.ok(!y.boxHolds(b, 112.0, 16.5), 'the island groups are outside the main frame');
  const one = y.placesBounds([{ lat: 10.8, lon: 106.7 }], { pad: 0.08, minSpan: 1 });
  assert.ok(Math.abs((one[1][0] - one[0][0]) - 1) < 1e-9 && Math.abs((one[1][1] - one[0][1]) - 1) < 1e-9, 'one place is at least 1° across');
  assert.equal(y.placesBounds([{ lat: 10, lon: 100, overseas: true }]), null, 'overseas places are not the frame');
});
