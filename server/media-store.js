// Central media store on a CDN host: one interface, two drivers. fs = a local disk (MEDIA_ROOT, served by nginx);
// s3 = an S3-compatible bucket later (stub: the move is config only once it is written). Keys are content-addressed and immutable:
//   <app>/<p|x>/<yyyy>/<sha256>.<ext>   p = public (nginx serves it to anyone), x = private (nginx secure_link only).
// Only the app API writes here (no client writes).
// URL = CDN_BASE + '/' + key, e.g. https://cdn.example.org/a/giapha/x/2026/<sha256>.webp (nginx: location ^~ /a/ with
// alias <MEDIA_ROOT>/). Env: MEDIA_DRIVER (unset = off: photos stay in Postgres, same-origin), MEDIA_ROOT (required for fs),
// CDN_BASE (required, e.g. https://cdn.example.org/a), MEDIA_LINK_SECRET (>= 32 random bytes, kept secret; never logged),
// MEDIA_QUOTA_MB (per app; 0 or unset = no quota), MEDIA_DISK_WARN_PCT (85: log + /healthz), MEDIA_DISK_REFUSE_PCT (92: puts refused).
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const KEY_RE = /^[a-z][a-z0-9-]{1,30}\/[px]\/\d{4}\/[0-9a-f]{64}\.(webp|jpg)$/;
const TTL_S = 600;
const MIN_SECRET_BYTES = 32;
const MIME = { webp: 'image/webp', jpg: 'image/jpeg' };

class MediaError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// <app>/<vis>/<yyyy>/<sha256 of the bytes>.<ext>
function keyFor(app, vis, buf, ext = 'webp', now = new Date()) {
  const k = `${app}/${vis}/${now.getUTCFullYear()}/${crypto.createHash('sha256').update(buf).digest('hex')}.${ext}`;
  if (!KEY_RE.test(k)) throw new MediaError(400, 'bad media key');
  return k;
}
const checkKey = (k) => { if (!KEY_RE.test(String(k))) throw new MediaError(400, 'bad media key'); return k; };
const publicKey = (k) => checkKey(k).replace(/^([^/]+)\/x\//, '$1/p/');

// nginx recipe: secure_link $arg_md5,$arg_expires; secure_link_md5 "$secure_link_expires$uri <secret>";
// md5 = base64url(md5(expires + uri + ' ' + secret)) without '=' padding. The secret is LAST.
function linkHash(expires, uri, secret) {
  return crypto.createHash('md5').update(`${expires}${uri} ${secret}`).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

let weakSecretLogged = false;
function makeSigner({ baseUrl, secret }) {
  if (!baseUrl) throw new Error('CDN_BASE is required when MEDIA_DRIVER is set');
  const u = new URL(String(baseUrl));
  const origin = u.origin; const prefix = u.pathname.replace(/\/+$/, ''); // '/a'
  return {
    publicUrl: (key) => `${origin}${prefix}/${checkKey(key)}`,
    signedUrl(key, { ttl = TTL_S, now = Date.now() } = {}) {
      if (!secret || Buffer.byteLength(secret) < MIN_SECRET_BYTES) {
        if (!weakSecretLogged) { weakSecretLogged = true; console.error(`media: MEDIA_LINK_SECRET missing or shorter than ${MIN_SECRET_BYTES} bytes; private links are refused`); }
        throw new MediaError(503, 'media link secret not configured');
      }
      const uri = `${prefix}/${checkKey(key)}`; // exactly nginx's $uri: /a/giapha/x/<yyyy>/<sha256>.webp
      const expires = Math.floor(now / 1000) + ttl;
      return `${origin}${uri}?md5=${linkHash(expires, uri, secret)}&expires=${expires}`;
    },
  };
}

// ---- fs driver: files 0640, dirs 0750, written atomically (tmp + rename); a put of an existing key is a no-op ----
function fsDriver({ root, quotaBytes = 0, warnPct = 85, refusePct = 92, statfs = (p) => fsp.statfs(p), ...sign }) {
  if (!root) throw new Error('MEDIA_ROOT is required when MEDIA_DRIVER=fs');
  const ROOT = path.resolve(root);
  const usage = new Map(); // app -> bytes, walked once then kept up to date by put/delete
  const file = (key) => path.join(ROOT, ...checkKey(key).split('/'));
  async function walk(dir) {
    let n = 0;
    let ents = [];
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return 0; throw e; }
    for (const e of ents) { const p = path.join(dir, e.name); n += e.isDirectory() ? await walk(p) : e.isFile() ? (await fsp.stat(p)).size : 0; }
    return n;
  }
  async function used(app) { if (!usage.has(app)) usage.set(app, await walk(path.join(ROOT, app))); return usage.get(app); }
  let warned = false;
  async function disk() {
    const s = await statfs(ROOT);
    const pct = s.blocks ? Math.round((1 - s.bavail / s.blocks) * 1000) / 10 : 0;
    const warn = pct >= warnPct; const refuse = pct >= refusePct;
    if (warn && !warned) console.error(`media: disk ${pct}% used on ${ROOT} (warn at ${warnPct}%, uploads refused at ${refusePct}%)`);
    warned = warn;
    return { disk_used_pct: pct, disk_warn: warn, disk_refuse: refuse };
  }
  return {
    driver: 'fs',
    ...makeSigner(sign),
    async has(key) { try { await fsp.access(file(key)); return true; } catch { return false; } },
    async put(key, buf) {
      const f = file(key);
      const app = key.split('/')[0];
      if (await this.has(key)) return { key, size: buf.length, existed: true };
      if (quotaBytes > 0 && (await used(app)) + buf.length > quotaBytes) throw new MediaError(507, 'media quota exceeded');
      await fsp.mkdir(ROOT, { recursive: true, mode: 0o750 });
      if ((await disk()).disk_refuse) throw new MediaError(507, 'media disk full');
      await fsp.mkdir(path.dirname(f), { recursive: true, mode: 0o750 });
      const tmp = `${f}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      await fsp.writeFile(tmp, buf, { mode: 0o640, flag: 'wx' });
      await fsp.chmod(tmp, 0o640); // umask-proof
      await fsp.rename(tmp, f);
      usage.set(app, (await used(app)) + buf.length);
      return { key, size: buf.length, existed: false };
    },
    async get(key) { try { return await fsp.readFile(file(key)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    async delete(key) {
      const f = file(key);
      try { const { size } = await fsp.stat(f); await fsp.unlink(f); const app = key.split('/')[0]; if (usage.has(app)) usage.set(app, usage.get(app) - size); return true; }
      catch (e) { if (e.code === 'ENOENT') return false; throw e; }
    },
    async health() { return { driver: 'fs', ...(await disk()) }; },
  };
}

// ---- s3 driver: stub behind the same interface (an S3-compatible bucket later: config only once this is written) ----
function s3Driver(sign) {
  const no = async () => { throw new MediaError(501, 'media driver s3 is not implemented yet'); };
  return { driver: 's3', ...makeSigner(sign), has: no, put: no, get: no, delete: no, async health() { return { driver: 's3' }; } };
}

function createStore(o = {}) {
  if (o.driver === 'fs') return fsDriver(o);
  if (o.driver === 's3') return s3Driver(o);
  throw new Error(`unknown MEDIA_DRIVER ${o.driver}`);
}

// The store for the current env, or null when MEDIA_DRIVER is unset (feature off). Rebuilt when the env changes.
let cached = null; let cachedSig = null;
function fromEnv(env = process.env) {
  const sig = [env.MEDIA_DRIVER, env.MEDIA_ROOT, env.CDN_BASE, env.MEDIA_LINK_SECRET, env.MEDIA_QUOTA_MB, env.MEDIA_DISK_WARN_PCT, env.MEDIA_DISK_REFUSE_PCT].join('\0');
  if (sig === cachedSig) return cached;
  cached = env.MEDIA_DRIVER ? createStore({
    driver: env.MEDIA_DRIVER, root: env.MEDIA_ROOT, baseUrl: env.CDN_BASE, secret: env.MEDIA_LINK_SECRET,
    quotaBytes: Math.max(0, Number(env.MEDIA_QUOTA_MB) || 0) * 1024 * 1024, warnPct: Number(env.MEDIA_DISK_WARN_PCT) || 85, refusePct: Number(env.MEDIA_DISK_REFUSE_PCT) || 92,
  }) : null;
  cachedSig = sig; // only after a valid config: a missing MEDIA_ROOT/CDN_BASE throws on every call, never caches as off
  return cached;
}

module.exports = { createStore, fromEnv, keyFor, publicKey, linkHash, MediaError, MIME, KEY_RE, TTL_S, MIN_SECRET_BYTES };
