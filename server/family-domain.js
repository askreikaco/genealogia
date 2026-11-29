// App 2b: a family on its own domain. Pure rules only: normalise and validate a domain, make the verification token, check the
// DNS TXT record, and read the Host header. The routes live in server.js (PATCH /api/families/:ref, POST .../domain/verify,
// and the "/" redirect). Trust: only the request's Host header, compared with the stored domain (never X-Forwarded-Host).
'use strict';
const crypto = require('crypto');
const dns = require('dns');

const LABEL_RE = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

// The host of a PUBLIC_URL (our own address), lowercase, or null.
function ownHost(publicUrl) {
  try { const s = String(publicUrl || '').trim(); return s ? new URL(s).hostname.toLowerCase() : null; } catch { return null; }
}

// { ok: true, domain } (domain null = none) or { ok: false, error } (a message for the manager).
// A pasted scheme and path are dropped; a port, IP address, localhost, wildcard or our own host are refused.
function normalizeDomain(input, own = null) {
  const fail = (error) => ({ ok: false, error });
  let s = String(input ?? '').trim().toLowerCase();
  if (!s) return { ok: true, domain: null };
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  if (!s) return fail('Tên miền không hợp lệ.');
  if (/[@*\[\]\s]/.test(s)) return fail('Tên miền không hợp lệ. Không dùng dấu @, *, khoảng trắng hay ngoặc vuông.');
  if (s.includes(':')) return fail('Tên miền không được kèm cổng (:port).');
  if (s.includes('*')) return fail('Không dùng ký tự đại diện (*) trong tên miền.');
  if (IPV4_RE.test(s)) return fail('Dùng tên miền, không dùng địa chỉ IP.');
  if (s.length > 253) return fail('Tên miền quá dài.');
  if (s === 'localhost' || s.endsWith('.localhost')) return fail('Không dùng localhost làm tên miền.');
  if (own && s === own) return fail('Tên miền này là địa chỉ của chính máy chủ Gia Phả.');
  const labels = s.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL_RE.test(l))) return fail('Tên miền không hợp lệ. Ví dụ: giaphadoan.vn');
  if (!/[a-z]/.test(labels[labels.length - 1])) return fail('Tên miền không hợp lệ. Phần cuối không được toàn số.');
  return { ok: true, domain: s };
}

const newToken = () => crypto.randomBytes(16).toString('hex');
const txtName = (domain) => `_giapha.${domain}`;
const txtValue = (token) => `giapha-verify=${token}`;

const FD = {
  // The resolver the check uses; a test replaces it. Read at call time, so the replacement takes effect at once.
  resolveTxt: (name) => dns.promises.resolveTxt(name),
  // { verified, reason }: reason is 'ok' | 'mismatch' (records but no match) | 'missing' (no record) | 'timeout' | 'error'.
  async checkTxt({ domain, token, timeoutMs = 5000 }) {
    const want = txtValue(token);
    let timer;
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), timeoutMs); });
    try {
      const records = await Promise.race([FD.resolveTxt(txtName(domain)), timeout]);
      const hit = (records || []).some((chunks) => (Array.isArray(chunks) ? chunks.join('') : String(chunks)) === want);
      return hit ? { verified: true, reason: 'ok' } : { verified: false, reason: 'mismatch' };
    } catch (e) {
      if (e.code === 'TIMEOUT') return { verified: false, reason: 'timeout' };
      if (e.code === 'ENODATA' || e.code === 'ENOTFOUND') return { verified: false, reason: 'missing' };
      return { verified: false, reason: 'error' };
    } finally { clearTimeout(timer); }
  },
  normalizeDomain, newToken, txtName, txtValue, ownHost,
  // The Host header without its port, lowercase ('' when absent). Never X-Forwarded-Host.
  hostOf: (req) => String(req.headers.host || '').trim().toLowerCase().replace(/:\d+$/, ''),
};
module.exports = FD;

// The Host header without its port, lowercase ('' when absent).
const hostOf = (req) => String(req.headers.host || '').trim().toLowerCase().replace(/:\d+$/, '');

