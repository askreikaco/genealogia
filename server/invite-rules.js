// Per-person invite links (token in the link; only its sha256 is stored). Pure functions: no DB, no express.
// The DB side is invites.js. Payloads: a tolerant reader (unknown fields are dropped, not rejected); types are strict (zod).
'use strict';
const crypto = require('crypto');
const { z } = require('zod');
const { makeLimiter } = require('./elder-rules');

const ROLES = ['member', 'editor']; // never admin or owner: a link does not grant management
const DAYS = [7, 30, 90];
const DEFAULT_DAYS = 30;
const MAX_USES = 20;
const DEFAULT_USES = 1;
const LABEL_MAX = 60;
const GONE_MSG = 'Liên kết mời đã hết hạn hoặc bị thu hồi — xin ban quản trị gửi liên kết mới.';
const STATUS_LABEL = { active: 'Đang dùng', expired: 'Hết hạn', revoked: 'Đã thu hồi', used: 'Đã dùng hết' };

// 32 random bytes as base64url (43 characters). Only hashToken(token) is stored.
const makeToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const tokenOk = (t) => typeof t === 'string' && TOKEN_RE.test(t);
// The QR of a link: an SVG with a white background, a 4-module quiet zone and crisp edges (decoded in the e2e test).
const QR_OPTS = { type: 'svg', margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } };
const linkFor = (publicUrl, token) => `${String(publicUrl).replace(/\/+$/, '')}/#/moi/${token}`;

// Create payload. Missing optional fields take their defaults; a wrong type is an error (no coercion from strings).
const CreateSchema = z.object({
  label: z.string({ error: 'Nhập tên gợi nhớ cho liên kết' }).min(1, 'Nhập tên gợi nhớ cho liên kết').max(LABEL_MAX, `Tên gợi nhớ tối đa ${LABEL_MAX} ký tự`),
  role: z.enum(ROLES, { error: 'Vai trò chỉ là Thành viên hoặc Biên tập viên' }).default('member'),
  days: z.union(DAYS.map((d) => z.literal(d)), { error: 'Hết hạn chọn 7, 30 hoặc 90 ngày' }).default(DEFAULT_DAYS),
  max_uses: z.number({ error: 'Số lần dùng phải là số' }).int('Số lần dùng phải là số nguyên')
    .min(1, 'Số lần dùng từ 1 đến 20').max(MAX_USES, 'Số lần dùng từ 1 đến 20').default(DEFAULT_USES),
}).loose(); // loose: unknown fields are kept by zod and ignored here

// -> { value } | { error } (the error is the first problem, in Vietnamese, for the user).
function parseCreate(body) {
  const raw = body && typeof body === 'object' && !Array.isArray(body) ? { ...body } : {};
  if (typeof raw.label === 'string') raw.label = raw.label.trim();
  const r = CreateSchema.safeParse(raw);
  if (!r.success) return { error: r.error.issues[0]?.message || 'Thông tin không hợp lệ' };
  const { label, role, days, max_uses } = r.data;
  return { value: { label, role, days, maxUses: max_uses } };
}

// active | revoked | used | expired. Revoked wins; then used up; then the clock.
function statusOf(row, now = Date.now()) {
  if (row.revoked_at) return 'revoked';
  if (Number(row.uses) >= Number(row.max_uses)) return 'used';
  if (new Date(row.expires_at).getTime() <= now) return 'expired';
  return 'active';
}
const expiryFrom = (days, now = Date.now()) => new Date(now + days * 864e5);

// Log-safe copy of a URL or path: the token in /moi/<token> and in ?token= / &token= is replaced. Use it on anything
// that is logged with a request URL (there is no request access log in the app today).
function redactUrl(s) {
  return String(s).replace(/(\/moi\/)[^\s/?#&]+/g, '$1[redacted]').replace(/([?&](?:token|t)=)[^&\s#]+/gi, '$1[redacted]');
}

// Rate limits per client IP, fixed 15-minute window (the same limiter as the elder codes).
const PEEK_LIMIT = { max: 30, windowMs: 15 * 60e3 };
const REDEEM_LIMIT = { max: 20, windowMs: 15 * 60e3 };
const peekLimiter = () => makeLimiter(PEEK_LIMIT.max, PEEK_LIMIT.windowMs);
const redeemLimiter = () => makeLimiter(REDEEM_LIMIT.max, REDEEM_LIMIT.windowMs);

module.exports = {
  ROLES, DAYS, DEFAULT_DAYS, MAX_USES, DEFAULT_USES, LABEL_MAX, GONE_MSG, STATUS_LABEL, PEEK_LIMIT, REDEEM_LIMIT,
  CreateSchema, QR_OPTS, makeToken, hashToken, tokenOk, linkFor, parseCreate, statusOf, expiryFrom, redactUrl, peekLimiter, redeemLimiter,
};
