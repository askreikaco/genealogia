// Family custom URL (slug) rules shared by the server (server.js loads this module for PATCH /api/families/:ref) and the web
// settings page (app.js, Cài đặt dòng họ › Thông tin). Pure functions: no DOM, no database. The uniqueness check against
// other families and their old addresses needs the database, so the server does it (slugTakenError in server.js).
//
// The permanent link is https://<host>/#/t/<short uid>: the first 12 hex characters of the family's uid without
// dashes. An address that looks like a uid (full or short) is refused, so a permanent link can never name another family.

// Top-level names the app uses for its own pages (web/js/app.js views, the More menu, the login and the book). An address
// with one of these names would be read as that page, so it is refused.
export const RESERVED = Object.freeze([
  'tat-ca', 't', 'api', 'admin', 'help', 'www', 'login', 'book', 'static', 'assets', 'vendor', 'sw', 'manifest',
  'tree', 'list', 'map', 'stats', 'export', 'more', 'settings', 'review', 'members', 'join', 'mine', 'lich', 'gio', 'tin', 'tin-sua',
  'person', 'sua', 'them', 'su-kien', 'relpath', 'place', 'country', 'ho', 'id', 'kind', 'sub', 'offer', 'trusted', 'suggest',
  'verify', 'consistency', 'gop-y', 'bieu-quyet', 'nguoi-hieu-dinh', 'nguoi-ke-nhiem', 'nguon-tai-lieu', 'nhan-quan-ly',
  'nhap-goi', 'theo-doi', 'thung-rac', 'cai-dat-dong-ho', 'tai-khoan', 'dang-nhap-2fa', 'lap-gia-pha', 'cach-goi', 'doi-chi',
  'vai-tro', 'lich-su', 'lich-su-thay-doi',
]);
import { SLUG_COPY as C } from './slug-vi.js';

export const SLUG_MIN = 3;
export const SLUG_MAX = 40;
// Old custom URLs redirect forever and are never released to another family.
// Changes: at most SLUG_MAX_CHANGES counted changes per family, at least SLUG_COOLDOWN_DAYS between counted changes.
// The first SLUG_FREE_DAYS after the family is created are free (typo fixes): they neither count nor wait.
export const SLUG_MAX_CHANGES = 2;
export const SLUG_COOLDOWN_DAYS = 30;
export const SLUG_FREE_DAYS = 7;
const DAY = 86400000;

// dd/mm/yyyy in Vietnam time (UTC+7), for "Đổi lần tiếp theo sau dd/mm/yyyy."
export function fmtVnDay(ms) {
  const d = new Date(ms + 7 * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

// What a family may still do with its custom URL. changes: the family's counted changes, [{ at }] (any order).
// Returns { free, left, nextAt, blocked } where blocked is the Vietnamese reason (null when a change is allowed now).
export function slugAllowance({ createdAt, changes = [], now = Date.now() }) {
  const at = changes.map((c) => new Date(c.at).getTime()).sort((a, b) => a - b);
  const left = Math.max(0, SLUG_MAX_CHANGES - at.length);
  const free = now < new Date(createdAt).getTime() + SLUG_FREE_DAYS * DAY;
  if (free) return { free: true, left, nextAt: null, blocked: null };
  if (left === 0) return { free: false, left, nextAt: null, blocked: C.errLimit };
  const last = at.length ? at[at.length - 1] : 0;
  const nextAt = last ? last + SLUG_COOLDOWN_DAYS * DAY : 0;
  if (nextAt > now) return { free: false, left, nextAt, blocked: C.errCooldown(fmtVnDay(nextAt)) };
  return { free: false, left, nextAt: null, blocked: null };
}

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHORT_UID_LIKE = /^[0-9a-f]{12}$/;
export const SHORT_UID_LEN = 12;

// The permanent short form of a uid: its first 12 hex characters, no dashes ('' when there is no uid).
export const shortUid = (uid) => String(uid || '').replace(/-/g, '').toLowerCase().slice(0, SHORT_UID_LEN);

// Checks the form of an address (not whether it is free). Returns { ok: true } or { ok: false, error } (copy from slug-vi.js).
export function checkSlugForm(slug) {
  const s = typeof slug === 'string' ? slug : '';
  if (!s) return { ok: false, error: C.errEmpty };
  if (s.length < SLUG_MIN) return { ok: false, error: C.errShort(SLUG_MIN) };
  if (s.length > SLUG_MAX) return { ok: false, error: C.errLong(SLUG_MAX) };
  if (!/^[a-z0-9-]+$/.test(s)) return { ok: false, error: C.errChars };
  if (RESERVED.includes(s)) return { ok: false, error: C.errReserved };
  if (UUID_LIKE.test(s) || SHORT_UID_LIKE.test(s)) return { ok: false, error: C.errUidLike };
  return { ok: true };
}

// The custom URL shown under the field: host and path, e.g. "<host>/#/duong".
export const slugUrlText = (host, slug) => `${host}/#/${slug}`;
