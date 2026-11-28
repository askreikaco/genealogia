// Signatures for federation messages (F1a: the public feed; F1b: subscribers verify with the same helper).
// Header: GP-Signature: keyId="<PUBLIC_URL>/.well-known/giapha", alg="ed25519", sig="<base64>"
// The signature is over the exact bytes of the body as sent, so a sender signs the string it puts on the wire.
// Pure: no database, no network. Keys are Node KeyObjects or PEM text.
'use strict';
const crypto = require('crypto');

const HEADER = 'GP-Signature';
const ALG = 'ed25519';
const SIG_MAX = 200;   // base64 of a 64-byte Ed25519 signature is 88 characters
const KEYID_MAX = 300;

function keyIdFor(serverUrl) { return `${String(serverUrl).replace(/\/+$/, '')}/.well-known/giapha`; }

// The header value for body (string or Buffer) signed with privateKey (KeyObject or PEM).
function sign(body, privateKey, keyId) {
  const key = typeof privateKey === 'string' ? crypto.createPrivateKey(privateKey) : privateKey;
  const sig = crypto.sign(null, toBuf(body), key).toString('base64');
  return `keyId="${keyId}", alg="${ALG}", sig="${sig}"`;
}

// Reads the key="value" pairs of a header value. null when the header is malformed.
function parse(header) {
  if (typeof header !== 'string' || header.length > 1000) return null;
  const out = {};
  const re = /\s*(\w+)="([^"]*)"\s*(?:,|$)/y;
  let pos = 0;
  while (pos < header.length) {
    re.lastIndex = pos;
    const m = re.exec(header);
    if (!m) return null;
    out[m[1]] = m[2];
    pos = re.lastIndex;
  }
  return out;
}

// true only when the header is well formed, names ed25519, (when expectedKeyId is given) the same keyId, and the
// signature checks out for these exact body bytes with publicKey (KeyObject or PEM). Never throws.
function verify(body, header, publicKey, expectedKeyId) {
  try {
    const p = parse(header);
    if (!p || p.alg !== ALG || !p.keyId || !p.sig) return false;
    if (p.keyId.length > KEYID_MAX || p.sig.length > SIG_MAX) return false;
    if (expectedKeyId !== undefined && p.keyId !== expectedKeyId) return false;
    const key = typeof publicKey === 'string' ? crypto.createPublicKey(publicKey) : publicKey;
    if (key.asymmetricKeyType !== ALG) return false;
    const sig = Buffer.from(p.sig, 'base64');
    if (sig.length !== 64) return false;
    return crypto.verify(null, toBuf(body), key, sig);
  } catch {
    return false;
  }
}

function toBuf(x) { return Buffer.isBuffer(x) ? x : Buffer.from(String(x), 'utf8'); }

module.exports = { HEADER, ALG, keyIdFor, sign, verify, parse };
