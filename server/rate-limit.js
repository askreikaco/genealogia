// Per-actor rate limit on /api/ (principle §8 server load): one token bucket per signed-in account (per IP for a guest)
// and per class. write = POST/PUT/PATCH/DELETE; export = GEDCOM and package downloads and export jobs; search = a
// typed query (?q=) on the search reads. Over the limit: 429 with Retry-After (seconds).
// Not limited: /api/ops (offline sync, its own cadence), /api/login (its own limiter), /healthz (not under /api/),
// job status polling and plain reads. Limits per minute from GP_RATE_WRITE / GP_RATE_EXPORT / GP_RATE_SEARCH;
// under NODE_ENV=test they are off unless set (tests send bursts from one account).
'use strict';

const envLimit = (name, dflt) => {
  const v = process.env[name];
  if (v !== undefined && v !== '') return Math.max(0, Number(v) || 0);
  return process.env.NODE_ENV === 'test' ? 0 : dflt; // 0 = off
};
const LIMITS = { write: envLimit('GP_RATE_WRITE', 60), export: envLimit('GP_RATE_EXPORT', 10), search: envLimit('GP_RATE_SEARCH', 30) };
const EXEMPT = /^\/api\/(ops|login|version|test\/)/;
const EXPORT = /^\/api\/(gedcom(\/jobs)?|persons\/[^/]+\/gedcom|families\/[^/]+\/package(\/jobs)?)$/;
const SEARCH = /^\/api\/(families|places|links\/search)$/;

function classOf(req) {
  const p = req.path;
  if (!p.startsWith('/api/') || EXEMPT.test(p)) return null;
  if (EXPORT.test(p)) return 'export';
  if (req.method === 'GET' || req.method === 'HEAD') return SEARCH.test(p) && String(req.query.q || '').trim() ? 'search' : null;
  return req.method === 'OPTIONS' ? null : 'write';
}

const buckets = new Map(); // class|actor -> { tokens, at }
// Takes one token; returns 0 when allowed, else the seconds until one is back.
function take(key, perMin, now = Date.now()) {
  if (buckets.size > 20000) buckets.clear();
  const rate = perMin / 60e3; // tokens per ms
  const b = buckets.get(key) || { tokens: perMin, at: now };
  b.tokens = Math.min(perMin, b.tokens + (now - b.at) * rate); b.at = now;
  buckets.set(key, b);
  if (b.tokens >= 1) { b.tokens -= 1; return 0; }
  return Math.max(1, Math.ceil((1 - b.tokens) / rate / 1000));
}

// actorOf(req): a stable account key, or null for a guest (then the IP is the key).
const middleware = (actorOf) => (req, res, next) => {
  const cls = classOf(req);
  const max = cls ? LIMITS[cls] : 0;
  if (!max) return next();
  let actor = null; try { actor = actorOf(req); } catch {}
  const wait = take(`${cls}|${actor ? 'a:' + actor : 'ip:' + req.ip}`, max);
  if (!wait) return next();
  res.set('Retry-After', String(wait));
  return res.status(429).json({ error: 'Quá nhiều yêu cầu. Thử lại sau ít phút.' });
};

module.exports = { middleware, classOf, take, LIMITS, buckets };
