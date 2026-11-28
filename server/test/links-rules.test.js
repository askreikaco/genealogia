// Pure rules for "same person" links between family trees (server/links-rules.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../links-rules');
const C = require('../claim-rules');

const P = (id, fam, data = {}, deleted = false) => ({ id, family_id: fam, deleted, data });

test('validateLink: both exist, not deleted, different trees, same sex when both set', () => {
  assert.equal(L.validateLink(P('N1aaaaaaa', 'a', { sex: 'f' }), P('N2bbbbbbb', 'b', { sex: 'f' })), null);
  assert.equal(L.validateLink(P('N1aaaaaaa', 'a', { sex: 'f' }), P('N2bbbbbbb', 'b', {})), null, 'unknown sex on one side is fine');
  assert.match(L.validateLink(P('N1aaaaaaa', 'a', { sex: 'f' }), P('N2bbbbbbb', 'b', { sex: 'm' })), /Giới tính/);
  assert.match(L.validateLink(P('N1aaaaaaa', 'a'), P('N2bbbbbbb', 'a')), /cùng một cây/);
  assert.match(L.validateLink(null, P('N2bbbbbbb', 'b')), /cây này/);
  assert.match(L.validateLink(P('N1aaaaaaa', 'a'), P('N2bbbbbbb', 'b', {}, true)), /cây kia/);
});

test('statusFor: accepted only when owner/admin of BOTH trees (an editor code is not admin of the other tree)', () => {
  assert.equal(L.statusFor('owner', 'owner'), 'accepted');
  assert.equal(L.statusFor('admin', 'owner'), 'accepted');
  assert.equal(L.statusFor('owner', 'editor'), 'pending');
  assert.equal(L.statusFor('editor', 'admin'), 'pending');
  assert.equal(L.statusFor('owner', 'guest'), 'pending');
  assert.equal(L.statusFor('admin', 'editor'), 'pending', 'an editor code on the other tree is not its owner: waits');
  assert.equal(L.statusFor('admin', 'guest'), 'pending');
});

test('canSeeOther: deceased to readers of that tree, living only to its members', () => {
  assert.equal(L.canSeeOther({ died: '1990' }, 'guest', true), true);
  assert.equal(L.canSeeOther({ living: 'dead' }, 'guest', true), true);
  assert.equal(L.canSeeOther({ name: 'x' }, 'guest', true), false, 'living person, viewer not a member there');
  assert.equal(L.canSeeOther({ name: 'x' }, 'member', true), true);
  assert.equal(L.canSeeOther({ died: '1990' }, 'owner', false), false, 'tree not readable');
});

test('who decides and who removes; pair key is order-free', () => {
  assert.equal(L.canDecide('owner'), true); assert.equal(L.canDecide('admin'), true); assert.equal(L.canDecide('editor'), false);
  assert.equal(L.canRemove('editor', 'admin'), true); assert.equal(L.canRemove('editor', 'member'), false);
  assert.equal(L.pairKey('a', 'N1', 'b', 'N2'), L.pairKey('b', 'N2', 'a', 'N1'));
});

const DAY = 86400e3; const NOW = Date.UTC(2026, 10, 28);
test('community rule: 30-day notice, no-objection acceptance, objection keeps it pending, a manager decides', () => {
  assert.equal(L.LINK_NOTICE_MS, 30 * DAY);
  const open = { status: 'pending', noticeEndMs: NOW + DAY, objections: 0, nowMs: NOW };
  assert.equal(L.linkStage({ ...open, hasManager: false }), 'notice', 'no manager: the public notice runs');
  assert.equal(L.linkStage({ ...open, hasManager: false, noticeEndMs: NOW - 1 }), 'due', 'notice ended, no objection: accepted by rule');
  assert.equal(L.linkStage({ ...open, hasManager: false, objections: 1 }), 'objected', 'an objection holds the link, whatever the notice clock says');
  assert.equal(L.linkStage({ ...open, hasManager: false, objections: 1, noticeEndMs: NOW - 1 }), 'objected', 'objection after the notice: stays pending');
  assert.equal(L.linkStage({ ...open, hasManager: true, noticeEndMs: NOW - 1 }), 'manager', 'a manager of the receiving tree decides, the rule does not');
  assert.equal(L.linkStage({ ...open, status: 'accepted', hasManager: false }), 'decided');
});

test('objection: signed in, a member of either tree, one per person, reason 20 to 500 characters, notice open', () => {
  const base = { stage: 'notice', noticeOpen: true, signedIn: true, member: true, alreadyObjected: false, reason: 'x'.repeat(20) };
  assert.equal(L.linkObjectionBlock(base), null);
  assert.match(L.linkObjectionBlock({ ...base, signedIn: false }), /đăng nhập/);
  assert.match(L.linkObjectionBlock({ ...base, member: false }), /thành viên/);
  assert.match(L.linkObjectionBlock({ ...base, reason: 'x'.repeat(19) }), /20 ký tự/);
  assert.equal(L.linkObjectionBlock({ ...base, reason: '   ' + 'x'.repeat(19) + '   ' }) !== null, true, 'trimmed length counts');
  assert.match(L.linkObjectionBlock({ ...base, reason: 'x'.repeat(501) }), /500/);
  assert.match(L.linkObjectionBlock({ ...base, alreadyObjected: true }), /Bạn đã góp ý/);
  assert.match(L.linkObjectionBlock({ ...base, stage: 'manager' }), /Người quản lý/);
  assert.match(L.linkObjectionBlock({ ...base, noticeOpen: false, stage: 'objected' }), /đã hết/);
  assert.equal(L.isMember('member'), true); assert.equal(L.isMember('guest'), false);
});

test('no app admin decides a link: the decider is the receiving tree manager only', () => {
  assert.equal(C.canDecideLink({ roleB: 'guest' }), false);
  assert.equal(L.canDecide('guest'), false);
  assert.equal(L.canDecide('editor'), false);
  assert.equal(L.canDecide('owner'), true);
});
