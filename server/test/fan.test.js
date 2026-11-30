// Unit tests for the fan chart geometry (web/js/fan-geom.js): the ancestor slots per generation, the angles per ring (the
// paternal side on the left), the parent split by sex, the label fitting, and the redaction of a private person in the markup.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');

let lib = null;
const geom = async () => lib || (lib = await import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', 'fan-geom.js')).href));

// Four generations of a made-up line: C (the centre), father F, mother M, and their parents.
const PAIRS = { C: ['F', 'M'], F: ['FF', 'FM'], M: ['MF', 'MM'], FF: ['FFF', 'FFM'] };
const SEX = { C: 'm', F: 'm', M: 'f', FF: 'm', FM: 'f', MF: 'm', MM: 'f', FFF: 'm', FFM: 'f' };
// pairOf(id) -> { father, mother } for the made-up line (parentPair from fan-geom.js, sex decides the sides)
const pairOfLine = async () => { const { parentPair } = await geom(); return (id) => parentPair(PAIRS[id] || [], (x) => SEX[x] || ''); };

test('parentPair puts the man on the father side and the woman on the mother side, whatever the order', async () => {
  const { parentPair } = await geom();
  const sex = (x) => SEX[x] || '';
  assert.deepEqual(parentPair(['M', 'F'], sex), { father: 'F', mother: 'M' });
  assert.deepEqual(parentPair(['F', 'M'], sex), { father: 'F', mother: 'M' });
  assert.deepEqual(parentPair(['M'], sex), { father: null, mother: 'M' }, 'a mother alone is on the mother side');
  assert.deepEqual(parentPair([], sex), { father: null, mother: null });
  assert.deepEqual(parentPair(['X', 'Y'], () => ''), { father: 'X', mother: 'Y' }, 'no sex recorded: the order given');
  assert.deepEqual(parentPair([null, 'F'], sex), { father: 'F', mother: null }, 'empty ids are skipped');
});

test('fanSlots: ring g holds 2^g cells, the father of (g, j) is (g+1, 2j) and the mother (g+1, 2j+1)', async () => {
  const { fanSlots } = await geom();
  const cells = fanSlots(await pairOfLine(), 'C', 3);
  const at = (g, j) => cells.find((c) => c.gen === g && c.j === j);
  for (let g = 0; g <= 3; g++) assert.strictEqual(cells.filter((c) => c.gen === g).length, 2 ** g, `ring ${g} size`);
  assert.strictEqual(at(0, 0).id, 'C');
  assert.strictEqual(at(1, 0).id, 'F', 'father on the left');
  assert.strictEqual(at(1, 1).id, 'M', 'mother on the right');
  assert.strictEqual(at(2, 0).id, 'FF');
  assert.strictEqual(at(2, 1).id, 'FM');
  assert.strictEqual(at(2, 2).id, 'MF');
  assert.strictEqual(at(2, 3).id, 'MM');
  assert.strictEqual(at(3, 0).id, 'FFF');
  assert.strictEqual(at(3, 1).id, 'FFM');
  assert.strictEqual(at(3, 2).id, null, 'no record: an empty cell');
});

test('cellGeom: each ring spans 180 degrees, the cell arcs are equal, the paternal side is on the left', async () => {
  const { cellGeom } = await geom();
  const deg = (x) => (x * 180) / Math.PI;
  for (let g = 1; g <= 6; g++) {
    const n = 2 ** g;
    let total = 0;
    for (let j = 0; j < n; j++) {
      const c = cellGeom(g, j);
      assert.ok(Math.abs(c.span - Math.PI / n) < 1e-12, `ring ${g} cell ${j} span`);
      total += c.span;
    }
    assert.ok(Math.abs(total - Math.PI) < 1e-9, `ring ${g} sums to a half turn`);
  }
  const father = cellGeom(1, 0); const mother = cellGeom(1, 1);
  assert.ok(deg(father.mid) > 90, `paternal mid ${deg(father.mid)} is on the left (over 90 degrees)`);
  assert.ok(deg(mother.mid) < 90, `maternal mid ${deg(mother.mid)} is on the right (under 90 degrees)`);
  assert.ok(Math.abs(deg(father.mid) - 135) < 1e-9 && Math.abs(deg(mother.mid) - 45) < 1e-9, 'ring 1 halves: 135 and 45 degrees');
  const outer = cellGeom(4, 0);
  assert.ok(outer.r1 > cellGeom(3, 0).r1, 'outer ring is further out');
  assert.ok(outer.r2 - outer.r1 > 0 && outer.r1 > 0, 'a ring has a width');
});

test('cellPath: an annular sector for rings, a half disk for the centre; both are closed', async () => {
  const { cellGeom, cellPath } = await geom();
  const centre = cellPath(cellGeom(0, 0));
  assert.match(centre, /^M-?\d+(\.\d+)? 0A/, 'the centre starts on the baseline, left end');
  assert.match(centre, /Z$/);
  const ring = cellPath(cellGeom(2, 1));
  assert.match(ring, /Z$/);
  assert.equal((ring.match(/A/g) || []).length, 2, 'two arcs: outer and inner');
});

test('fitLines: words kept whole, a long name ends with an ellipsis, a line never exceeds maxChars', async () => {
  const { fitLines } = await geom();
  assert.deepEqual(fitLines('Trần Thị Bích', 20, 2), ['Trần Thị Bích']);
  const two = fitLines('Trần Thị Bích Ngọc Anh', 9, 2);
  assert.equal(two.length, 2);
  assert.ok(two[1].endsWith('…'), `overflow marked: ${JSON.stringify(two)}`);
  for (const l of two) assert.ok(l.length <= 9, `line ${JSON.stringify(l)} fits 9`);
  assert.deepEqual(fitLines('', 9, 2), []);
  const cut = fitLines('Nguyễnverylongsurname', 6, 2);
  assert.ok(cut[0].length <= 6 && cut[0].endsWith('…'), 'a long word is cut');
});

test('cellLabel: the inner ring runs along its arc (tangential), an outer ring runs outward (radial); both upright', async () => {
  const { cellGeom, cellLabel } = await geom();
  const deg = (x) => (x * 180) / Math.PI;
  const inner = cellGeom(1, 0); // the father, mid angle 135 degrees
  const li = cellLabel(inner, { name: 'Dương Văn Cha', years: '1925–1990' });
  assert.ok(Math.abs(li.rot - (90 - deg(inner.mid))) < 1e-9, `tangential: 90 - mid (${li.rot})`);
  const outer = cellGeom(5, 3); // mid angle about 160 degrees, the west half
  const lo = cellLabel(outer, { name: 'Dương Văn Cha', years: '1925–1990' });
  assert.ok(Math.abs(lo.rot - (-deg(outer.mid) + 180)) < 1e-9, `radial, flipped on the west half (${lo.rot})`);
  for (const c of [inner, outer]) {
    const l = cellLabel(c, { name: 'Nguyễn Thị Hồng Nhung', years: '1800–1880' });
    assert.ok(l.lines.length >= 1 && l.lines.length <= 3, 'at most a name (2 lines) and years');
  }
  const centre = cellLabel(cellGeom(0, 0), { name: 'Dương Văn Tổ', years: '' });
  assert.strictEqual(centre.rot, 0, 'the centre is horizontal');
  assert.ok(centre.lines.length >= 1);
});

test('fanMarkup: 31 cells for four rings (6 for three) and the redaction of a private person', async () => {
  const { fanSlots, fanMarkup } = await geom();
  const cells = fanSlots(await pairOfLine(), 'C', 4);
  const info = (id) => (id === 'F'
    ? { cls: 'hid', name: 'Riêng tư', years: '' } // a private person: gray, the private label, no name, no sex colour
    : { cls: SEX[id] === 'f' ? 'f' : 'm', name: 'Người ' + id, years: '1900–1970' });
  const svg = fanMarkup(cells, info, { n: 4, href: (id, g) => `#quat/${id}?n=4&g=${g}` });
  assert.equal((svg.match(/class="fan-seg /g) || []).length, 31, 'every cell is drawn (1 + 2 + 4 + 8 + 16), filled or empty');
  assert.match(svg, /<svg class="fan"/);
  assert.doesNotMatch(svg, /Người F\b/, 'the private person has no name in the markup');
  assert.match(svg, /class="fan-seg hid" data-id="F"/);
  const priv = svg.slice(svg.indexOf('data-id="F"'), svg.indexOf('</g>', svg.indexOf('fan-redact', svg.indexOf('data-id="F"'))) + 4);
  assert.match(priv, /class="fan-redact"/, 'a private cell carries the redaction mark (lock and bar)');
  assert.doesNotMatch(priv, /<text/, 'a private cell has no text');
  assert.doesNotMatch(svg, /class="fan-seg m" data-id="F"/, 'no sex colour on a private person');
  assert.match(svg, /class="fan-seg empty"/, 'an empty ancestor is an outline');
  assert.match(svg, /href="#quat\/M\?n=4&amp;g=1"/, 'a filled cell links to its own fan');
});

test('fanMarkup without href: plain groups, no links (the book)', async () => {
  const { fanSlots, fanMarkup } = await geom();
  const svg = fanMarkup(fanSlots(await pairOfLine(), 'C', 3), (id) => ({ cls: 'm', name: id, years: '' }), { n: 3 });
  assert.doesNotMatch(svg, /<a /);
  assert.match(svg, /<g class="fan-seg m" data-id="C"/);
});

test('fanGens clamps to 3..6 and defaults to 4', async () => {
  const { fanGens } = await geom();
  assert.equal(fanGens(3), 3); assert.equal(fanGens(6), 6);
  assert.equal(fanGens(2), 4); assert.equal(fanGens(9), 4); assert.equal(fanGens('x'), 4);
});

test('curved text: rings whose arc is at least 3 x font size use textPath; narrower outer rings keep radial text', async () => {
  const G = await geom();
  const name = (id) => ({ cls: 'm', name: 'Người ' + id, years: '1900–1970' });
  const cells4 = G.fanSlots(await pairOfLine(), 'C', 4);
  const svg4 = G.fanMarkup(cells4, name, { n: 4 });
  assert.match(svg4, /<textPath href="#fan-1-0-0"/, 'ring 1 is curved');
  assert.match(svg4, /<textPath href="#fan-2-0-0"/, 'ring 2 is curved');
  // n = 6: ring 5 (arc about 38) is narrower than 3 x font size (42): radial, no textPath
  const cells6 = G.fanSlots((id) => ({ father: null, mother: null }), 'C', 6);
  const filled6 = cells6.map((c) => (c.gen === 5 ? { ...c, id: 'X' + c.j } : c));
  const svg6 = G.fanMarkup(filled6, name, { n: 6 });
  assert.doesNotMatch(svg6, /<textPath href="#fan-5-/, 'ring 5 has no curved text');
  assert.match(svg6, /<g class="fan-seg m" data-id="X0" data-gen="5">[\s\S]*?rotate\(/, 'ring 5 uses radial text (rotated)');
  assert.ok(G.CURVE_MIN === 3 * G.FAN.FONT);
});

test('curved text reads left to right everywhere (west half included) and never runs past its arc', async () => {
  const G = await geom();
  const cells = G.fanSlots(() => ({ father: 'A', mother: 'B' }), 'C', 4); // every cell named
  const svg = G.fanMarkup(cells, () => ({ cls: 'm', name: 'Nguyễn Văn Hữu Đức Thắng Lợi', years: '1900–1970' }), { n: 4 });
  const paths = [...svg.matchAll(/<path id="fan-\d-\d+-\d" d="M(-?[\d.]+) (-?[\d.]+)A[^"]*? (-?[\d.]+) (-?[\d.]+)"/g)];
  assert.ok(paths.length > 0, 'curved paths exist');
  for (const m of paths) {
    const x1 = Number(m[1]); const x2 = Number(m[3]);
    assert.ok(x2 > x1, `path runs from left to right (${x1} -> ${x2}), so the text reads left to right`);
  }
  // the budget: a long name is wrapped and ends with an ellipsis, every line fits the innermost arc
  for (const gen of [1, 2, 3]) {
    const c = G.cellGeom(gen, 0);
    const { lines, radii } = G.curvedLines(c, { name: 'Nguyễn Văn Hữu Đức Thắng Lợi Phúc Hậu', years: '1900–1970' });
    assert.ok(lines.length >= 1 && lines.length <= 3, 'at most 3 lines');
    const inner = radii[radii.length - 1];
    const budget = Math.floor((inner * c.span - 6) / (G.FAN.FONT * 0.6));
    for (const l of lines) assert.ok(l.length <= budget, `line ${JSON.stringify(l)} fits ${budget} glyphs on ring ${gen}`);
    assert.ok(lines.some((l) => l.endsWith('…')), 'a long name ends with an ellipsis');
  }
});

test('the centre stays horizontal; a private cell has no text, only the redaction mark', async () => {
  const G = await geom();
  const cells = G.fanSlots(await pairOfLine(), 'C', 4);
  const svg = G.fanMarkup(cells, (id) => (id === 'F' ? { cls: 'hid', name: 'Riêng tư', years: '' } : { cls: 'm', name: 'X ' + id, years: '' }), { n: 4 });
  assert.match(svg, /<g class="fan-seg m" data-id="C" data-gen="0"><title>[^<]*<\/title><path d="M-\d+ 0A[^"]*"\/><text class="fan-t" font-size="14" text-anchor="middle" transform="translate\(0 [-\d.]+\) rotate\(0\)">/, 'centre text horizontal');
  const priv = svg.slice(svg.indexOf('data-id="F"'));
  assert.match(priv, /fan-redact/);
});

test('guide arcs are never painted: they sit in <defs> with no stroke; ring 1 starts exactly at the centre radius', async () => {
  const G = await geom();
  const cells = G.fanSlots(await pairOfLine(), 'C', 4);
  const svg = G.fanMarkup(cells, (id) => ({ cls: 'm', name: 'Người ' + id, years: '1900–1970' }), { n: 4 });
  const defs = svg.match(/<defs>([\s\S]*?)<\/defs>/);
  assert.ok(defs, 'a defs block holds the guide arcs');
  const guides = defs[1].match(/<path [^>]*\/>/g) || [];
  assert.ok(guides.length > 0);
  for (const g of guides) assert.match(g, /fill="none" stroke="none"/, 'guide arc is not painted');
  const body = svg.slice(svg.indexOf('</defs>'));
  assert.doesNotMatch(body, /<path id="fan-/, 'no guide arc is drawn outside defs');
  assert.equal(G.cellGeom(1, 0).r1, G.FAN.R0, 'ring 1 inner radius equals the centre radius');
  assert.equal(G.cellGeom(0, 0).r2, G.FAN.R0, 'centre radius');
  const centreAt = svg.indexOf('data-gen="0"'); const lastRing = svg.lastIndexOf('data-gen="1"');
  assert.ok(centreAt > lastRing, 'the centre is drawn after the rings');
});

test('a gap (empty ancestor under a recorded child) is an action only when the page asks for it', async () => {
  const G = await geom();
  const cells = G.fanSlots(await pairOfLine(), 'C', 4);
  const info = (id) => ({ cls: 'm', name: 'Người ' + id, years: '' });
  const plain = G.fanMarkup(cells, info, { n: 4 });
  assert.doesNotMatch(plain, /data-gap-child/, 'no gap actions without the option');
  const withGap = G.fanMarkup(cells, info, { n: 4, gap: true, gapTitle: 'Chưa có — bấm để thêm' });
  // expected: every empty cell whose child cell (gen-1, j>>1) is recorded
  const byKey = new Map(cells.map((c) => [`${c.gen}:${c.j}`, c]));
  const expected = cells.filter((c) => c.gen >= 1 && !c.id && byKey.get(`${c.gen - 1}:${c.j >> 1}`)?.id);
  assert.ok(expected.length > 0);
  const gaps = withGap.match(/data-gap-child="[^"]+"/g) || [];
  assert.equal(gaps.length, expected.length, 'one gap per empty ancestor under a recorded child');
  assert.match(withGap, /data-gap-child="FM" data-side="f"/, 'FM has no father recorded: a gap, side f');
  assert.match(withGap, /data-gap-child="MF" data-side="m"/, 'MF has no mother recorded: a gap, side m');
  assert.match(withGap, /<path class="fan-plus"/, 'a faint plus glyph');
  assert.match(withGap, /<title>Chưa có — bấm để thêm<\/title>/, 'the gap title');
});
