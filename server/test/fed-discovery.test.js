// Federation discovery: /.well-known/giapha and /fed/server are one document; a remote whose proxy 404s .well-known is
// still followed through /fed/server, and its signed feed verifies with the key it published there. No database, no network:
// fetch is replaced by a router over a fixed set of answers.
'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const R = require('../fed-remote');
const SIG = require('../fed-sign');

const ORIGIN = 'https://gia-pha.example.test';
const UID = '6f1c2a3e-4b5d-4e6f-8a9b-0c1d2e3f4a5b';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
const WK = { software: 'genealogia', version: 'test', server_url: ORIGIN, public_key: PEM, feed: `${ORIGIN}/fed/families/{uid}/feed`,
  inbox: `${ORIGIN}/fed/inbox`, moved: [], families: [{ uid: UID, slug: 'ho-test', name: 'Họ thử' }] };
const FEED = Buffer.from(JSON.stringify({ family: { name: 'Họ thử' }, items: [], next: null }), 'utf8');
const FEED_HEADER = SIG.sign(FEED, privateKey, SIG.keyIdFor(ORIGIN));

// answers: path -> { status, body (string|Buffer), headers }. A path not listed answers 404.
function withAnswers(answers, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const p = new URL(url).pathname;
    const a = answers[p] || { status: 404, body: 'not found' };
    const headers = { 'content-type': a.type || 'application/json', ...(a.headers || {}) };
    return new Response(a.body, { status: a.status, headers });
  };
  return Promise.resolve().then(fn).finally(() => { globalThis.fetch = real; });
}
const json = (o) => ({ status: 200, body: JSON.stringify(o) });

test('the paths: the well-known document and /fed/server are the same, the well-known first', () => {
  assert.deepEqual(R.DISCOVERY_PATHS, ['/.well-known/giapha', '/fed/server']);
});

test('discovery: a remote that 404s .well-known is followed through /fed/server; the same JSON gives the same result', async () => {
  const direct = await withAnswers({ '/.well-known/giapha': json(WK) }, () => R.fetchWellKnown(ORIGIN));
  const viaFed = await withAnswers({ '/fed/server': json(WK) }, () => R.fetchWellKnown(ORIGIN));
  assert.deepEqual(viaFed, direct, 'identical documents give identical results');
  assert.equal(viaFed.public_key, PEM);
  assert.equal(viaFed.home, ORIGIN);
});

test('discovery: a non-JSON well-known answer falls through to /fed/server', async () => {
  const got = await withAnswers({ '/.well-known/giapha': { status: 200, body: '<html>proxy</html>', type: 'text/html' }, '/fed/server': json(WK) },
    () => R.fetchWellKnown(ORIGIN));
  assert.equal(got.public_key, PEM);
});

test('discovery: a remote serving neither path gets one clear error (502)', async () => {
  await assert.rejects(withAnswers({}, () => R.fetchWellKnown(ORIGIN)), (e) => e instanceof R.FedError && e.status === 502
    && /\/fed\/server/.test(e.message));
});

test('discovery: a server error on .well-known is final (no fallback)', async () => {
  let asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => { asked.push(new URL(url).pathname); return new Response('boom', { status: 500 }); };
  try {
    await assert.rejects(R.fetchWellKnown(ORIGIN), (e) => e instanceof R.FedError && e.status === 502);
  } finally { globalThis.fetch = real; }
  assert.deepEqual(asked, ['/.well-known/giapha']);
});

test('a remote found through /fed/server: its signed feed page verifies with the key it published there', async () => {
  await withAnswers({ '/fed/server': json(WK), [`/fed/families/${UID}/feed`]: { status: 200, body: FEED, type: 'application/json',
    headers: { [SIG.HEADER]: FEED_HEADER } } }, async () => {
    const wk = await R.fetchWellKnown(ORIGIN);
    const page = await R.fetchFeedPage({ home: ORIGIN, uid: UID, since: 0, publicKey: wk.public_key });
    assert.equal(page.family.name, 'Họ thử');
  });
});
