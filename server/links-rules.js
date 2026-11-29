// Pure rules for "same person" links between two family trees (no DB, no express). Tested in test/links-rules.test.js.
// All trees are equal: a link only says "this record and that record are one person"; each tree keeps its own data.
'use strict';
const { ROLE_RANK } = require('./ai-perm');
const { isDead } = require('./core');

const isTop = (r) => r === 'owner' || r === 'admin';
const isPid = (s) => /^P\d{3,6}$|^N[0-9a-z-]{6,40}$/.test(String(s || ''));

// a, b: { id, family_id, deleted, data }. Returns an error message or null.
function validateLink(a, b) {
  if (!a || a.deleted) return 'Không tìm thấy người ở cây này.';
  if (!b || b.deleted) return 'Không tìm thấy người ở cây kia.';
  if (a.family_id === b.family_id) return 'Hai người cùng một cây: dùng Quan hệ thay vì liên kết.';
  const sa = a.data?.sex || ''; const sb = b.data?.sex || '';
  if (sa && sb && sa !== sb) return 'Giới tính hai người khác nhau.';
  return null;
}
// Accepted at once when the proposer is owner/admin of BOTH trees; otherwise it waits for an owner/admin of the other
// tree. An editor code has no tree of its own (whoFor gives it admin everywhere): the caller passes it as 'editor' for
// the other tree (links-routes.js propose), so a code never accepts a link into a tree it does not manage.
const statusFor = (roleHere, roleThere) => (isTop(roleHere) && isTop(roleThere) ? 'accepted' : 'pending');
// The other side's record is shown only when the viewer may read it there: a deceased person to anyone who can read
// that tree, a living person to members of that tree.
const canSeeOther = (otherData, roleThere, treeReadable) => !!treeReadable && (isDead(otherData || {}) || ROLE_RANK[roleThere] >= ROLE_RANK.member);
// Who decides a pending link: owner/admin of the receiving tree (b). Either side's owner/admin may remove a link.
const canDecide = (roleB) => isTop(roleB);
const canRemove = (roleA, roleB) => isTop(roleA) || isTop(roleB);
const pairKey = (fa, pa, fb, pb) => [`${fa}:${pa}`, `${fb}:${pb}`].sort().join('|');

// ---- community rule for a tree with no manager (PR B2). A pending link waits for the receiving tree's owner or admin
// (canDecide). When that tree has none (hasManager false), the link has a 30-day public notice; members of either tree may
// object with a reason; when the notice ends with no objection the link is accepted by rule 'no_objection'.
const DAY = 86400e3;
const LINK_NOTICE_MS = 30 * DAY;
const OBJECT_MIN = 20;  // characters, after trimming
const OBJECT_MAX = 500;
const MEMBER_ROLES = ['member', 'editor', 'curator', 'admin', 'owner'];
const isMember = (role) => MEMBER_ROLES.includes(role);

// The stage of one pending link now. lk: { status, noticeEndMs (epoch ms or null), objections (count) }.
//   decided   not pending any more
//   manager   the receiving tree has an owner or admin: that manager decides (no rule applies)
//   objected  no manager, and an objection is on it: stays pending until a manager decides
//   notice    no manager, no objection yet, the notice runs
//   due       no manager, no objection, the notice has ended: accepted by rule 'no_objection'
function linkStage({ status, hasManager, noticeEndMs, objections, nowMs }) {
  if (status !== 'pending') return 'decided';
  if (hasManager) return 'manager';
  if (objections > 0) return 'objected';
  return noticeEndMs > nowMs ? 'notice' : 'due';
}
// Why a signed-in member cannot object now, or null. The objection is open while the notice runs (also after another
// objection); it needs a reason of OBJECT_MIN to OBJECT_MAX characters and one objection per person.
function linkObjectionBlock({ stage, noticeOpen, signedIn, member, alreadyObjected, reason }) {
  if (!signedIn) return 'Cần đăng nhập bằng Google để góp ý.';
  if (!member) return 'Chỉ thành viên của một trong hai cây mới góp ý được.';
  if (stage === 'manager') return 'Cây nhận đã có Người quản lý; họ sẽ quyết định liên kết này.';
  if (stage === 'decided' || !noticeOpen) return 'Thời gian góp ý công khai của liên kết này đã hết.';
  if (alreadyObjected) return 'Bạn đã góp ý liên kết này.';
  const n = String(reason || '').trim().length;
  if (n < OBJECT_MIN) return `Ghi rõ lý do góp ý, ít nhất ${OBJECT_MIN} ký tự.`;
  if (n > OBJECT_MAX) return `Lý do góp ý tối đa ${OBJECT_MAX} ký tự.`;
  return null;
}

module.exports = { validateLink, statusFor, canSeeOther, canDecide, canRemove, pairKey, isPid, isTop,
  LINK_NOTICE_MS, OBJECT_MIN, OBJECT_MAX, isMember, linkStage, linkObjectionBlock };
