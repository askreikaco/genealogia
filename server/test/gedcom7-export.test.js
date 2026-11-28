// GEDCOM 7.0 export (writeGedcom, default) and its round trip through readGedcom. No database.
// 5.5.1 output is a byte-for-byte snapshot of the export before 7.0 existed (fixtures/gedcom-rich-551.ged).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const G = require('../gedcom');
const FX = require('./fixtures/gedcom-rich');
let R; let F;
test.before(async () => {
  R = await import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', 'events.js')).href);
  F = await import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', 'fuzzy.js')).href);
});
const data = () => ({ family: FX.FAMILY, persons: FX.persons, events: FX.events, pc: FX.pc, cp: FX.cp, stories: FX.stories, sources: FX.sources, now: FX.NOW });
const SNAP = path.join(__dirname, 'fixtures', 'gedcom-rich-551.ged');
let t70; let doc70;
test('write 7.0 once', () => {
  t70 = G.writeGedcom(R, data());
  doc70 = G.readGedcom(R, t70);
  assert.ok(t70.length > 0);
});

// ---- 5.5.1: unchanged ----
test('5.5.1 export is the same bytes as before 7.0 (snapshot)', () => {
  assert.equal(G.writeGedcom(R, data(), { version: '5.5.1' }), fs.readFileSync(SNAP, 'utf8'));
});
test('buildExport without a version still writes 5.5.1 (the snapshot)', () => {
  assert.equal(G.buildExport({ R, ...data() }), fs.readFileSync(SNAP, 'utf8'));
});

// ---- 7.0 layout ----
test('7.0 header: VERS 7.0, no CHAR, no FORM', () => {
  assert.match(t70, /^0 HEAD\n1 SOUR GENEALOGIA\n2 VERS 1\.0\n1 GEDC\n2 VERS 7\.0\n/);
  assert.ok(!/^1 CHAR /m.test(t70), 'CHAR is not in 7.0');
  const header = t70.slice(0, t70.indexOf('\n0 '));
  assert.ok(!/ FORM /.test(header), 'FORM (5.5.1 header) is not in the 7.0 header');
});
test('7.0 output has no CONC line (CONT only)', () => {
  assert.ok(!/^\d+ CONC /m.test(t70));
});
test('7.0 output: every _TAG is declared in SCHMA with its URI', () => {
  const used = new Set();
  for (const l of t70.split('\n')) { const m = /^\d+ (?:@[^@\s]+@ )?(_[A-Za-z0-9_]+)/.exec(l); if (m) used.add(m[1]); }
  const declared = new Set([...t70.matchAll(/^2 TAG (_[A-Za-z0-9_]+) (\S+)$/gm)].map((m) => m[1]));
  assert.ok(used.size >= 6, `custom tags used: ${[...used]}`);
  for (const t of used) assert.ok(declared.has(t), `${t} is not declared in SCHMA`);
  assert.ok(/^2 TAG _KIND urn:genealogia:gedcom-ext\/_KIND$/m.test(t70));
});
test('7.0 output: a text value that starts with "@" is written with the "@" doubled', () => {
  assert.ok(t70.includes('\n1 NOTE @@Ghi chú bắt đầu bằng @\n'), 'person note');
  assert.ok(t70.includes('\n2 CONT @@@ đầu dòng\n'), 'story body');
  assert.ok(t70.includes('\n1 HUSB @P1@\n'), 'pointers are not doubled');
});
test('7.0 output: no line is longer than the text it holds (no CONC splitting)', () => {
  const longest = Math.max(...t70.split('\n').map((l) => l.length));
  assert.ok(longest < 400, `longest line ${longest}`);
});

// ---- round trip: write 7.0, read it back ----
test('7.0 round trip: the reader gives back the people, families, stories and sources', () => {
  assert.equal(doc70.version, '7.0');
  assert.deepEqual(doc70.warnings, []);
  assert.equal(doc70.unknownTags, 0);
  assert.equal(doc70.persons.length, FX.persons.length);
  assert.equal(doc70.families.length, G.buildExport({ R, ...data(), version: '5.5.1' }).match(/^0 @F\d+@ FAM$/gm).length);
  const p1 = doc70.persons.find((p) => p.xref === 'P1');
  assert.equal(p1.name, 'Dương Văn Ất');
  assert.equal(p1.alias, 'Ất Cụ');
  assert.equal(p1.storyList.length, 1);
  assert.equal(p1.storyList[0].title, 'Chuyện làm ruộng');
  assert.equal(p1.storyList[0].body, 'Dòng 1\nDòng 2, có dấu @ giữa câu');
  const p2 = doc70.persons.find((p) => p.xref === 'P2');
  assert.equal(p2.storyList[0].kind, 'tom_tat');
  assert.equal(p2.storyList[0].body, '@@ đầu dòng');
  assert.equal(doc70.persons.find((p) => p.xref === 'P3').note[0], '@Ghi chú bắt đầu bằng @');
  const f1 = doc70.families.find((f) => f.xref === 'F1');
  assert.deepEqual([f1.kind, f1.ordA, f1.ordB, f1.chil], ['cuoi', 1, 1, ['P4']]);
  assert.equal(doc70.families.find((f) => f.xref === 'F3').private, true);
  assert.equal(doc70.sources.length, 4);
  const s1 = doc70.sources.find((s) => s.xref === 'S1');
  assert.deepEqual([s1.title, s1.author, s1.year, s1.kind], ['Gia phả 2021', 'Dương Văn Tư', 2021, 'gia_pha']);
});

// Expected dated facts from the fixture events: tag (the event's GEDCOM tag), date, calendar and the text as typed.
const expectedFacts = () => FX.events.filter((e) => e.date_kind || e.date_cal).map((e) => ({
  person: e.person_id, tag: R.EVENT_TYPES[e.type]?.gedcom || 'EVEN', kind: e.date_kind, from: e.date_from || null, to: e.date_to || null,
  cal: e.date_cal || '', text: e.date_cal ? e.date_text : '' }));
const factMatches = (p, x) => p.facts.some((f) => f.tag === x.tag && f.date && f.date.kind === x.kind && (f.date.from || null) === x.from
  && (f.date.to || null) === x.to && (f.dateCal || '') === x.cal && (f.dateText || '') === x.text);

test('7.0 round trip: every dated event keeps its date, calendar and text as typed', () => {
  for (const x of expectedFacts()) {
    const p = doc70.persons.find((q) => q.xref === x.person);
    assert.ok(factMatches(p, x), `${x.person} ${x.tag} ${x.kind} ${x.cal} "${x.text}" not read back`);
  }
});
for (const [cal, sample] of [['vn-lunar', 'E2'], ['cn-lunar', 'E4'], ['japanese', 'E7'], ['islamic-umalqura', 'E8'], ['hebrew', 'E10'], ['text', 'E9']]) {
  test(`7.0 round trip: calendar ${cal} (${sample}) comes back as ${cal}`, () => {
    const e = FX.events.find((x) => x.id === sample);
    assert.equal(e.date_cal, cal);
    const x = expectedFacts().find((y) => y.person === e.person_id && y.text === e.date_text && y.cal === cal);
    assert.ok(x, 'fixture fact');
    assert.ok(factMatches(doc70.persons.find((q) => q.xref === e.person_id), x), `${cal} read back`);
  });
}
test('7.0 round trip: a person birth in a lunar calendar keeps birth_text on the fact (PHRASE "15/4/1905 ÂL")', () => {
  const birth = doc70.persons.find((p) => p.xref === 'P2').facts.find((f) => f.tag === 'BIRT');
  assert.deepEqual([birth.date.kind, birth.date.from, birth.dateCal, birth.dateText], ['exact', '1905-03-05', 'vn-lunar', '15/4/1905']);
});
test('7.0 round trip: approximate dates (ABT, BEF, BET) and a date with no day keep their kind', () => {
  const kinds = doc70.persons.flatMap((p) => p.facts).map((f) => f.date && f.date.kind).filter(Boolean);
  for (const k of ['about', 'before', 'between']) assert.ok(kinds.includes(k), k);
  const marr = doc70.persons.find((p) => p.xref === 'P1').facts.find((f) => f.tag === 'MARR');
  assert.deepEqual([marr.date.kind, marr.date.from], ['about', '1900']);
});

test('7.0 import plan: a read 7.0 event keeps its calendar (date_cal and date_text as typed)', () => {
  const plan = G.planImport(doc70, { R, F: F, persons: [], events: [], stories: [], pc: [], cp: [], relMode: 'table', newId: (x) => 'N' + x });
  const all = plan.persons.flatMap((p) => p.events);
  const ev = all.find((e) => e.date_cal === 'japanese');
  assert.ok(ev, 'a japanese event is planned');
  assert.equal(ev.date_text, 'Showa 35/6/30');
  assert.equal(ev.type, 'khac');
  assert.ok(all.some((e) => e.date_cal === 'vn-lunar' && e.date_text === '15/8/1950'), 'a vn-lunar event is planned');
});
