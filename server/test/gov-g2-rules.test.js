// Governance G2, pure rules (no database): reputation is accepted minus 2 x rejected; thresholds default to 10 and 50 and
// the curator threshold is never below the editor one; a curator motion passes only through the claim engine's tally
// (quorum 3, strict majority, a tie or a short vote does not pass); the trusted list and the motion blocks read as written.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../gov-g2-rules');

test('reputation: accepted góp ý minus 2 x rejected; nothing counted is 0', () => {
  assert.equal(R.reputationOf({ accepted: 12, rejected: 1 }), 10);
  assert.equal(R.reputationOf({ accepted: 3, rejected: 4 }), -5);
  assert.equal(R.reputationOf({}), 0);
  assert.equal(R.REP_WINDOW_DAYS, 365);
});

test('thresholds: defaults 10 and 50; a family value wins; curator never below editor', () => {
  assert.deepEqual(R.thresholdsOf({ rep_editor_at: 10, rep_curator_at: 50 }), { editor_at: 10, curator_at: 50 });
  assert.deepEqual(R.thresholdsOf({ rep_editor_at: 5, rep_curator_at: 30 }), { editor_at: 5, curator_at: 30 });
  assert.deepEqual(R.thresholdsOf(null), { editor_at: 10, curator_at: 50 });
  assert.equal(R.thresholdsBlock({ editor_at: 20, curator_at: 10 }) !== null, true, 'curator below editor is refused');
  assert.equal(R.thresholdsBlock({ editor_at: 0, curator_at: 10 }) !== null, true, 'a threshold of 0 is refused');
  assert.equal(R.thresholdsBlock({ editor_at: 10.5, curator_at: 50 }) !== null, true, 'whole numbers only');
  assert.equal(R.thresholdsBlock({ editor_at: 10, curator_at: 50 }), null);
});

test('suggestions: the editor suggestion only for a plain member at the threshold; curator eligible from member or editor', () => {
  assert.equal(R.editorSuggested(10, 'member', 10), true);
  assert.equal(R.editorSuggested(9, 'member', 10), false);
  assert.equal(R.editorSuggested(99, 'editor', 10), false, 'already an editor: no suggestion');
  assert.equal(R.curatorEligible(50, 'member', 50), true);
  assert.equal(R.curatorEligible(50, 'editor', 50), true);
  assert.equal(R.curatorEligible(49, 'member', 50), false);
  assert.equal(R.curatorEligible(500, 'admin', 50), false, 'owners and admins are not proposed as curators');
});

test('trusted list: only managers change it, and only active members are added', () => {
  assert.notEqual(R.trustBlock({ manager: false, member: { status: 'active' }, on: true }), null);
  assert.equal(R.trustBlock({ manager: true, member: { status: 'active', system: false }, on: true }), null);
  assert.notEqual(R.trustBlock({ manager: true, member: { status: 'removed' }, on: true }), null);
  assert.notEqual(R.trustBlock({ manager: true, member: null, on: true }), null);
  assert.notEqual(R.trustBlock({ manager: true, member: { status: 'active', system: true }, on: true }), null, 'a system account is not a person');
  assert.equal(R.trustBlock({ manager: true, member: null, on: false }), null, 'removing needs no member row');
});

test('motion: a grant needs an eligible member; a remove needs a curator; one open vote per member', () => {
  const base = { proposerOk: true, target: { role: 'member', status: 'active', system: false }, eligible: true, openExists: false };
  assert.equal(R.motionBlock({ kind: 'grant', ...base }), null);
  assert.notEqual(R.motionBlock({ kind: 'grant', ...base, eligible: false }), null, 'not yet at the threshold');
  assert.notEqual(R.motionBlock({ kind: 'grant', ...base, target: { role: 'curator', status: 'active' } }), null, 'already a curator');
  assert.notEqual(R.motionBlock({ kind: 'grant', ...base, openExists: true }), null, 'a vote is open');
  assert.notEqual(R.motionBlock({ kind: 'grant', ...base, proposerOk: false }), null, 'proposer must be a signed-in member');
  assert.notEqual(R.motionBlock({ kind: 'remove', ...base }), null, 'a plain member cannot be removed as curator');
  assert.equal(R.motionBlock({ kind: 'remove', ...base, target: { role: 'curator', status: 'active' } }), null);
  assert.notEqual(R.motionBlock({ kind: 'grant', ...base, target: null }), null, 'no such member');
  assert.notEqual(R.motionBlock({ kind: 'make-admin', ...base }), null);
});

test('motion vote: active members only, never the candidate, a choice, while the vote is open', () => {
  const now = 1000;
  const open = { status: 'voting', vote_ms: now + 5 };
  assert.equal(R.motionVoteBlock({ motion: open, eligible: true, choice: 'grant', nowMs: now }), null);
  assert.notEqual(R.motionVoteBlock({ motion: open, eligible: false, choice: 'grant', nowMs: now }), null);
  assert.notEqual(R.motionVoteBlock({ motion: open, eligible: true, choice: 'maybe', nowMs: now }), null);
  assert.notEqual(R.motionVoteBlock({ motion: { status: 'voting', vote_ms: now - 1 }, eligible: true, choice: 'grant', nowMs: now }), null, 'ended');
  assert.notEqual(R.motionVoteBlock({ motion: { status: 'granted', vote_ms: now + 5 }, eligible: true, choice: 'grant', nowMs: now }), null, 'decided');
});

test('motion outcome: grant with a strict majority of yes; tie, short vote and majority of no do not pass', () => {
  const grant = R.motionOutcome(['grant', 'grant', 'grant', 'reject']);
  assert.equal(grant.rule, 'vote_grant'); assert.equal(grant.passes, true);
  const rej = R.motionOutcome(['reject', 'reject', 'reject', 'grant']);
  assert.equal(rej.rule, 'vote_reject'); assert.equal(rej.passes, false);
  const tie = R.motionOutcome(['grant', 'grant', 'reject', 'reject']);
  assert.equal(tie.rule, 'vote_tie'); assert.equal(tie.passes, false, 'a tie does not make a curator');
  const short = R.motionOutcome(['grant', 'grant']);
  assert.equal(short.rule, 'vote_no_quorum'); assert.equal(short.passes, false, 'fewer than 3 votes never pass');
  assert.equal(R.motionOutcome([]).passes, false, 'no votes: nothing passes');
});

test('motion due: only an open vote whose end has come', () => {
  assert.equal(R.motionDue({ status: 'voting', vote_ms: 100 }, 200), true);
  assert.equal(R.motionDue({ status: 'voting', vote_ms: 300 }, 200), false);
  assert.equal(R.motionDue({ status: 'granted', vote_ms: 100 }, 200), false);
});
