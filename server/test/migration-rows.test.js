// Year rows (places-routes.js yearRowsOf): the map's Theo năm and the book's Bản đồ read these rows, so a living person's
// places and events go only to members, a branch sees only its own scope, and only the birth, residence, death and burial
// places are sent. Fake pool, no database.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { yearRowsOf } = require('../places-routes');

const PERSONS = [
  { id: 'A1', data: { name: 'A', born: '1950', birth_place: 'Củ Chi', burial: 'Củ Chi', died: '2000' } },
  { id: 'L1', data: { name: 'Người đang sống', born: '1990', birth_place: 'Huế', living: 'living' } },
  { id: 'X1', data: { name: 'Ngoài phạm vi', born: '1960', birth_place: 'Mỹ' } },
];
const EVENTS = [
  { person_id: 'A1', type: 'chuyen_nha', place: 'Huế', date_from: '1975', date_text: '' },
  { person_id: 'A1', type: 'hoc', place: 'Đà Lạt', date_from: '1968', date_text: '' }, // not a year type
  { person_id: 'L1', type: 'chuyen_nha', place: 'Mỹ', date_from: '2010', date_text: '' },
  { person_id: 'X1', type: 'mat', place: 'Mỹ', date_from: '', date_text: 'khoảng 1999' },
];
// the events query is the only one that filters by type; the fake honours that, as the SQL does
const pool = { query: async (sql, params) => {
  if (/from persons/.test(sql)) return { rows: PERSONS.map((p) => ({ id: p.id, data: p.data })) };
  const types = params && params[1];
  return { rows: EVENTS.filter((e) => !types || types.includes(e.type)) };
} };
const seeLife = async (data, member) => !data.living || member;

test('guests get the deceased and public people only: no living person, no event of one', async () => {
  const rows = await yearRowsOf(pool, 'duong', null, false, seeLife);
  const ids = new Set(rows.map((r) => r.person_id));
  assert.ok(ids.has('A1') && ids.has('X1'));
  assert.ok(!ids.has('L1'), 'a living person is hidden from guests');
});

test('members see the living person too', async () => {
  const rows = await yearRowsOf(pool, 'duong', null, true, seeLife);
  assert.ok(rows.some((r) => r.person_id === 'L1' && r.place === 'Huế' && r.year === 1990));
  assert.ok(rows.some((r) => r.person_id === 'L1' && r.place === 'Mỹ' && r.year === 2010));
});

test('a branch scope keeps only its own people', async () => {
  const rows = await yearRowsOf(pool, 'duong', ['A1'], true, seeLife);
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.person_id === 'A1'));
});

test('a row is a place with its year (a number, or null when undated); only the four place types are sent', async () => {
  const rows = await yearRowsOf(pool, 'duong', null, false, seeLife);
  const birth = rows.find((r) => r.person_id === 'A1' && r.place === 'Củ Chi' && r.year === 1950);
  assert.ok(birth, 'birth place with the birth year');
  assert.ok(rows.some((r) => r.place === 'Huế' && r.year === 1975), 'residence event');
  assert.ok(!rows.some((r) => r.place === 'Đà Lạt'), 'a non-place event type is not sent');
  assert.ok(rows.some((r) => r.person_id === 'X1' && r.year === 1999), 'a year from text');
  assert.ok(rows.every((r) => r.place && Object.keys(r).sort().join() === 'person_id,place,year'));
});
