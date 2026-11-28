// Nhận quản lý rules (server/claim-rules.js), community version: the 90-day public notice for a new claim, the 30-day
// notice kept by claims made before it, evidence (text 40+ and one file), relation, objections (evidence, not by the
// claimant, while open), the stakeholder vote and its tally (grant, reject, tie, no quorum), the 12-month trial, the
// recall during the trial, moderation removal only for illegal or privacy, and no app-admin approval or rejection.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../claim-rules');

const NOW = Date.UTC(2026, 10, 25);
const DAY = C.DAY;
const owner = (email, extra = {}) => ({ email, baseline_ms: NOW - 10 * DAY, deceased: false, ...extra });
const TEXT40 = 'Sổ gia phả bản chép tay, trang 3, năm 1960 do ông nội viết.';
const FILE = { type: 'application/pdf', bytes: 1000 };

test('notice: 90 days for a new claim; a legacy 30-day claim keeps its own end; only open notices show', () => {
  assert.equal(C.NOTICE_TREE_MS, 90 * DAY);
  assert.equal(C.NOTICE_MS, 30 * DAY, 'the legacy notice length is kept for claims made before');
  assert.equal(C.noticeUntil(NOW), NOW + 90 * DAY);
  const claims = [{ status: 'notice', notice_until: NOW + 12 * DAY, abandoned: false }];
  assert.deepStrictEqual(C.publicNotice(claims, NOW), { until: NOW + 12 * DAY, days_left: 12, abandoned: false, count: 1 });
  assert.equal(C.publicNotice(claims, NOW + 13 * DAY), null, 'after the notice ends the banner is gone');
  assert.equal(C.publicNotice([{ status: 'rejected', notice_until: NOW + DAY, abandoned: false }], NOW), null, 'only open notices show');
  assert.equal(C.publicNotice([{ status: 'voting', notice_until: NOW + DAY, abandoned: false }], NOW), null, 'a claim in its vote is not a notice');
});

test('no app-admin decision: approveBlock and rejectBlock are gone; removal is moderation only', () => {
  assert.equal(C.approveBlock, undefined);
  assert.equal(C.rejectBlock, undefined);
  assert.equal(C.removeBlock({ claim: { status: 'notice' }, reason: 'illegal' }), null);
  assert.equal(C.removeBlock({ claim: { status: 'voting' }, reason: 'privacy' }), null);
  assert.match(C.removeBlock({ claim: { status: 'notice' }, reason: 'không thích' }), /illegal|privacy|pháp luật/);
  assert.match(C.removeBlock({ claim: { status: 'removed' }, reason: 'illegal' }), /đã được gỡ/);
  assert.match(C.removeBlock({ claim: null, reason: 'illegal' }), /Không tìm thấy/);
});

test('system accounts (.invalid) are never owners; reference trees count as unowned', () => {
  assert.equal(C.isSystemEmail('reference@giapha.invalid'), true);
  assert.equal(C.isSystemEmail('a@example.test'), false);
  assert.equal(C.treeState([], NOW).state, 'unowned');
  assert.equal(C.treeState([owner('reference@giapha.invalid')], NOW).state, 'unowned', 'the reference owner is not counted');
  assert.equal(C.treeState([owner('qa@x.invalid'), owner('reference@giapha.invalid')], NOW).state, 'unowned');
  assert.equal(C.treeState([owner('reference@giapha.invalid'), owner('chu@example.test')], NOW).state, 'owned', 'a real owner counts');
});

test('abandoned: every real owner inactive for a year or deceased; one active owner keeps the tree owned', () => {
  const old = NOW - 400 * DAY;
  assert.equal(C.treeState([owner('a@example.test', { baseline_ms: old })], NOW).state, 'abandoned');
  assert.equal(C.treeState([owner('a@example.test', { deceased: true })], NOW).state, 'abandoned');
  assert.equal(C.treeState([owner('a@example.test', { baseline_ms: old }), owner('b@example.test')], NOW).state, 'owned');
  assert.equal(C.treeState([owner('a@example.test', { baseline_ms: NOW - 364 * DAY })], NOW).state, 'owned', 'a year is the line');
  assert.equal(C.treeState([owner('a@example.test', { baseline_ms: null })], NOW).state, 'owned', 'unknown activity is not abandoned');
  assert.equal(C.claimable('unowned'), true); assert.equal(C.claimable('abandoned'), true); assert.equal(C.claimable('owned'), false);
});

test('ownerFacts: deceased from the person record or the handover, baseline last seen, else approved, else created', () => {
  const f = C.ownerFacts({ email: 'a@x.test', person_data: { died: '1990' }, last_seen_at: null, approved_at: null, created_at: '2020-01-01T00:00:00Z' });
  assert.equal(f.deceased, true);
  const g = C.ownerFacts({ email: 'a@x.test', deceased_email: 'a@x.test', last_seen_at: '2026-01-01T00:00:00Z' });
  assert.equal(g.deceased, true); assert.equal(g.baseline_ms, Date.parse('2026-01-01T00:00:00Z'));
  assert.equal(C.ownerFacts({ email: 'b@x.test', approved_at: '2024-02-01T00:00:00Z', created_at: '2020-01-01T00:00:00Z' }).baseline_ms, Date.parse('2024-02-01T00:00:00Z'));
});

test('claim: non-exclusive, one per person; members may claim; signed-out and existing managers are refused (Người quản lý wording)', () => {
  const base = { state: 'unowned', signedIn: true, isOwner: false, hasOpen: false };
  assert.equal(C.claimBlock(base), null);
  assert.equal(C.claimBlock({ ...base, state: 'abandoned' }), null, 'abandoned trees can be claimed too');
  assert.match(C.claimBlock({ ...base, hasOpen: true }), /đã có đơn/);
  assert.match(C.claimBlock({ ...base, state: 'owned' }), /đã có Chủ họ/);
  assert.equal(C.claimBlock({ ...base, isOwner: false }), null, 'a member of a claimable tree may claim it');
  assert.match(C.claimBlock({ ...base, isOwner: true }), /Người quản lý của cây/);
  assert.match(C.claimBlock({ ...base, signedIn: false }), /đăng nhập/);
});

test('gate: a relation (khac needs its words), evidence text of 40 to 2000 characters, and one file (PDF, JPG, PNG, 700 KB)', () => {
  assert.match(C.relationBlock({ relation: '', note: '' }), /Chọn quan hệ/);
  assert.equal(C.relationBlock({ relation: 'con_chau', note: '' }), null);
  assert.equal(C.relationBlock({ relation: 'ho_hang', note: '' }), null);
  assert.equal(C.relationBlock({ relation: 'giu_gia_pha', note: '' }), null);
  assert.match(C.relationBlock({ relation: 'khac', note: ' ' }), /Ghi rõ/);
  assert.equal(C.relationBlock({ relation: 'khac', note: 'người cùng chi' }), null);
  assert.match(C.relationBlock({ relation: 'khac', note: 'x'.repeat(C.MAX_RELATION_NOTE + 1) }), /tối đa/);
  assert.match(C.evidenceBlock({ evidence: 'ngắn', file: FILE, needFile: true }), /ít nhất 40/);
  assert.match(C.evidenceBlock({ evidence: 'x'.repeat(C.MIN_EVIDENCE - 1), file: FILE, needFile: true }), /ít nhất 40/);
  assert.equal(C.evidenceBlock({ evidence: TEXT40, file: FILE, needFile: true }), null);
  assert.match(C.evidenceBlock({ evidence: TEXT40, file: null, needFile: true }), /đính kèm một tệp/, 'a claim needs the file too');
  assert.equal(C.evidenceBlock({ evidence: TEXT40, file: null, needFile: false }), null, 'an objection may leave the file out');
  assert.match(C.evidenceBlock({ evidence: TEXT40, file: { type: 'text/html', bytes: 10 }, needFile: false }), /PDF, JPG hoặc PNG/);
  assert.match(C.evidenceBlock({ evidence: TEXT40, file: { type: 'application/pdf', bytes: C.MAX_FILE_BYTES + 1 }, needFile: false }), /700 KB/);
  assert.match(C.evidenceBlock({ evidence: 'x'.repeat(C.MAX_EVIDENCE + 1), file: FILE, needFile: true }), /tối đa/);
});

test('transition: no objection by the end of the notice -> granted (rule no_objection); before it, nothing is due', () => {
  const claim = { status: 'notice', notice_ms: NOW + DAY, vote_ms: null, trial_ms: null };
  assert.equal(C.dueKind(claim, NOW), null, 'the notice still runs');
  assert.deepStrictEqual(C.dueKind({ ...claim, notice_ms: NOW - 1 }, NOW), { kind: 'grant', rule: 'no_objection' });
  assert.equal(C.dueKind({ ...claim, status: 'withdrawn' }, NOW + 9 * DAY), null, 'a withdrawn claim is never granted');
});

test('transition: an objection during the notice (or the trial) opens the vote; a claimant cannot object; a closed claim takes none', () => {
  const claim = { status: 'notice', claimant_email: 'a@example.test', notice_ms: NOW + DAY, vote_ms: null, trial_ms: null };
  assert.equal(C.objectionBlock({ claim, email: 'b@example.test', nowMs: NOW }), null, 'a stranger may object during the notice');
  assert.match(C.objectionBlock({ claim, email: 'A@example.test', nowMs: NOW }), /người nộp đơn/);
  assert.match(C.objectionBlock({ claim, email: null, nowMs: NOW }), /đăng nhập/);
  assert.match(C.objectionBlock({ claim, email: 'b@example.test', nowMs: NOW, alreadyObjected: true }), /đã góp ý/);
  assert.match(C.objectionBlock({ claim: { ...claim, notice_ms: NOW - 1 }, email: 'b@example.test', nowMs: NOW }), /không còn nhận/);
  const trial = { status: 'approved', claimant_email: 'a@example.test', trial_ms: NOW + 10 * DAY };
  assert.equal(C.objectionBlock({ claim: trial, email: 'b@example.test', nowMs: NOW }), null, 'an objection during the trial is allowed');
  assert.match(C.objectionBlock({ claim: { ...trial, trial_ms: null }, email: 'b@example.test', nowMs: NOW }), /không còn nhận/, 'after the trial, final');
  const voting = { status: 'voting', claimant_email: 'a@example.test', vote_ms: NOW + DAY };
  assert.equal(C.objectionBlock({ claim: voting, email: 'c@example.test', nowMs: NOW }), null, 'more objections join an open vote');
});

test('vote: stakeholders only (active members, the claimant, the objectors), one choice, while the vote is open', () => {
  const members = ['m@example.test'];
  assert.equal(C.eligibleVoter({ email: 'm@example.test', claimant: 'a@example.test', objectors: [], members }), true, 'an active member');
  assert.equal(C.eligibleVoter({ email: 'A@example.test', claimant: 'a@example.test', objectors: [], members }), true, 'the claimant');
  assert.equal(C.eligibleVoter({ email: 'o@example.test', claimant: 'a@example.test', objectors: ['o@example.test'], members }), true, 'an objector');
  assert.equal(C.eligibleVoter({ email: 'x@example.test', claimant: 'a@example.test', objectors: [], members }), false, 'a stranger');
  assert.equal(C.eligibleVoter({ email: null, claimant: 'a@example.test', objectors: [], members }), false);
  const claim = { status: 'voting', vote_ms: NOW + DAY };
  assert.equal(C.voteBlock({ claim, eligible: true, choice: 'grant', nowMs: NOW }), null);
  assert.equal(C.voteBlock({ claim, eligible: true, choice: 'reject', nowMs: NOW }), null);
  assert.match(C.voteBlock({ claim, eligible: false, choice: 'grant', nowMs: NOW }), /Chỉ thành viên/);
  assert.match(C.voteBlock({ claim, eligible: true, choice: 'maybe', nowMs: NOW }), /Chọn/);
  assert.match(C.voteBlock({ claim: { ...claim, vote_ms: NOW - 1 }, eligible: true, choice: 'grant', nowMs: NOW }), /không còn/);
  assert.match(C.voteBlock({ claim: { status: 'notice', vote_ms: null }, eligible: true, choice: 'grant', nowMs: NOW }), /không còn/);
});

test('transition: the vote is due when it ends; the tally grants on grant > reject, rejects on reject > grant (with a quorum)', () => {
  assert.equal(C.dueKind({ status: 'voting', vote_ms: NOW - 1 }, NOW).kind, 'tally');
  assert.equal(C.dueKind({ status: 'voting', vote_ms: NOW + 1 }, NOW), null, 'an open vote is not due');
  assert.deepStrictEqual(C.tally(['grant', 'grant', 'reject']), { grant: 2, reject: 1, count: 3, outcome: 'grant', rule: 'vote_grant' });
  assert.deepStrictEqual(C.tally(['reject', 'reject', 'grant']), { grant: 1, reject: 2, count: 3, outcome: 'reject', rule: 'vote_reject' });
  assert.deepStrictEqual(C.tally(['grant', 'grant', 'reject', 'reject']), { grant: 2, reject: 2, count: 4, outcome: 'grant', rule: 'vote_tie' }, 'a tie: co-managers');
});

test('transition: no quorum (fewer than 3 votes) is granted as co-managers, never a rejection by two voices', () => {
  assert.equal(C.QUORUM, 3);
  assert.deepStrictEqual(C.tally([]), { grant: 0, reject: 0, count: 0, outcome: 'grant', rule: 'vote_no_quorum' });
  assert.deepStrictEqual(C.tally(['reject', 'reject']), { grant: 0, reject: 2, count: 2, outcome: 'grant', rule: 'vote_no_quorum' });
});

test('transition: trial 12 months from the grant; at its end the trial is cleared (final); a recall returns the membership before the grant', () => {
  assert.equal(C.TRIAL_MS, 365 * DAY);
  assert.deepStrictEqual(C.dueKind({ status: 'approved', trial_ms: NOW - 1 }, NOW), { kind: 'trial_end' });
  assert.equal(C.dueKind({ status: 'approved', trial_ms: NOW + DAY }, NOW), null, 'the trial still runs');
  assert.equal(C.dueKind({ status: 'approved', trial_ms: null }, NOW), null, 'a cleared trial is never due again');
  assert.deepStrictEqual(C.revertChange({ role: 'editor', status: 'active' }), { role: 'editor', status: 'active' }, 'back to the editor it was');
  assert.deepStrictEqual(C.revertChange({ role: null, status: null }), { role: null, status: 'removed' }, 'a new membership is removed');
  assert.deepStrictEqual(C.revertChange(null), { role: null, status: 'removed' });
  assert.deepStrictEqual(C.grantChange(null), { role: 'owner', status: 'active', from: null });
  assert.deepStrictEqual(C.grantChange({ role: 'editor', status: 'active' }), { role: 'owner', status: 'active', from: { role: 'editor', status: 'active' } });
});

test('legacy: a claim opened before the community rules keeps its 30-day notice and is granted when it ends', () => {
  const created = NOW - 20 * DAY;
  const legacy = { status: 'notice', notice_ms: created + C.NOTICE_MS, vote_ms: null, trial_ms: null };
  assert.equal(C.dueKind(legacy, NOW), null, 'day 20 of 30: still open');
  assert.deepStrictEqual(C.dueKind({ ...legacy, notice_ms: NOW - DAY }, NOW), { kind: 'grant', rule: 'no_objection' });
});

test('withdraw: only the claimant, only while the notice is open', () => {
  const claim = { status: 'notice', claimant_email: 'a@example.test' };
  assert.equal(C.withdrawBlock({ claim, email: 'A@example.test' }), null);
  assert.match(C.withdrawBlock({ claim, email: 'b@example.test' }), /người nộp đơn/);
  assert.match(C.withdrawBlock({ claim: { ...claim, status: 'approved' }, email: 'a@example.test' }), /đã được xử lý/);
});

test('join links: only an owner or admin of the receiving tree decides; an app admin decides no link', () => {
  assert.equal(C.canDecideLink({ roleB: 'owner' }), true);
  assert.equal(C.canDecideLink({ roleB: 'admin' }), true);
  assert.equal(C.canDecideLink({ roleB: 'editor' }), false);
  assert.equal(C.canDecideLink({ roleB: 'member' }), false);
  assert.equal(C.canDecideLink({ roleB: 'guest' }), false, 'a tree with no manager: the community rule decides, not an app admin');
});

test('app admins come from GP_APP_ADMINS (comma list, case-insensitive)', () => {
  const admins = C.appAdmins(' Ops@Example.test, second@example.test ,');
  assert.equal(C.isAppAdmin('ops@example.test', admins), true);
  assert.equal(C.isAppAdmin('nobody@example.test', admins), false);
  assert.equal(C.isAppAdmin(null, admins), false);
});
