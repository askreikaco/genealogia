// media-store.js (no DB): fs driver put/get/delete, modes, quota, disk warn/refuse, the nginx secure_link recipe,
// the weak-secret refusal, the env flag, the s3 stub. Plus the re-encode (EXIF/GPS/polyglot strip) and the cookie rule.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const MS = require('../media-store');
const { reencode } = require('../photo-routes');

const SECRET = crypto.randomBytes(32).toString('base64url'); // 43 chars
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
const statfsAt = (pct) => async () => ({ blocks: 1000, bavail: 1000 - pct * 10 });
const fsStore = (o = {}) => MS.createStore({ driver: 'fs', root: tmp(), baseUrl: 'https://cdn.example.org/a', secret: SECRET, statfs: statfsAt(50), ...o });
const buf = (s) => Buffer.from(s);

test('key shape: <app>/<p|x>/<yyyy>/<sha256>.webp, content-addressed; publicKey swaps x for p', () => {
  const b = buf('abc');
  const k = MS.keyFor('giapha', 'x', b, 'webp', new Date('2026-12-01T00:00:00Z'));
  assert.equal(k, `giapha/x/2026/${crypto.createHash('sha256').update(b).digest('hex')}.webp`);
  assert.equal(MS.publicKey(k), k.replace('/x/', '/p/'));
  assert.throws(() => MS.publicKey('giapha/x/2026/../../etc/passwd'), /bad media key/);
});

test('fs driver: put/get/delete in a temp dir; files 0640, dirs 0750; a second put is a no-op', async () => {
  const s = fsStore();
  const k = MS.keyFor('giapha', 'x', buf('one'));
  const r1 = await s.put(k, buf('one'));
  assert.equal(r1.existed, false);
  assert.deepEqual(await s.get(k), buf('one'));
  assert.equal((await s.put(k, buf('one'))).existed, true);
  assert.equal(await s.has(k), true);
  assert.equal(await s.delete(k), true);
  assert.equal(await s.get(k), null);
  assert.equal(await s.delete(k), false);
});

test('fs driver: modes 0640 / 0750 under the root', async () => {
  const root = tmp(); const s = fsStore({ root });
  const k = MS.keyFor('giapha', 'p', buf('modes'));
  await s.put(k, buf('modes'));
  const f = path.join(root, ...k.split('/'));
  assert.equal(fs.statSync(f).mode & 0o777, 0o640);
  assert.equal(fs.statSync(path.dirname(f)).mode & 0o777, 0o750);
  assert.equal(fs.readdirSync(path.dirname(f)).length, 1, 'no tmp file left behind');
});

test('quota: a put over MEDIA_QUOTA_MB is refused with 507; existing usage counts', async () => {
  const root = tmp();
  const pre = MS.keyFor('giapha', 'x', buf('x'.repeat(600)));
  await fsStore({ root }).put(pre, buf('x'.repeat(600)));
  const s = fsStore({ root, quotaBytes: 1000 }); // a fresh store walks the 600 bytes already there
  await assert.rejects(s.put(MS.keyFor('giapha', 'x', buf('y'.repeat(500))), buf('y'.repeat(500))), (e) => e.status === 507 && /quota/.test(e.message));
  await s.put(MS.keyFor('giapha', 'x', buf('z'.repeat(300))), buf('z'.repeat(300)));
  assert.equal((await s.put(pre, buf('x'.repeat(600)))).existed, true, 'an existing key never counts twice');
});

test('disk: warns (log + health) at 85%, refuses puts at 92%; both env-configurable', async () => {
  const errs = []; const orig = console.error; console.error = (m) => errs.push(String(m));
  try {
    assert.deepEqual(await fsStore({ statfs: statfsAt(84) }).health(), { driver: 'fs', disk_used_pct: 84, disk_warn: false, disk_refuse: false });
    const w = fsStore({ statfs: statfsAt(86) });
    assert.equal((await w.health()).disk_warn, true);
    assert.match(errs.join('\n'), /disk 86% used/);
    await w.put(MS.keyFor('giapha', 'x', buf('ok')), buf('ok')); // warn only: still accepted
    const r = fsStore({ statfs: statfsAt(92) });
    assert.equal((await r.health()).disk_refuse, true);
    await assert.rejects(r.put(MS.keyFor('giapha', 'x', buf('no')), buf('no')), (e) => e.status === 507 && /disk full/.test(e.message));
    const env = MS.fromEnv({ MEDIA_DRIVER: 'fs', MEDIA_ROOT: tmp(), CDN_BASE: 'https://cdn.example.org/a', MEDIA_DISK_WARN_PCT: '60', MEDIA_DISK_REFUSE_PCT: '70' });
    const h = await env.health();
    assert.equal(typeof h.disk_used_pct, 'number');
    assert.equal(h.disk_warn, h.disk_used_pct >= 60);
    assert.equal(h.disk_refuse, h.disk_used_pct >= 70);
  } finally { console.error = orig; }
});

test('signedUrl: the nginx secure_link_md5 recipe "$secure_link_expires$uri <secret>" (secret LAST), 10 min, $uri incl. /a', () => {
  const s = fsStore();
  const k = `giapha/x/2026/${'a'.repeat(64)}.webp`;
  const now = Date.UTC(2026, 11, 1, 12, 0, 0);
  const u = new URL(s.signedUrl(k, { now }));
  const expires = Math.floor(now / 1000) + 600;
  assert.equal(u.origin + u.pathname, `https://cdn.example.org/a/${k}`);
  assert.equal(u.searchParams.get('expires'), String(expires));
  const uri = `/a/${k}`;
  const b64u = (x) => crypto.createHash('md5').update(x).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(u.searchParams.get('md5'), b64u(`${expires}${uri} ${SECRET}`), 'expires, then $uri, a space, then the secret');
  assert.notEqual(u.searchParams.get('md5'), b64u(`${SECRET} ${expires}${uri}`), 'secret first is NOT the recipe');
  assert.notEqual(u.searchParams.get('md5'), b64u(`${expires}/${k} ${SECRET}`), 'the $uri includes the /a prefix');
  assert.match(u.searchParams.get('md5'), /^[A-Za-z0-9_-]{22}$/, 'base64url, no padding');
  // a fixed vector, so a change in order or encoding fails even if the helper above changed with it
  assert.equal(MS.linkHash(1764590400, '/a/giapha/x/2026/f.webp', 's'.repeat(32)),
    crypto.createHash('md5').update('1764590400/a/giapha/x/2026/f.webp ' + 's'.repeat(32)).digest('base64url'));
  assert.equal(s.publicUrl(MS.publicKey(k)), `https://cdn.example.org/a/giapha/p/2026/${'a'.repeat(64)}.webp`);
});

test('signedUrl: refuses (and logs once) with a secret shorter than 32 bytes or none', () => {
  const errs = []; const orig = console.error; console.error = (m) => errs.push(String(m));
  try {
    const k = `giapha/x/2026/${'b'.repeat(64)}.webp`;
    for (const secret of ['x'.repeat(31), '', undefined]) assert.throws(() => fsStore({ secret }).signedUrl(k), (e) => e.status === 503);
    assert.ok(errs.filter((m) => /MEDIA_LINK_SECRET/.test(m)).length <= 1, 'logged at most once');
    assert.ok(!errs.join('').includes('x'.repeat(31)), 'never logs the secret');
    assert.ok(fsStore({ secret: 'y'.repeat(32) }).signedUrl(k));
  } finally { console.error = orig; }
});

test('flag: MEDIA_DRIVER unset = no store (same-origin as today); s3 is a stub behind the same interface', async () => {
  assert.equal(MS.fromEnv({}), null);
  const s3 = MS.fromEnv({ MEDIA_DRIVER: 's3', CDN_BASE: 'https://cdn.example.org/a', MEDIA_LINK_SECRET: SECRET });
  for (const m of ['put', 'get', 'delete', 'has']) assert.equal(typeof s3[m], 'function');
  await assert.rejects(s3.put('giapha/x/2026/' + 'c'.repeat(64) + '.webp', buf('a')), (e) => e.status === 501);
  assert.throws(() => MS.fromEnv({ MEDIA_DRIVER: 'ftp' }), /unknown MEDIA_DRIVER/);
  // no built-in host or path: both are required once the flag is on, and a bad config never reads as "off"
  assert.throws(() => MS.fromEnv({ MEDIA_DRIVER: 'fs', CDN_BASE: 'https://cdn.example.org/a' }), /MEDIA_ROOT is required/);
  assert.throws(() => MS.fromEnv({ MEDIA_DRIVER: 'fs', MEDIA_ROOT: tmp() }), /CDN_BASE is required/);
  assert.throws(() => MS.fromEnv({ MEDIA_DRIVER: 'fs', MEDIA_ROOT: '' , CDN_BASE: 'https://cdn.example.org/a' }), /MEDIA_ROOT is required/);
});

// ---- re-encode ----
const FIX = fs.readFileSync(path.join(__dirname, 'fixtures', 'gps-exif.jpg')); // 16x12 JPEG, EXIF Make/Artist + GPS IFD, HTML after EOI

test('re-encode: a JPEG with GPS EXIF and a trailing HTML payload comes out as WebP with no EXIF and no payload', async () => {
  const sharp = require('sharp');
  const inMeta = await sharp(FIX).metadata();
  assert.ok(inMeta.exif && FIX.includes('SECRET-ARTIST') && FIX.includes('<script>'), 'fixture carries EXIF and a polyglot tail');
  assert.ok(inMeta.exif.includes(Buffer.from([0x25, 0x88])) || inMeta.exif.includes(Buffer.from([0x88, 0x25])), 'fixture has a GPS IFD pointer (0x8825)');
  const out = await reencode(FIX);
  assert.equal(out.mime, 'image/webp');
  const m = await sharp(out.buf).metadata();
  assert.equal(m.format, 'webp');
  assert.equal(m.exif, undefined, 'no EXIF in the output');
  assert.equal(m.xmp, undefined);
  for (const s of ['Exif', 'SECRET-ARTIST', 'GPSPHONE', '<script>', 'POLYGLOT']) assert.ok(!out.buf.includes(s), `${s} is gone`);
  assert.deepEqual([m.width, m.height], [16, 12]);
});

test('re-encode: non-images are rejected (text, SVG, GIF, truncated JPEG)', async () => {
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const svg = buf('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><script>alert(1)</script></svg>');
  for (const b of [buf('hello, not an image'), svg, gif, FIX.subarray(0, 40)]) await assert.rejects(reencode(b), (e) => e.status === 400);
});

// ---- cookies: host-only (no Domain attribute) on every app cookie ----
test('cookies: no app cookie sets a Domain attribute (host-only, never a parent domain)', () => {
  const dir = path.join(__dirname, '..');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  const hits = []; let n = 0;
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const line of src.split('\n')) {
      if (/Set-Cookie|res\.cookie\(|clearCookie\(/.test(line)) { n++; if (/domain\s*[=:]/i.test(line)) hits.push(`${f}: ${line.trim()}`); }
    }
  }
  assert.ok(n >= 10, `found the cookie writers (${n})`);
  assert.deepEqual(hits, []);
});
