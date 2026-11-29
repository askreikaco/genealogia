// Governance G3, pure rules (no database, no express): the flip count of a field (three flips in seven days lock it),
// the verify motion blocks, the discussion comment / hide / invite rules. The vote itself is the G2 engine
// (gov-g2-rules.js: motionVoteBlock, motionOutcome). Tested in server/test/gov-g3-rules.test.js.
'use strict';
const CR = require('./claim-rules');

const FLIP_WINDOW_DAYS = 7;   // a flip: a field takes a value it held within the last 7 days
const FLIPS_TO_LOCK = 3;      // the third flip locks the field
const LOCK_DAYS = 14;         // the lock lasts 14 days; a manager may unlock sooner
const VERIFY_DAYS = 14;       // the verify vote runs 14 days (the G2 vote engine)
const COMMENT_MAX = 2000;     // characters per comment
const RATE = { max: 6, minutes: 10 }; // comments per signed-in person in 10 minutes
const MEDIATORS_PER_THREAD = 2;
const HIDE_REASON_MIN = 3;
const HIDE_REASON_MAX = 200;
const norm = (s) => CR.norm(s);

const key = (v) => JSON.stringify(v === undefined ? null : v);
const asValue = (v) => (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v);

// rows: this field's changes in the window, oldest first ({ old, new }). A change is a flip when it takes a value the
// field held earlier in the window. candidate: the value about to be saved. Returns the number of flips (rows + candidate).
function flipCount(rows, candidate) {
  const seen = new Set(); let n = 0;
  for (const r of rows) {
    const o = asValue(r.old); const nw = asValue(r.new);
    if (key(o) !== key(nw) && seen.has(key(nw))) n++;
    seen.add(key(o)); seen.add(key(nw));
  }
  if (seen.has(key(candidate))) n++;
  return n;
}
// The candidate is the third flip: it locks the field.
const lockDue = (rows, candidate) => flipCount(rows, candidate) === FLIPS_TO_LOCK;

// Why a verify motion cannot be opened, or null. ctx: { kind ('grant' | 'remove'), proposerOk (signed-in active member),
// verified (bool), hasGoc (a source of quality 'goc' on this person or its events), openExists (a vote is open) }.
function verifyBlock({ kind, proposerOk, verified, hasGoc, openExists }) {
  if (!proposerOk) return 'Chỉ thành viên đã đăng nhập đề nghị được.';
  if (kind === 'grant') {
    if (verified) return 'Hồ sơ này đã được xác minh.';
    if (!hasGoc) return 'Cần ít nhất một nguồn “Tài liệu gốc” gắn với người này hoặc sự kiện của người này.';
  } else if (kind === 'remove') {
    if (!verified) return 'Hồ sơ này chưa được xác minh.';
  } else return 'Chọn đề nghị xác minh hoặc gỡ xác minh.';
  if (openExists) return 'Đã có biểu quyết đang mở cho hồ sơ này.';
  return null;
}

// Why a comment cannot be posted, or null. ctx: { signed, allowed (member, invited mediator or the item's owner), body, rateCount }.
function commentBlock({ signed, allowed, body, rateCount }) {
  if (!signed) return 'Đăng nhập để thảo luận.';
  if (!allowed) return 'Chỉ thành viên dòng họ, hòa giải viên được mời và người gửi góp ý liên quan mới bình luận được.';
  const t = typeof body === 'string' ? body.trim() : '';
  if (!t) return 'Nhập nội dung bình luận.';
  if (t.length > COMMENT_MAX) return `Bình luận tối đa ${COMMENT_MAX} ký tự.`;
  if (rateCount >= RATE.max) return 'Bạn đã bình luận nhiều trong thời gian ngắn. Thử lại sau vài phút.';
  return null;
}

// Why a comment cannot be hidden, or null. Hiding keeps the text (not deleted); it needs a reason.
function hideBlock({ manager, reason }) {
  if (!manager) return 'Chỉ Chủ họ, Người quản lý, Người hiệu đính hoặc người quản lý hồ sơ ẩn được bình luận.';
  const r = typeof reason === 'string' ? reason.trim() : '';
  if (r.length < HIDE_REASON_MIN) return `Ghi lý do ẩn (ít nhất ${HIDE_REASON_MIN} ký tự).`;
  if (r.length > HIDE_REASON_MAX) return `Lý do ẩn tối đa ${HIDE_REASON_MAX} ký tự.`;
  return null;
}

// Why these mediators cannot be invited, or null. ctx: { invitedCount, requested (emails), volunteers (Set of emails) }.
function inviteBlock({ invitedCount, requested, volunteers }) {
  if (!requested.length) return 'Chọn ít nhất một hòa giải viên.';
  if (invitedCount + requested.length > MEDIATORS_PER_THREAD) return `Mỗi thảo luận mời tối đa ${MEDIATORS_PER_THREAD} hòa giải viên.`;
  if (requested.some((e) => !volunteers.has(e))) return 'Chỉ mời người đã đăng ký làm hòa giải viên.';
  return null;
}

module.exports = { FLIP_WINDOW_DAYS, FLIPS_TO_LOCK, LOCK_DAYS, VERIFY_DAYS, COMMENT_MAX, RATE, MEDIATORS_PER_THREAD, HIDE_REASON_MAX,
  norm, flipCount, lockDue, verifyBlock, commentBlock, hideBlock, inviteBlock };
