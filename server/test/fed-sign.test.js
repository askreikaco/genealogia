// Federation F1a: the signature helper (fed-sign.js), pure: no database, no network.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const SIG = require('../fed-sign');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
const KID = 'https://gia-pha.example.test/.well-known/giapha';
const BODY = '{"family":{"uid":"x"},"items":[],"next":null}';

test('sign then verify: the exact bytes pass, with the key as object or PEM', () => {
  const h = SIG.sign(BODY, privateKey, KID);
  assert.match(h, /^keyId="https:\/\/gia-pha\.example\.test\/\.well-known\/giapha", alg="ed25519", sig="[A-Za-z0-9+/=]+"$/);
  assert.equal(SIG.verify(BODY, h, publicKey), true);
  assert.equal(SIG.verify(Buffer.from(BODY), h, PEM, KID), true);
});

test('one changed byte fails: in the body, a space, or the signature itself', () => {
  const h = SIG.sign(BODY, privateKey, KID);
  assert.equal(SIG.verify(BODY.replace('"x"', '"y"'), h, PEM), false);
  assert.equal(SIG.verify(BODY + ' ', h, PEM), false, 'a trailing space is a change too');
  const b = Buffer.from(BODY); b[5] ^= 1;
  assert.equal(SIG.verify(b, h, PEM), false, 'one bit');
  const sig = /sig="([^"]+)"/.exec(h)[1];
  const flipped = Buffer.from(sig, 'base64'); flipped[0] ^= 1;
  assert.equal(SIG.verify(BODY, h.replace(sig, flipped.toString('base64')), PEM), false, 'a changed signature');
});

test('another key, another keyId, another algorithm, or a broken header: refused', () => {
  const h = SIG.sign(BODY, privateKey, KID);
  const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
  assert.equal(SIG.verify(BODY, h, other), false, 'other key');
  assert.equal(SIG.verify(BODY, h, PEM, 'https://elsewhere.example.test/.well-known/giapha'), false, 'keyId names another server');
  assert.equal(SIG.verify(BODY, h.replace('ed25519', 'rsa'), PEM), false, 'alg');
  assert.equal(SIG.verify(BODY, undefined, PEM), false);
  assert.equal(SIG.verify(BODY, '', PEM), false);
  assert.equal(SIG.verify(BODY, 'keyId="a"', PEM), false, 'no sig');
  assert.equal(SIG.verify(BODY, h, 'not a key'), false, 'bad key text does not throw');
  assert.equal(SIG.verify(BODY, h + 'x', PEM), false, 'junk after the header');
  assert.equal(SIG.verify(BODY, 'keyId="' + 'k'.repeat(400) + '", alg="ed25519", sig="AAAA"', PEM), false, 'oversized keyId');
});

test('keyIdFor: the well-known address of the server, no doubled slash', () => {
  assert.equal(SIG.keyIdFor('https://a.example.test/'), 'https://a.example.test/.well-known/giapha');
  assert.equal(SIG.keyIdFor('https://a.example.test'), 'https://a.example.test/.well-known/giapha');
});
