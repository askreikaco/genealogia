// Nhận quản lý (claim an unowned or abandoned tree) by community rules, as pure rules (no DB, no express). Tested in
// server/test/claim-rules.test.js. Decisions 2026-11-29: evidence decides, never an app admin. A claim gives a relation,
// evidence text (40+ characters) and a file; a public notice runs 90 days for the whole tree; an objection with its own
// evidence starts a stakeholder vote (30 days); a grant is a 12-month trial as Người quản lý; the only admin act is a
// moderation removal (illegal or privacy). Join links between trees follow the same rules (links-rules). Non-exclusive; system accounts (.invalid) are never owners.
'use strict';
const { SYSTEM_DOMAIN } = require('./system-accounts');
const { isDead } = require('./core');

const DAY = 86400e3;
const NOTICE_TREE_MS = 90 * DAY; // public notice of a new claim (the whole tree)
const NOTICE_MS = 30 * DAY;      // public notice of claims made before the community rules (kept as they were)
const TRIAL_MS = 365 * DAY;      // trial as Người quản lý after a grant
const VOTE_MS = 30 * DAY;        // stakeholder vote after an objection
const QUORUM = 3;                // votes needed for a rejection to stand
const MIN_EVIDENCE = 40;
const RELATIONS = ['con_chau', 'ho_hang', 'giu_gia_pha', 'khac'];
const REMOVE_REASONS = ['illegal', 'privacy'];
const INACTIVE_MS = 365 * DAY;   // an owner not seen for this long is inactive (baseline: last seen, else approved, else created)
const MAX_FILE_BYTES = 700 * 1024; // raw size; base64 of this stays under the 1 MB JSON limit
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_EVIDENCE = 2000;
const MAX_RELATION_NOTE = 120;

const norm = (s) => String(s || '').trim().toLowerCase();
const isSystemEmail = (e) => norm(e).endsWith(SYSTEM_DOMAIN);

// App admins: a comma-separated list of account emails in GP_APP_ADMINS (read on each call, so tests can set it).
const appAdmins = (list) => new Set(String(list || '').split(',').map(norm).filter(Boolean));
const isAppAdmin = (email, admins) => !!email && admins.has(norm(email));

// owners: active owner rows of one tree: { email, baseline_ms, deceased }. System accounts are dropped first.
// unowned: no real owner. abandoned: every real owner inactive for INACTIVE_MS or deceased. owned: otherwise.
function treeState(owners, nowMs) {
  const real = (owners || []).filter((o) => !isSystemEmail(o.email));
  if (!real.length) return { state: 'unowned', owners: 0 };
  const gone = real.every((o) => o.deceased || (o.baseline_ms != null && nowMs - o.baseline_ms >= INACTIVE_MS));
  return { state: gone ? 'abandoned' : 'owned', owners: real.length };
}
const claimable = (state) => state === 'unowned' || state === 'abandoned';

// Why a signed-in person cannot open a claim now, or null. ctx: { state, signedIn, isOwner, hasOpen }.
// Members may claim an unowned or abandoned tree (they are the natural successors); an active owner may not.
function claimBlock({ state, signedIn, isOwner, hasOpen }) {
  if (!signedIn) return 'Cần đăng nhập bằng Google để nhận quản lý.';
  if (isOwner) return 'Bạn đã là Người quản lý của cây này.';
  if (!claimable(state)) return 'Cây này đã có Chủ họ đang quản lý.';
  if (hasOpen) return 'Bạn đã có đơn đang chờ góp ý cho cây này.';
  return null;
}

// The ONE entry for "Xin nhận quyền Chủ họ": which path applies to this family now.
//   owned (some owner active)                           -> 'succession' (members back it, 30-day window, owner may refuse)
//   unowned / abandoned (all inactive 1 y or deceased)  -> 'claim' (evidence, 30-day notice, app-admin approval)
// No double claims: one person holds one open claim per tree; an open handover blocks both paths. Claims are
// non-exclusive (a board): a second person may claim a claimable tree while another claim waits.
// ctx: { state, signedIn, isOwner, hasOpen (this person has an open claim), openHandover, openClaim }.
function routeClaim({ state, signedIn, isOwner, hasOpen, openHandover, openClaim }) {
  if (!signedIn) return { path: null, block: 'Cần đăng nhập bằng Google để nhận quyền.' };
  if (hasOpen) return { path: null, block: 'Bạn đã có đơn đang chờ góp ý cho cây này.' };
  if (isOwner) return { path: null, block: 'Bạn đã là Chủ họ của cây này.' };
  if (openHandover) return { path: null, block: 'Dòng họ đang có một việc chuyển quyền.' };
  if (claimable(state)) return { path: 'claim', block: null };
  if (openClaim) return { path: null, block: 'Dòng họ đang có đơn nhận quản lý chờ góp ý.' };
  return { path: 'succession', block: null };
}

// The relation the claimant picks (a code from RELATIONS; 'khac' needs its own words).
function relationBlock({ relation, note }) {
  if (!RELATIONS.includes(relation)) return 'Chọn quan hệ của bạn với dòng họ.';
  if (relation === 'khac' && !String(note || '').trim()) return 'Ghi rõ quan hệ của bạn với dòng họ.';
  if (String(note || '').trim().length > MAX_RELATION_NOTE) return `Quan hệ tối đa ${MAX_RELATION_NOTE} ký tự.`;
  return null;
}

// Evidence: the text (40 to 2000 characters) and, when needFile, one small file (PDF, JPG or PNG, up to 700 KB).
// A claim needs both (needFile true); an objection needs its text and may add a file. file: { type, bytes } or null.
function evidenceBlock({ evidence, file, needFile = false }) {
  const text = String(evidence || '').trim();
  if (text.length > MAX_EVIDENCE) return `Bằng chứng tối đa ${MAX_EVIDENCE} ký tự.`;
  if (text.length < MIN_EVIDENCE) return `Bằng chứng cần ít nhất ${MIN_EVIDENCE} ký tự.`;
  if (needFile && !file) return 'Cần đính kèm một tệp (PDF, JPG hoặc PNG).';
  if (file && !FILE_TYPES.includes(file.type)) return 'Tệp chỉ nhận PDF, JPG hoặc PNG.';
  if (file && file.bytes > MAX_FILE_BYTES) return 'Tệp tối đa 700 KB.';
  return null;
}

// A new claim's notice ends 90 days after it is sent. Claims made before the community rules keep their own end.
const noticeUntil = (createdMs) => createdMs + NOTICE_TREE_MS;
// The public notice shown on the tree: the latest open claim whose notice has not ended.
// claims: rows { status, notice_until (ms), abandoned }.
function publicNotice(claims, nowMs) {
  const open = (claims || []).filter((c) => c.status === 'notice' && c.notice_until > nowMs);
  if (!open.length) return null;
  const until = Math.max(...open.map((c) => c.notice_until));
  return { until, days_left: Math.ceil((until - nowMs) / DAY), abandoned: open.some((c) => c.abandoned), count: open.length };
}

// An objection: signed in, not by the claimant, while the claim is still open to one: the notice runs, the trial runs,
// or a vote is open. Times in ms; c = { status, claimant_email, notice_ms, trial_ms, vote_ms }.
function objectionBlock({ claim, email, nowMs, alreadyObjected }) {
  if (!email) return 'Cần đăng nhập bằng Google để góp ý.';
  if (!claim) return 'Không tìm thấy đơn.';
  if (norm(claim.claimant_email) === norm(email)) return 'Bạn là người nộp đơn.';
  if (alreadyObjected) return 'Bạn đã góp ý đơn này.';
  const open = (claim.status === 'notice' && claim.notice_ms > nowMs) || (claim.status === 'approved' && claim.trial_ms > nowMs)
    || (claim.status === 'voting' && claim.vote_ms > nowMs);
  if (!open) return 'Đơn này không còn nhận góp ý.';
  return null;
}

// A vote: one of the stakeholders (see eligibleVoter), on a claim in its vote, before the vote ends.
function voteBlock({ claim, eligible, choice, nowMs }) {
  if (!eligible) return 'Chỉ thành viên dòng họ, người nộp đơn và người góp ý mới bỏ phiếu.';
  if (!['grant', 'reject'].includes(choice)) return 'Chọn đồng ý giao quản lý hoặc không đồng ý.';
  if (!claim || claim.status !== 'voting' || !(claim.vote_ms > nowMs)) return 'Đơn này không còn đang bỏ phiếu.';
  return null;
}
// Stakeholders: active members of the family (any role), the claimant, the objectors and, for a profile claim, the
// person's current managers. All lower-case.
function eligibleVoter({ email, claimant, objectors, members }) {
  const e = norm(email);
  return !!e && (e === norm(claimant) || (objectors || []).map(norm).includes(e) || (members || []).map(norm).includes(e));
}

// ---- profile claims (PR B1): "Đây là tôi" (self, a living person) and "Tôi là con cháu người này" (descendant, a
// deceased person). Granted: the claimant manages that one person's profile (person_managers). Self: for good.
// Descendant: a 12-month trial. Notice: self 30 days, descendant 90 days (the same as a tree claim's notice for descendants).
const PERSON_KINDS = ['self', 'descendant'];
const PERSON_NOTICE_MS = { self: 30 * DAY, descendant: 90 * DAY };
const PERSON_TRIAL_MS = { self: null, descendant: TRIAL_MS };
const PERSON_RELATION = { self: 'self', descendant: 'con_chau' }; // stored as the claim's relation
const personNoticeUntil = (kind, createdMs) => createdMs + PERSON_NOTICE_MS[kind];
const personTrialUntil = (kind, nowMs) => (PERSON_TRIAL_MS[kind] == null ? null : nowMs + PERSON_TRIAL_MS[kind]);
// A manager row counts while it has no trial end or the trial has not ended (trialMs: epoch ms or null).
const managerActive = (trialMs, nowMs) => trialMs == null || trialMs > nowMs;

// Why a profile claim cannot be opened, or null. ctx: { kind, dead (the person is deceased), signedIn, hasOpen (this
// person already has an open claim by this account), alreadyManager (an active manager of this person already).
function personClaimBlock({ kind, dead, signedIn, hasOpen, alreadyManager }) {
  if (!signedIn) return 'Cần đăng nhập bằng Google để nhận quản lý hồ sơ.';
  if (!PERSON_KINDS.includes(kind)) return 'Chọn "Đây là tôi" hoặc "Tôi là con cháu người này".';
  if (kind === 'self' && dead) return 'Mục "Đây là tôi" chỉ dùng cho người còn sống.';
  if (kind === 'descendant' && !dead) return 'Mục "Tôi là con cháu người này" chỉ dùng cho người đã khuất.';
  if (alreadyManager) return 'Bạn đã quản lý hồ sơ này.';
  if (hasOpen) return 'Bạn đã có đơn đang chờ cho hồ sơ này.';
  return null;
}

// The tally of one vote. Fewer than QUORUM votes: granted (no quorum, a shared trial). Otherwise the larger side wins;
// a tie is granted as co-managers. Rejection needs a quorum and a strict majority, so existing managers are never
// removed by a small or split vote.
function tally(choices) {
  const grant = choices.filter((c) => c === 'grant').length;
  const reject = choices.filter((c) => c === 'reject').length;
  const base = { grant, reject, count: grant + reject };
  if (base.count < QUORUM) return { ...base, outcome: 'grant', rule: 'vote_no_quorum' };
  if (grant > reject) return { ...base, outcome: 'grant', rule: 'vote_grant' };
  if (reject > grant) return { ...base, outcome: 'reject', rule: 'vote_reject' };
  return { ...base, outcome: 'grant', rule: 'vote_tie' };
}

// The next due transition of one claim row (ms fields), or null. The rule engine applies it (claim-engine.js).
function dueKind(c, nowMs) {
  if (c.status === 'notice' && c.notice_ms <= nowMs) return { kind: 'grant', rule: 'no_objection' };
  if (c.status === 'voting' && c.vote_ms <= nowMs) return { kind: 'tally' };
  if (c.status === 'approved' && c.trial_ms != null && c.trial_ms <= nowMs) return { kind: 'trial_end' };
  return null;
}

const withdrawBlock = ({ claim, email }) => {
  if (!claim || norm(claim.claimant_email) !== norm(email)) return 'Chỉ người nộp đơn rút được.';
  if (claim.status !== 'notice') return 'Đơn này đã được xử lý.';
  return null;
};

// Moderation: an app admin removes a claim only for an illegal or privacy violation, with the reason.
function removeBlock({ claim, reason }) {
  if (!claim) return 'Không tìm thấy đơn.';
  if (claim.status === 'removed') return 'Đơn này đã được gỡ.';
  if (!REMOVE_REASONS.includes(reason)) return 'Lý do gỡ: vi phạm pháp luật (illegal) hoặc quyền riêng tư (privacy).';
  return null;
}

// The change a grant makes: the claimant becomes an owner (shown as Người quản lý). `existing` is the member row today
// (or null), so the history can say what the role was before. Nothing else in the tree changes.
function grantChange(existing) {
  return { role: 'owner', status: 'active', from: existing ? { role: existing.role, status: existing.status } : null };
}
// The change a recall makes: back to the membership before the grant; a row that did not exist is set removed.
function revertChange(prior) {
  return prior && prior.role ? { role: prior.role, status: prior.status || 'active' } : { role: null, status: 'removed' };
}

// Who may decide a join link (person_links) that is pending: only the owner or admin of the receiving tree. An app admin
// decides no link (PR B2): a tree with no manager is decided by the community rule (links-rules linkStage).
const canDecideLink = ({ roleB }) => roleB === 'owner' || roleB === 'admin';

// Owner death or inactivity for an owner row from the database: { deceased, baseline_ms }.
function ownerFacts({ person_data, deceased_email, email, last_seen_at, approved_at, created_at }) {
  const deceased = !!(person_data && isDead(person_data)) || !!deceased_email;
  const ms = (x) => (x ? new Date(x).getTime() : null);
  const baseline_ms = ms(last_seen_at) ?? ms(approved_at) ?? ms(created_at);
  return { email, deceased, baseline_ms };
}

module.exports = { DAY, NOTICE_TREE_MS, NOTICE_MS, TRIAL_MS, VOTE_MS, QUORUM, MIN_EVIDENCE, MAX_RELATION_NOTE, RELATIONS, REMOVE_REASONS,
  INACTIVE_MS, MAX_FILE_BYTES, FILE_TYPES, MAX_EVIDENCE, norm, isSystemEmail, appAdmins, isAppAdmin, treeState, claimable,
  claimBlock, relationBlock, evidenceBlock, noticeUntil, publicNotice, objectionBlock, voteBlock, eligibleVoter, tally,
  dueKind, withdrawBlock, removeBlock, grantChange, revertChange, canDecideLink, ownerFacts, routeClaim,
  PERSON_KINDS, PERSON_NOTICE_MS, PERSON_TRIAL_MS, PERSON_RELATION, personNoticeUntil, personTrialUntil, managerActive, personClaimBlock };
