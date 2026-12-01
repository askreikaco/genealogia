// Unit tests for the book extras (book-extras.js): config compatibility, sources dedupe (no person ids), editors
// (contact only when opted in), external contributors (name only), admin contacts, the QR (SVG, matrix round-trip),
// and the planner's section switches. No database needed.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pathToFileURL } = require('url');
const path = require('path');
const B = require('../book-extras');
const QR = require('qrcode');

const IDS = ['refs', 'huong-dan', 'editors', 'gio'];

test('an old v1 row without schema or version loads and is written back as v1', () => {
  const r = B.parseBookConfig({ sections: { refs: { on: false } }, title: 'Họ X' }, IDS);
  assert.ok(!r.error);
  assert.strictEqual(r.value.version, 1);
  assert.strictEqual(r.value.schema, B.BOOK_SCHEMA);
  assert.deepStrictEqual(r.value.sections, { refs: { on: false } });
  assert.strictEqual(r.value.title, 'Họ X');
});

test('unknown top-level keys, unknown section ids and option keys survive parse -> merge -> parse', () => {
  const stored = { version: 1, zzz: { keep: 1 }, sections: { future_sec: { on: true, opts: { a: 1 } }, refs: { on: false, extra: 'x' } } };
  const once = B.parseBookConfig({ sections: { gio: { on: true } } }, IDS).value;
  const merged = B.mergeBookConfig(stored, once);
  assert.deepStrictEqual(merged.zzz, { keep: 1 });
  assert.deepStrictEqual(merged.sections.future_sec, { on: true, opts: { a: 1 } });
  assert.strictEqual(merged.sections.refs.extra, 'x');
  const again = B.parseBookConfig(merged, IDS);
  assert.deepStrictEqual(again.value.zzz, { keep: 1 });
  assert.deepStrictEqual(again.value.sections.future_sec, { on: true, opts: { a: 1 } });
  assert.deepStrictEqual(again.unknownIds, ['future_sec']);
});

test('a v2 file is read best-effort, never rejected, with the newer_version warning and its version kept', () => {
  const r = B.parseBookConfig({ schema: B.BOOK_SCHEMA, version: 2, title: 5, sections: { refs: { on: false, newopt: 1 } }, newtop: [1] }, IDS);
  assert.ok(!r.error, 'a newer version is not an error');
  assert.ok(r.warnings.includes('newer_version'));
  assert.strictEqual(r.value.version, 2);
  assert.strictEqual(r.value.title, undefined, 'a wrong-typed known field is dropped, not rejected');
  assert.deepStrictEqual(r.value.newtop, [1]);
  assert.strictEqual(r.value.sections.refs.newopt, 1);
});

test('wrong types on known fields are refused (400 on PATCH)', () => {
  assert.match(B.parseBookConfig({ sections: { refs: { on: 'yes' } } }, IDS).error, /sai kiểu/);
  assert.match(B.parseBookConfig({ sections: { refs: { order: 'first' } } }, IDS).error, /sai kiểu/);
  assert.match(B.parseBookConfig({ title: 'x'.repeat(201) }, IDS).error, /sai kiểu/);
  assert.match(B.parseBookConfig({ schema: 'other.schema' }, IDS).error, /không phải cấu hình sách/);
});

test('the total size is capped at about 32 KB', () => {
  const big = { sections: Object.fromEntries(Array.from({ length: 2000 }, (_, i) => ['s' + i, { on: true, opts: { pad: 'x'.repeat(40) } }])) };
  assert.match(B.parseBookConfig(big, IDS).error, /32 KB/);
});

test('renamed section ids are mapped by the alias map', () => {
  const r = B.parseBookConfig({ sections: { old_refs: { on: false } } }, ['refs'], { old_refs: 'refs' });
  assert.deepStrictEqual(r.value.sections, { refs: { on: false } });
});

test('migrations are run on read (the map is the hook for future versions)', () => {
  const m = B.migrateBookConfig({ version: 1, sections: {} });
  assert.strictEqual(m.from, 1); assert.strictEqual(m.newer, false);
  assert.strictEqual(B.migrateBookConfig({ version: 9 }).newer, true);
});

test('sourceRefs dedupes by source id or title+url, numbers in title order, and never returns a person id', () => {
  const src = [{ id: 'D1', title: 'Gia phả 1923', author: 'Ông A', year: 1923, url: '' }];
  const ev = [
    { person_id: 'P-secret-1', sources: [{ source_id: 'D1', title: 'copy' }] },
    { person_id: 'P-secret-2', sources: [{ source_id: 'D1' }, { title: 'Sổ đất', url: 'https://x.example/so' }] },
    { person_id: 'P-secret-3', sources: [{ title: 'sổ ĐẤT', url: 'https://X.example/so' }] },
    { person_id: 'P-secret-4', sources: [{ title: '' }] },
  ];
  const rows = B.sourceRefs(src, ev);
  assert.deepStrictEqual(rows.map((r) => r.n), [1, 2]);
  assert.strictEqual(rows[0].title, 'Gia phả 1923');
  assert.strictEqual(rows[0].uses, 2);
  assert.strictEqual(rows[1].uses, 2, 'the same title and url, different case: one source');
  assert.ok(!JSON.stringify(rows).includes('P-secret'), 'no person id leaves the function');
});

test('editorGroups shows contact only when the member opted in, and counts hidden profiles only', () => {
  const members = [
    { role: 'owner', name: 'Chủ A', email: 'a@x.test', phone: '0900', show_contact: true },
    { role: 'owner', name: 'Chủ B', email: 'b@x.test', show_contact: false },
    { role: 'editor', name: 'Biên C', email: 'c@x.test', show_contact: true, person_hidden: true },
    { role: 'member', first_name: 'Dân', last_name: 'D', email: 'd@x.test', show_contact: true },
  ];
  const full = B.editorGroups(members, { full: true });
  assert.deepStrictEqual(full.groups.lead.map((x) => x.name), ['Chủ A', 'Chủ B']);
  assert.deepStrictEqual(full.groups.lead[0].contact, { email: 'a@x.test', phone: '0900' });
  assert.strictEqual(full.groups.lead[1].contact, undefined, 'not opted in: no contact');
  assert.strictEqual(full.hidden.editor, 1, 'hidden profile: counted only, not named');
  assert.deepStrictEqual(full.groups.member, [{ name: 'Dân D', contact: { email: 'd@x.test' } }]);
  const guest = B.editorGroups(members, { full: false });
  assert.strictEqual(guest.groups.lead.length, 0, 'a guest sees counts only');
  assert.strictEqual(guest.hidden.lead, 2);
});

test('adminContacts lists only opted-in Chủ họ and Quản trị with a contact, and never a hidden profile', () => {
  const list = B.adminContacts([
    { role: 'admin', name: 'Quản B', email: 'q@x.test', show_contact: true },
    { role: 'admin', name: 'Quản C', email: 'c@x.test', show_contact: false },
    { role: 'owner', name: 'Chủ D', email: 'd@x.test', show_contact: true, person_hidden: true },
    { role: 'editor', name: 'Biên E', email: 'e@x.test', show_contact: true },
  ]);
  assert.deepStrictEqual(list, [{ name: 'Quản B', role: 'Quản trị', contact: { email: 'q@x.test' } }]);
});

test('externalNames returns the names the senders gave (name only, deduplicated, never a contact)', () => {
  const names = B.externalNames([{ by_name: ' Nguyễn Văn An ', by_contact: 'an@x.test' }, { by_name: 'nguyễn văn an', by_contact: '090' }, { by_name: '', by_contact: 'z@x.test' }]);
  assert.deepStrictEqual(names, [' Nguyễn Văn An '.trim()]);
  assert.ok(!JSON.stringify(names).includes('@') && !JSON.stringify(names).includes('090'));
});

test('the QR is an SVG: white background, four-module quiet zone, and its dark modules read back to the encoder matrix', async () => {
  const url = 'https://tree.example.test/#/t/3f2a9c1e0b7d';
  const svg = await B.qrSvg(url);
  assert.match(svg, /<rect width="\d+" height="\d+" fill="#ffffff"\/>/, 'a white background rect');
  assert.match(svg, /shape-rendering="crispEdges"/);
  const N = Number(svg.match(/viewBox="0 0 (\d+) /)[1]);
  const qr = QR.create(url, { errorCorrectionLevel: 'M' }).modules;
  assert.strictEqual(N, qr.size + 2 * B.QUIET, 'the viewBox is the matrix plus the quiet zone');
  const d = svg.match(/<path fill="#000000" d="([^"]+)"/)[1];
  const got = Array.from({ length: qr.size }, () => Array(qr.size).fill(0));
  for (const t of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
    const x = Number(t[1]) - B.QUIET; const y = Number(t[2]) - B.QUIET; const len = Number(t[3]);
    for (let i = 0; i < len; i++) got[y][x + i] = 1;
  }
  let dark = 0; let light = 0; let same = true;
  for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) { const v = qr.get(r, c) ? 1 : 0; if (v) dark++; else light++; if (v !== got[r][c]) same = false; }
  assert.ok(dark > 0 && light > 0 && same, 'every module matches the encoder');
});

test('the planner: a section absent from the config takes its registry default; config turns one off and moves one', async () => {
  const L = await import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', 'bookplan.js')).href);
  const ids = (o) => L.sectionsOn(o).map((s) => s.id);
  const base = ids({});
  assert.ok(base.includes('refs') && base.includes('huong-dan') && base.includes('editors'), 'default on');
  assert.ok(!ids({ cfg: { sections: { refs: { on: false } } } }).includes('refs'), 'turned off');
  const moved = ids({ cfg: { sections: { refs: { order: 1 } } } });
  assert.strictEqual(moved[0], 'refs', 'order moves a section first');
  assert.ok(!ids({ hide: ['gio'] }).includes('gio'), 'a reader hide is respected');
  assert.ok(ids({ cfg: { sections: { future_sec: { on: true } } } }).every((x) => L.SECTIONS.some((s) => s.id === x)), 'unknown ids are ignored at render');
});

test('permalinkOf: the permanent link from families.uid (12 hex, no dashes); empty without a uid', () => {
  assert.strictEqual(B.permalinkOf({ uid: '3f2a9c1e-0b7d-4e8f-9a6b-1c2d3e4f5a6b' }, 'https://tree.example.test'), 'https://tree.example.test/#/t/3f2a9c1e0b7d');
  assert.strictEqual(B.permalinkOf({}, 'https://tree.example.test'), '');
});
