// Per-person invite links: pure rules (no database). The DB side is invites.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const I = require('../invite-rules');

test('a token is 32 random bytes as base64url, and only its sha256 is a stored value', () => {
  const t = I.makeToken();
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(t, 'base64url').length, 32);
  assert.notEqual(I.makeToken(), t);
  assert.equal(I.hashToken(t), crypto.createHash('sha256').update(t).digest('hex'));
  assert.equal(I.hashToken(t).length, 64);
  assert.ok(I.tokenOk(t));
  assert.ok(!I.tokenOk('short'), 'a short token is refused before any lookup');
  assert.ok(!I.tokenOk(42));
});

test('the link is the public address with the token in the hash (never a query)', () => {
  assert.equal(I.linkFor('https://example.test/', 'abc'), 'https://example.test/#/moi/abc');
});

test('create payload: defaults, the three expiries, 1 to 20 uses, two roles only', () => {
  assert.deepEqual(I.parseCreate({ label: ' Chú Ba ' }).value, { label: 'Chú Ba', role: 'member', days: 30, maxUses: 1 });
  for (const d of [7, 30, 90]) assert.equal(I.parseCreate({ label: 'a', days: d }).value.days, d);
  assert.equal(I.parseCreate({ label: 'a', days: 14 }).error, 'Hết hạn chọn 7, 30 hoặc 90 ngày');
  assert.equal(I.parseCreate({ label: 'a', max_uses: 20 }).value.maxUses, 20);
  assert.equal(I.parseCreate({ label: 'a', max_uses: 21 }).error, 'Số lần dùng từ 1 đến 20');
  assert.equal(I.parseCreate({ label: 'a', max_uses: 0 }).error, 'Số lần dùng từ 1 đến 20');
  assert.ok(I.parseCreate({ label: 'a', role: 'editor' }).value);
  assert.match(I.parseCreate({ label: 'a', role: 'admin' }).error, /Thành viên hoặc Biên tập viên/, 'never Quản trị');
  assert.match(I.parseCreate({ label: 'a', role: 'owner' }).error, /Thành viên hoặc Biên tập viên/);
});

test('create payload: label required, at most 60 characters; types are strict (no coercion)', () => {
  assert.ok(I.parseCreate({ label: 'a'.repeat(60) }).value);
  assert.equal(I.parseCreate({ label: 'a'.repeat(61) }).error, 'Tên gợi nhớ tối đa 60 ký tự');
  assert.equal(I.parseCreate({ label: '   ' }).error, 'Nhập tên gợi nhớ cho liên kết');
  assert.equal(I.parseCreate({}).error, 'Nhập tên gợi nhớ cho liên kết');
  assert.equal(I.parseCreate({ label: 'a', days: '30' }).error, 'Hết hạn chọn 7, 30 hoặc 90 ngày', 'a string is not a number');
  assert.equal(I.parseCreate({ label: 'a', max_uses: '2' }).error, 'Số lần dùng phải là số');
  assert.ok(I.parseCreate(null).error);
  assert.ok(I.parseCreate(['a']).error);
});

test('tolerant reader: unknown fields are ignored, not rejected', () => {
  const r = I.parseCreate({ label: 'Chú Ba', future_field: { x: 1 }, family: 'duong' });
  assert.deepEqual(r.value, { label: 'Chú Ba', role: 'member', days: 30, maxUses: 1 });
});

test('status: revoked wins, then used up, then expired, else active', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const base = { uses: 0, max_uses: 1, expires_at: new Date(now + 864e5), revoked_at: null };
  assert.equal(I.statusOf(base, now), 'active');
  assert.equal(I.statusOf({ ...base, uses: 1 }, now), 'used');
  assert.equal(I.statusOf({ ...base, expires_at: new Date(now - 1) }, now), 'expired');
  assert.equal(I.statusOf({ ...base, revoked_at: new Date(now) }, now), 'revoked');
  assert.equal(I.statusOf({ ...base, uses: 1, revoked_at: new Date(now) }, now), 'revoked');
  assert.equal(I.STATUS_LABEL.active, 'Đang dùng');
  assert.equal(I.STATUS_LABEL.used, 'Đã dùng hết');
  assert.equal(I.expiryFrom(7, now).getTime(), now + 7 * 864e5);
});

test('redactUrl hides the token in /moi/<token> and in token= parameters', () => {
  const tok = 'abcDEF_-123';
  assert.equal(I.redactUrl(`https://x/#/moi/${tok}`), 'https://x/#/moi/[redacted]');
  assert.equal(I.redactUrl(`/api/x?token=${tok}&a=1`), '/api/x?token=[redacted]&a=1');
  assert.ok(!I.redactUrl(`/moi/${tok}?t=${tok}`).includes(tok));
});

test('rate limits: peek 30 and redeem 20 per client per 15 minutes; the 31st peek is refused', () => {
  assert.equal(I.PEEK_LIMIT.max, 30);
  assert.equal(I.REDEEM_LIMIT.max, 20);
  const lim = I.peekLimiter();
  for (let i = 0; i < 30; i++) assert.equal(lim.hit('1.2.3.4').ok, true);
  const refused = lim.hit('1.2.3.4');
  assert.equal(refused.ok, false);
  assert.ok(refused.retryAfterSec > 0 && refused.retryAfterSec <= 900);
  assert.equal(lim.hit('5.6.7.8').ok, true, 'another client is not limited');
});
