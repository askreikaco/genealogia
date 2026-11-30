'use strict';
// The Tổ tiên fixture for tothien-root.test.js and tothien-mother.test.js (mocked API, no database). The subject SUB (đời 8)
// has a father line of seven generations: TF1 (father) ... TF7 = Thủy tổ (đời 1). TW_k is the mother of TF_k (k = 1..5) and
// TW0 the subject's mother. TW3 (Võ Thị Tư, "Bà kỵ") has a father, TV1, whose father TV2 is the root of her line, so she
// gets a ghost row "Họ Võ · 2 đời". Parent rows are the parent_child table (rel), as the server backfill makes them.
const { P } = require('./_form-mock');
const SUBJECT = 'TT801';
const FATHERS = ['Dương Văn Nhất', 'Dương Văn Nhì', 'Dương Văn Tam', 'Dương Văn Tứ', 'Dương Văn Ngũ', 'Dương Văn Lục', 'Dương Văn Thất'];
const WIVES = ['Võ Thị Một', 'Võ Thị Nhì', 'Võ Thị Ba', 'Võ Thị Tư', 'Võ Thị Năm', 'Võ Thị Sáu'];
const PERSONS = [P(SUBJECT, { name: 'Dương Thị Hậu', sex: 'f', gen: 8, parent: 'TF1', order: 1 })];
FATHERS.forEach((n, i) => PERSONS.push(P('TF' + (i + 1), { name: n, sex: 'm', gen: 7 - i, parent: i < 6 ? 'TF' + (i + 2) : undefined, order: 1 })));
WIVES.forEach((n, k) => PERSONS.push(P('TW' + k, { name: n, sex: 'f', gen: 7 - k, spouse_of: 'TF' + (k + 1) })));
PERSONS.push(P('TV1', { name: 'Võ Văn Chín', sex: 'm', gen: 3, parent: 'TV2', order: 1 }), P('TV2', { name: 'Võ Văn Mười', sex: 'm', gen: 2 }));
const pc = (id, parent, child, birth_order = 1) => ({ id, parent_id: parent, child_id: child, kind: 'ruot', birth_order, private: false });
const PC = [pc(2, 'TF1', SUBJECT), pc(1, 'TW0', SUBJECT, 2)]; // the father first (birth order 1), the mother second, as the backfill writes them
FATHERS.forEach((n, i) => { if (i < 6) PC.push(pc(10 + i, 'TF' + (i + 2), 'TF' + (i + 1))); });
for (let k = 1; k <= 5; k++) PC.push(pc(20 + k, 'TW' + k, 'TF' + k, 2));
PC.push(pc(30, 'TV1', 'TW3'), pc(31, 'TV2', 'TV1'));
const REL = { source: 'table', couple: [], parent_child: PC };
// The same family without Bà kỵ's father line (TV1, TV2): the tree has no ghost row, so the fold and the root are the only folds.
const NO_MOTHER_LINE = { source: 'table', couple: [], parent_child: PC.filter((r) => !/^TV/.test(r.parent_id) && !/^TV/.test(r.child_id)) };
const PERSONS_NO_MOTHER_LINE = PERSONS.filter((x) => !/^TV/.test(x.id));
// The lineage fixture (tothien-lineage.test.js): the subject LS (đời 7) and the father line above him, LF6 (đời 6, cha) up to
// LF1 (đời 1, the root of the tree). Every father has a wife (spouse_of: the "Vợ …" row under his card). The clan's meta
// (CLANS: the trees and countries of Họ Dương) gives the national card "Họ Dương · Việt Nam" and the global card "Họ Dương".
const LINE_NAMES = ['Dương Văn Sáu', 'Dương Văn Năm', 'Dương Văn Bốn', 'Dương Văn Ba', 'Dương Văn Hai', 'Dương Văn Nhất'];
const LINE_WIVES = ['Lê Thị Mười', 'Hồ Thị Chín', 'Phan Thị Tám', 'Đinh Thị Bảy', 'Võ Thị Sáu', 'Trần Thị Năm'];
const LINE_SUBJECT = 'LS';
const LINE_PERSONS = [P(LINE_SUBJECT, { name: 'Dương Văn Bảy', sex: 'm', gen: 7, parent: 'LF6', born: '1975' })];
LINE_NAMES.forEach((n, i) => {
  const gen = 6 - i;
  LINE_PERSONS.push(P('LF' + gen, { name: n, sex: 'm', gen, parent: gen > 1 ? 'LF' + (gen - 1) : undefined, born: String(1975 - (7 - gen) * 28) }));
  LINE_PERSONS.push(P('LW' + gen, { name: LINE_WIVES[i], sex: 'f', spouse_of: 'LF' + gen, spouse_n: 1 }));
});
const lpc = (id, parent, child) => ({ id, parent_id: parent, child_id: child, kind: 'ruot', birth_order: 1, private: false });
const LINE_PC = [lpc(1, 'LF6', LINE_SUBJECT)];
for (let g = 6; g > 1; g--) LINE_PC.push(lpc(10 + g, 'LF' + (g - 1), 'LF' + g));
const LINE_REL = { source: 'table', couple: [], parent_child: LINE_PC };
// The same line with the cụ (đời 4, the nearest-but-one generation) private: no name, no sex, a gray year bar
// (the server keeps a private person's sex: the father line needs it; the card shows no colour for him)
const linePrivate = (hid) => LINE_PERSONS.map((x) => (x.id === hid ? P(hid, { hidden_living: true, sex: 'm', gen: x.data.gen, parent: x.data.parent }) : x));
const CLANS = { kpis: { trees: 3 }, han: '楊', countries: [{ code: 'VN', trees: 2 }] };
// a 3-generation line: LS3 (đời 3) -> LF2 (đời 2, cha) -> LF1 (đời 1, the root): no toggle, no duplicates
const SHORT_PERSONS = [
  P('LS3', { name: 'Dương Văn Ba Đích', sex: 'm', gen: 3, parent: 'LF2', born: '1950' }),
  P('LF2', { name: 'Dương Văn Hai', sex: 'm', gen: 2, parent: 'LF1', born: '1920' }),
  P('LF1', { name: 'Dương Văn Nhất', sex: 'm', gen: 1, born: '1890' }),
];
const SHORT_REL = { source: 'table', couple: [], parent_child: [lpc(1, 'LF2', 'LS3'), lpc(2, 'LF1', 'LF2')] };
module.exports = { SUBJECT, PERSONS, REL, PERSONS_NO_MOTHER_LINE, NO_MOTHER_LINE, LINE_SUBJECT, LINE_PERSONS, LINE_REL, linePrivate, CLANS, SHORT_PERSONS, SHORT_REL };
