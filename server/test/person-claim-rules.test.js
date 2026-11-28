// Profile claims (PR B1) as pure rules (server/claim-rules.js, person-managers.js): "Đây là tôi" only for a living
// person (notice 30 days, for good once granted); "Tôi là con cháu người này" only for a deceased person (notice 90 days,
// a 12-month trial as Người quản lý); sign-in, one open claim and no second claim for a manager; the managers of the
// person vote with the family; a manager row counts only while its trial has not ended. No DB (see the routes tests).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../claim-rules');
const PM = require('../person-managers');

const NOW = Date.UTC(2026, 10, 28);
const DAY = C.DAY;

test('notice: 30 days for a self claim, 90 days for a descendant claim', () => {
  assert.equal(C.personNoticeUntil('self', NOW) - NOW, 30 * DAY);
  assert.equal(C.personNoticeUntil('descendant', NOW) - NOW, 90 * DAY);
  assert.deepStrictEqual(C.PERSON_KINDS, ['self', 'descendant']);
});

test('trial: a self claim has none (for good); a descendant claim is a 12-month trial', () => {
  assert.equal(C.personTrialUntil('self', NOW), null);
  assert.equal(C.personTrialUntil('descendant', NOW) - NOW, 365 * DAY);
});

test('the relation a profile claim stores is implied by its kind', () => {
  assert.equal(C.PERSON_RELATION.self, 'self');
  assert.equal(C.PERSON_RELATION.descendant, 'con_chau');
});

test('living and deceased gates: self only for the living, descendant only for the deceased', () => {
  const base = { signedIn: true, hasOpen: false, alreadyManager: false };
  assert.strictEqual(C.personClaimBlock({ ...base, kind: 'self', dead: false }), null, 'a living person: Đây là tôi');
  assert.match(C.personClaimBlock({ ...base, kind: 'self', dead: true }), /còn sống/, 'a deceased person: not Đây là tôi');
  assert.strictEqual(C.personClaimBlock({ ...base, kind: 'descendant', dead: true }), null, 'a deceased person: con cháu');
  assert.match(C.personClaimBlock({ ...base, kind: 'descendant', dead: false }), /đã khuất/, 'a living person: not con cháu');
  assert.match(C.personClaimBlock({ ...base, kind: 'other', dead: true }), /Chọn/, 'an unknown kind is refused');
});

test('signed in is required; one open claim per person; a manager cannot claim again', () => {
  assert.match(C.personClaimBlock({ kind: 'self', dead: false, signedIn: false }), /Cần đăng nhập/);
  assert.match(C.personClaimBlock({ kind: 'self', dead: false, signedIn: true, hasOpen: true }), /đang chờ/);
  assert.match(C.personClaimBlock({ kind: 'descendant', dead: true, signedIn: true, alreadyManager: true }), /đã quản lý/);
});

test('a manager row counts while it has no trial end or the trial has not ended', () => {
  assert.equal(C.managerActive(null, NOW), true, 'no trial end: active');
  assert.equal(C.managerActive(NOW + DAY, NOW), true, 'trial running');
  assert.equal(C.managerActive(NOW - 1, NOW), false, 'trial ended');
  assert.equal(C.managerActive(NOW, NOW), false, 'trial ends at this instant: not active');
});

test('the managers of the person are stakeholders on a profile claim (they may vote)', () => {
  const members = ['mem@example.test'];
  assert.equal(C.eligibleVoter({ email: 'mgr@example.test', claimant: 'c@example.test', objectors: [], members }), false, 'not yet a stakeholder');
  assert.equal(C.eligibleVoter({ email: 'mgr@example.test', claimant: 'c@example.test', objectors: [], members: [...members, 'mgr@example.test'] }), true);
  assert.equal(C.eligibleVoter({ email: 'C@example.test', claimant: 'c@example.test', objectors: [], members: [] }), true, 'the claimant, any case');
});

test('a profile claim cannot go through the tree routing (it is a person claim, not a tree path)', () => {
  // the tree routing is unchanged: an owned tree still routes to succession, never to a profile claim
  assert.equal(C.routeClaim({ state: 'owned', signedIn: true, isOwner: false, hasOpen: false, openHandover: false, openClaim: false }).path, 'succession');
});

test('person managers: the active rows of a person-scoped query are the ones without an ended trial', () => {
  assert.match(PM.ACTIVE_SQL, /trial_until is null or pm\.trial_until > now\(\)/);
});
