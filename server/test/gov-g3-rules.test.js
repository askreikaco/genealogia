// Governance G3, pure rules (no database): three flips in seven days lock a field (the second flip does not); the verify
// motion blocks (a 'goc' source before a grant; remove only when verified); the comment, hide and invite rules.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../gov-g3-rules');
const G2 = require('../gov-g2-rules');

test('flips: a change that takes a value the field held in the window is a flip; the third one locks', () => {
  const ab = [{ old: null, new: 'v1' }, { old: 'v1', new: 'v2' }]; // first value, then a new value: no flip
  assert.equal(R.lockDue(ab, 'v1'), false, 'v1 again: flip 1, not locked');
  const two = [...ab, { old: 'v2', new: 'v1' }, { old: 'v1', new: 'v2' }]; // flips 1 and 2 already in history
  assert.equal(R.flipCount(two, 'x'), 2, 'two flips in history');
  assert.equal(R.lockDue(two, 'v1'), true, 'the third flip (v1 again) locks the field');
  assert.equal(R.lockDue([...ab, { old: 'v2', new: 'v1' }], 'v2'), false, 'the second flip does not lock');
  assert.equal(R.lockDue([], 'v1'), false, 'a first change never locks');
});

test('verify: a grant needs a goc source and no open vote; a remove needs a verified profile', () => {
  assert.equal(R.verifyBlock({ kind: 'grant', proposerOk: true, verified: false, hasGoc: false, openExists: false }) !== null, true, 'no goc source: refused');
  assert.equal(R.verifyBlock({ kind: 'grant', proposerOk: true, verified: false, hasGoc: true, openExists: false }), null);
  assert.equal(R.verifyBlock({ kind: 'grant', proposerOk: true, verified: true, hasGoc: true, openExists: false }) !== null, true, 'already verified');
  assert.equal(R.verifyBlock({ kind: 'grant', proposerOk: true, verified: false, hasGoc: true, openExists: true }) !== null, true, 'one open vote at a time');
  assert.equal(R.verifyBlock({ kind: 'remove', proposerOk: true, verified: false, hasGoc: true, openExists: false }) !== null, true, 'only a verified profile can be removed');
  assert.equal(R.verifyBlock({ kind: 'remove', proposerOk: true, verified: true, hasGoc: false, openExists: false }), null);
  assert.equal(R.verifyBlock({ kind: 'grant', proposerOk: false, verified: false, hasGoc: true, openExists: false }) !== null, true, 'a guest cannot propose');
});

test('the verify vote is the G2 engine: quorum 3, strict majority, a tie does not pass', () => {
  assert.equal(G2.motionOutcome(['grant', 'grant', 'reject']).passes, true);
  assert.equal(G2.motionOutcome(['grant', 'grant']).passes, false, 'short of quorum');
  assert.equal(G2.motionOutcome(['grant', 'grant', 'reject', 'reject']).passes, false, 'tie');
  assert.equal(R.VERIFY_DAYS, 14);
});

test('comments: signed in, allowed, 2000 characters, rate limit', () => {
  const ok = { signed: true, allowed: true, body: 'Cảm ơn bạn.', rateCount: 0 };
  assert.equal(R.commentBlock(ok), null);
  assert.equal(R.commentBlock({ ...ok, signed: false }) !== null, true, 'signed in only');
  assert.equal(R.commentBlock({ ...ok, allowed: false }) !== null, true, 'members, mediators and item owners only');
  assert.equal(R.commentBlock({ ...ok, body: '   ' }) !== null, true, 'empty is refused');
  assert.equal(R.commentBlock({ ...ok, body: 'x'.repeat(2001) }) !== null, true, 'over 2000 characters is refused');
  assert.equal(R.commentBlock({ ...ok, body: 'x'.repeat(2000) }), null);
  assert.equal(R.commentBlock({ ...ok, rateCount: R.RATE.max - 1 }), null);
  assert.equal(R.commentBlock({ ...ok, rateCount: R.RATE.max }) !== null, true, 'rate limit');
});

test('hide: a manager with a reason of 3 to 200 characters; never a member', () => {
  assert.equal(R.hideBlock({ manager: true, reason: 'Lời lẽ xúc phạm' }), null);
  assert.equal(R.hideBlock({ manager: false, reason: 'Lời lẽ xúc phạm' }) !== null, true);
  assert.equal(R.hideBlock({ manager: true, reason: 'ab' }) !== null, true, 'a reason is needed');
  assert.equal(R.hideBlock({ manager: true, reason: 'x'.repeat(201) }) !== null, true);
});

test('mediators: up to two per thread, volunteers only, at least one', () => {
  const vol = new Set(['a@x.test', 'b@x.test', 'c@x.test']);
  assert.equal(R.inviteBlock({ invitedCount: 0, requested: ['a@x.test'], volunteers: vol }), null);
  assert.equal(R.inviteBlock({ invitedCount: 0, requested: ['a@x.test', 'b@x.test'], volunteers: vol }), null);
  assert.equal(R.inviteBlock({ invitedCount: 0, requested: ['a@x.test', 'b@x.test', 'c@x.test'], volunteers: vol }) !== null, true, 'at most two');
  assert.equal(R.inviteBlock({ invitedCount: 1, requested: ['a@x.test', 'b@x.test'], volunteers: vol }) !== null, true, 'two in all');
  assert.equal(R.inviteBlock({ invitedCount: 0, requested: ['z@x.test'], volunteers: vol }) !== null, true, 'a volunteer only');
  assert.equal(R.inviteBlock({ invitedCount: 0, requested: [], volunteers: vol }) !== null, true);
});
