// Governance G2, pure rules (no DB, no express): earned reputation, the family thresholds, the curator motion and its
// vote. Tested in server/test/gov-g2-rules.test.js. Families decide: nothing here promotes anyone by itself; a motion
// passes only by a member vote (the claim engine's tally: quorum 3, strict majority; a tie or a short vote does not pass).
'use strict';
const CR = require('./claim-rules');

const DAY = 86400e3;
const REP_WINDOW_DAYS = 365;     // reputation counts góp ý reviewed in the last 365 days
const REJECT_WEIGHT = 2;         // score = accepted - 2 x rejected
const DEFAULT_EDITOR_AT = 10;    // managers see a suggestion to invite the member as Biên tập viên
const DEFAULT_CURATOR_AT = 50;   // the member may be proposed as Người hiệu đính
const MOTION_DAYS = 14;          // the curator vote runs 14 days
const MAX_THRESHOLD = 1000;
const norm = (s) => CR.norm(s);

// accepted, rejected: counts of this person's góp ý in one family within the window. Shown only to that person.
const reputationOf = ({ accepted = 0, rejected = 0 } = {}) => Number(accepted) - REJECT_WEIGHT * Number(rejected);

// A family's thresholds from its row (families.rep_editor_at, rep_curator_at); the defaults when a value is missing.
function thresholdsOf(row) {
  const e = Number(row && row.rep_editor_at); const c = Number(row && row.rep_curator_at);
  return { editor_at: Number.isInteger(e) && e > 0 ? e : DEFAULT_EDITOR_AT, curator_at: Number.isInteger(c) && c > 0 ? c : DEFAULT_CURATOR_AT };
}

// A thresholds update (managers): whole numbers, editor first, curator at or above it.
function thresholdsBlock({ editor_at, curator_at }) {
  const e = Number(editor_at); const c = Number(curator_at);
  if (!Number.isInteger(e) || !Number.isInteger(c)) return 'Ngưỡng phải là số nguyên.';
  if (e < 1 || c > MAX_THRESHOLD) return `Ngưỡng từ 1 đến ${MAX_THRESHOLD}.`;
  if (c < e) return 'Ngưỡng Người hiệu đính phải bằng hoặc cao hơn ngưỡng Biên tập viên.';
  return null;
}

// The managers' suggestion on the members page: a plain member who reached the editor threshold. A suggestion only.
const editorSuggested = (score, role, editorAt) => role === 'member' && score >= editorAt;
// A member or editor who reached the curator threshold may be proposed (an owner or admin never needs it).
const curatorEligible = (score, role, curatorAt) => (role === 'member' || role === 'editor') && score >= curatorAt;

// Why a trusted person cannot be added or removed, or null. ctx: { member (a row of this family or null), manager (bool) }.
function trustBlock({ manager, member, on }) {
  if (!manager) return 'Chỉ người quản lý hồ sơ và Chủ họ, Người quản lý xem và sửa được danh sách này.';
  if (!on) return null;
  if (!member || member.status !== 'active' || member.system) return 'Chỉ thành viên đang hoạt động của dòng họ được thêm vào danh sách.';
  return null;
}

// Why a curator motion cannot be opened, or null. ctx: { kind ('grant' | 'remove'), proposerOk (signed in, active member),
// target (member row: { role, status, system } or null), eligible (curatorEligible for grant), openExists (a vote is open) }.
function motionBlock({ kind, proposerOk, target, eligible, openExists }) {
  if (!proposerOk) return 'Chỉ thành viên đã đăng nhập đề nghị được.';
  if (kind !== 'grant' && kind !== 'remove') return 'Chọn đề nghị trao hoặc bỏ vai trò Người hiệu đính.';
  if (!target || target.status !== 'active' || target.system) return 'Không tìm thấy thành viên đang hoạt động.';
  if (kind === 'grant') {
    if (target.role === 'curator') return 'Người này đã là Người hiệu đính.';
    if (!eligible) return 'Thành viên này chưa đủ điều kiện được đề nghị.';
  } else if (target.role !== 'curator') return 'Người này không phải Người hiệu đính.';
  if (openExists) return 'Đã có biểu quyết đang mở cho người này.';
  return null;
}

// Why a vote cannot be cast, or null. ctx: { motion ({ status, vote_ms, email }), eligible (an active member, not the target),
// choice ('grant' = yes, 'reject' = no), nowMs }.
function motionVoteBlock({ motion, eligible, choice, nowMs }) {
  if (!eligible) return 'Chỉ thành viên đang hoạt động bỏ phiếu. Người được đề nghị không bỏ phiếu cho chính mình.';
  if (!['grant', 'reject'].includes(choice)) return 'Chọn đồng ý hoặc không đồng ý.';
  if (!motion || motion.status !== 'voting' || !(motion.vote_ms > nowMs)) return 'Biểu quyết này không còn mở.';
  return null;
}

// The outcome of one motion from its votes (yes = 'grant', no = 'reject'), through the claim engine's tally. The motion
// passes only with rule 'vote_grant': a short vote (no quorum), a tie and a majority of no do not pass. passes = true
// means: a grant motion makes the member a curator; a remove motion takes the role away.
function motionOutcome(choices) {
  const t = CR.tally(choices);
  const passes = t.rule === 'vote_grant';
  return { yes: t.grant, no: t.reject, rule: t.rule, passes };
}

const motionDue = (m, nowMs) => m.status === 'voting' && m.vote_ms <= nowMs;

module.exports = { DAY, REP_WINDOW_DAYS, REJECT_WEIGHT, DEFAULT_EDITOR_AT, DEFAULT_CURATOR_AT, MOTION_DAYS, MAX_THRESHOLD, norm,
  reputationOf, thresholdsOf, thresholdsBlock, editorSuggested, curatorEligible, trustBlock, motionBlock, motionVoteBlock,
  motionOutcome, motionDue };
