// HTTP caching (principle §8 server load).
//   revalidate: per-user GET JSON reads get a strong ETag (sha256 of the body) and `private, no-cache`; a matching
//     If-None-Match answers 304 with no body. Sensitive routes (tokens, auth, secrets) keep `no-store` (noStore, or their own).
//   staticCache: web/ files. A versioned request (?v=<build> or a hashed name such as app.3f9a2c1b.js) is immutable for
//     a year; everything else (index.html, sw.js above all) is `no-cache` so a deploy is visible at once.
'use strict';
const crypto = require('crypto');

const etagOf = (body) => '"' + crypto.createHash('sha256').update(body).digest('base64url') + '"';
// If-None-Match: a list of tags (weak ones compare by value, RFC 9110 weak comparison) or *.
const matches = (inm, tag) => !!inm && inm.split(',').some((t) => { const x = t.trim(); return x === '*' || x.replace(/^W\//, '') === tag; });

function revalidate(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const plain = res.json.bind(res);
  res.json = (obj) => {
    if (res.statusCode !== 200) return plain(obj);
    const body = JSON.stringify(obj);
    const tag = etagOf(body);
    res.set({ ETag: tag, 'Cache-Control': 'private, no-cache' }).vary('Cookie');
    if (matches(req.get('if-none-match'), tag)) return res.status(304).end();
    // res.end, not res.send: this branch is the only 304 path (res.send would run its own freshness check).
    return res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(Buffer.byteLength(body)) }).end(body);
  };
  next();
}

const ALWAYS_FRESH = /(^|[\\/])(index\.html|sw\.js|book\.html)$/;
const HASHED = /\.[0-9a-f]{8,}\.(js|mjs|css|json|svg|png|jpg|webp|woff2?)$/;
const versioned = (req) => typeof req?.query?.v === 'string' && /^[\w.-]{1,64}$/.test(req.query.v);
function staticCache(res, p) {
  let cc = 'no-cache';
  if (!ALWAYS_FRESH.test(p) && (HASHED.test(p) || versioned(res.req))) cc = 'public, max-age=31536000, immutable';
  else if (/\.(png|jpg|svg|webmanifest)$/.test(p)) cc = 'public, max-age=3600';
  res.setHeader('Cache-Control', cc);
}

const noStore = (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };

module.exports = { revalidate, staticCache, noStore, etagOf };
