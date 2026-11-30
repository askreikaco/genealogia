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
module.exports = { SUBJECT, PERSONS, REL, PERSONS_NO_MOTHER_LINE, NO_MOTHER_LINE };
