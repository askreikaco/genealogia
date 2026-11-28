// Federation F1b: pure rules of the subscriber side (fed-remote.js): addresses, the SSRF guard, backoff, item checks.
// No database, no network.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../fed-remote');

test('addresses: @slug@host, a tree URL, a feed URL; https only outside tests', () => {
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'test';
    assert.deepEqual(R.parseAddress('@duong-tu@127.0.0.1:3090'), { origin: 'http://127.0.0.1:3090', slug: 'duong-tu' });
    assert.deepEqual(R.parseAddress('http://127.0.0.1:3090/#/duong/tree'), { origin: 'http://127.0.0.1:3090', slug: 'duong' });
    const uid = '1b2c3d4e-0000-4000-8000-000000000001';
    assert.deepEqual(R.parseAddress(`http://127.0.0.1:3090/fed/families/${uid}/feed`), { origin: 'http://127.0.0.1:3090', uid });
    process.env.NODE_ENV = 'production';
    assert.deepEqual(R.parseAddress('@duong@gia-pha.example.test'), { origin: 'https://gia-pha.example.test', slug: 'duong' });
    assert.throws(() => R.parseAddress('http://gia-pha.example.test/duong'), /https/);
    assert.throws(() => R.parseAddress('https://user:pw@gia-pha.example.test/duong'), /https|đăng nhập|https/);
    assert.throws(() => R.parseAddress('https://gia-pha.example.test/'), /tên dòng họ/);
    assert.throws(() => R.parseAddress(''), /Cần địa chỉ/);
  } finally { process.env.NODE_ENV = prev; }
});

test('SSRF guard outside tests: loopback, private, link-local and http addresses are refused; public https passes', async () => {
  const g = (u, resolve) => R.guardUrl(u, { testMode: false, resolve });
  for (const bad of ['http://93.184.216.34/x', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://192.168.1.9/x',
    'https://169.254.169.254/latest', 'https://172.16.4.4/x', 'https://[::1]/x', 'https://[fc00::1]/x', 'https://[::ffff:10.1.2.3]/x', 'https://user@93.184.216.34/x']) {
    await assert.rejects(g(bad), (e) => e instanceof R.FedError && e.status === 403 || e.status === 403 || /https|nội bộ|đăng nhập/.test(e.message), bad);
  }
  await g('https://93.184.216.34/x');
  // a name that resolves to a private address is refused too
  await assert.rejects(g('https://feed.example.test/x', async () => [{ address: '10.1.2.3', family: 4 }]), /nội bộ/);
  await assert.rejects(g('https://feed.example.test/x', async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]), /nội bộ/);
  await g('https://feed.example.test/x', async () => [{ address: '93.184.216.34', family: 4 }]);
  assert.equal(R.isBlockedIp('8.8.8.8'), false);
  assert.equal(R.isBlockedIp('100.64.1.1'), true);
});

test('backoff: 1 h after the first failure, doubling, at most 24 h; a copy with no failure is always due', () => {
  assert.equal(R.backoffMs(0), 0);
  assert.equal(R.backoffMs(1), 3600e3);
  assert.equal(R.backoffMs(2), 2 * 3600e3);
  assert.equal(R.backoffMs(4), 8 * 3600e3);
  assert.equal(R.backoffMs(12), 24 * 3600e3);
  const now = Date.parse('2026-11-28T10:00:00Z');
  assert.equal(R.isDue({ fail_count: 0 }, now), true);
  assert.equal(R.isDue({ fail_count: 2, last_fail_at: new Date(now - 3600e3) }, now), false, 'still inside 2 h');
  assert.equal(R.isDue({ fail_count: 2, last_fail_at: new Date(now - 2 * 3600e3) }, now), true);
});

test('items: bad shapes are skipped; the order is sources, people, events and stories, links last', () => {
  const U = '1b2c3d4e-0000-4000-8000-0000000000aa';
  const items = [
    { kind: 'relation', uid: U, links: [] },
    { kind: 'event', id: 'E1', person_uid: U, type: 'mat' },
    { kind: 'person', uid: U, data: { name: 'A' } },
    { kind: 'source', id: 'D1', title: 'Sách' },
    { kind: 'person', uid: 'not-a-uuid', data: {} },
    { kind: 'living-person', uid: U },
    { kind: 'person', uid: U, deleted: true },
    { kind: 'story', id: 'S1', person_uid: U },
  ];
  assert.equal(R.checkItem(items[4]), 'person');
  assert.equal(R.checkItem(items[5]), 'kind');
  assert.equal(R.checkItem(items[6]), null, 'a person tombstone is fine');
  assert.deepEqual(R.orderItems(items).map((i) => i.kind + (i.deleted ? '-del' : '')), ['source', 'person', 'person-del', 'event', 'story', 'relation']);
});
