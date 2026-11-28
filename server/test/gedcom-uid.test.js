// GEDCOM 7.0 UID (federation F0): every INDI gets its person's uid, every FAM a derived uuid; readGedcom reads both back;
// 5.5.1 has no UID. No database: the uids are made here. The DB side (kept or new uid on apply) is federation-identity.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const path = require('path');
const { pathToFileURL } = require('url');
const G = require('../gedcom');
const FX = require('./fixtures/gedcom-rich');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
let R; let F;
test.before(async () => {
  R = await import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', 'events.js')).href);
  F = await import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', 'fuzzy.js')).href);
});
const FAMILY_UID = crypto.randomUUID();
const uidOfPerson = new Map(FX.persons.map((p) => [p.id, crypto.randomUUID()]));
const data = () => ({
  family: { ...FX.FAMILY, uid: FAMILY_UID },
  persons: FX.persons.map((p) => ({ ...p, uid: uidOfPerson.get(p.id) })),
  events: FX.events, pc: FX.pc, cp: FX.cp, stories: FX.stories, sources: FX.sources, now: FX.NOW,
});

test('7.0: each INDI carries 1 UID with its person uid, and readGedcom reads it back', () => {
  const text = G.writeGedcom(R, data());
  const doc = G.readGedcom(R, text);
  assert.ok(doc.persons.length > 0);
  for (const p of FX.persons) {
    assert.match(text, new RegExp(`0 @${p.id}@ INDI\\n1 UID ${uidOfPerson.get(p.id)}\\n`), `INDI ${p.id} has its UID`);
  }
  for (const p of doc.persons) assert.equal(p.uid, uidOfPerson.get(p.xref), `read back uid of ${p.xref}`);
});

test('7.0: each FAM carries a UID that is a uuid, the same on every write, and read back', () => {
  const a = G.writeGedcom(R, data()); const b = G.writeGedcom(R, data());
  const fams = (t) => [...t.matchAll(/^0 @F\d+@ FAM\n1 UID (\S+)$/gm)].map((m) => m[1]);
  const ua = fams(a); assert.ok(ua.length > 0, 'the fixture has families');
  for (const u of ua) assert.match(u, UUID);
  assert.deepEqual(fams(b), ua, 'stable across writes');
  assert.deepEqual(G.readGedcom(R, a).families.map((f) => f.uid), ua, 'read back in file order');
});

test('7.0: a FAM uid changes when its parents change', () => {
  const pc = FX.pc.map((r) => ({ ...r })); const cp = FX.cp.map((r) => ({ ...r }));
  const before = [...G.writeGedcom(R, data()).matchAll(/^1 UID (\S+)$/gm)].map((m) => m[1]).slice(FX.persons.length);
  const other = { ...data(), persons: data().persons.map((p) => ({ ...p, uid: crypto.randomUUID() })) };
  const after = [...G.writeGedcom(R, { ...other, pc, cp }).matchAll(/^1 UID (\S+)$/gm)].map((m) => m[1]).slice(FX.persons.length);
  assert.equal(before.length, after.length);
  assert.ok(before.some((u, i) => u !== after[i]), 'new person uids give new family uids');
});

test('readGedcom ignores a UID that is not a uuid, and accepts the uuid: prefix', () => {
  const text = [
    '0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @A1@ INDI', '1 NAME Nguyễn Văn Ất', '1 UID not-a-uuid',
    '0 @A2@ INDI', '1 NAME Trần Thị Bé', `1 UID uuid:${FAMILY_UID.toUpperCase()}`, '0 TRLR', '',
  ].join('\n');
  const doc = G.readGedcom(R, text);
  assert.equal(doc.persons.find((p) => p.xref === 'A1').uid, '');
  assert.equal(doc.persons.find((p) => p.xref === 'A2').uid, FAMILY_UID);
});

test('planImport carries the uid of each person of the file (the apply step keeps it when free)', () => {
  const text = G.writeGedcom(R, data());
  const plan = G.planImport(G.readGedcom(R, text), { R, F, persons: [], events: [], pc: [], cp: [], relMode: 'table', newId: (x) => 'N' + x.replace(/\W/g, '').slice(0, 12).toLowerCase() || 'N000000' });
  const withUid = plan.persons.filter((p) => p.isNew);
  assert.ok(withUid.length > 0);
  for (const p of withUid) assert.equal(p.uid, uidOfPerson.get(p.xref) || '', `plan uid of ${p.xref}`);
});

test('5.5.1 output has no UID (the old standard has no such tag)', () => {
  const text = G.writeGedcom(R, data(), { version: '5.5.1' });
  assert.equal(/^\d+ UID /m.test(text), false);
});
