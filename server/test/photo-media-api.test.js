// POST/GET /api/photos with the media store off (today: bytes in Postgres, same-origin) and on (MEDIA_DRIVER=fs in a temp
// root): re-encode on upload, non-images refused, key shape + files, public -> CDN URL, private -> signed URL, guest 404,
// /healthz media field. Needs a SCRATCH database (GP_TEST_DATABASE_URL); skipped otherwise.
'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `phm-${TAG}`;
const CODE = 'phm-code-' + crypto.randomBytes(4).toString('hex');
const LIVING = `N${TAG}liv1`; const DEAD = `N${TAG}dead1`;
const FIX = fs.readFileSync(path.join(__dirname, 'fixtures', 'gps-exif.jpg'));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'phm-cdn-'));
const SECRET = crypto.randomBytes(32).toString('hex');
const MEDIA_ENV = { MEDIA_DRIVER: 'fs', MEDIA_ROOT: ROOT, CDN_BASE: 'https://cdn.example.org/a', MEDIA_LINK_SECRET: SECRET };
let base, pool, close, editorCookie;
const ids = [];

const flag = (on) => { for (const [k, v] of Object.entries(MEDIA_ENV)) { if (on) process.env[k] = v; else delete process.env[k]; } };
async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const b = Buffer.from(await r.arrayBuffer()); let json = null; try { json = JSON.parse(b.toString()); } catch {}
  return { status: r.status, json, buf: b, headers: r.headers };
}
const upload = (data) => call('POST', `/api/photos?family=${FAM}`, { data }, editorCookie);
const dataUrl = (mime, b) => `data:${mime};base64,${b.toString('base64')}`;
const idOf = (url) => /^\/api\/photos\/([0-9a-f]{24})$/.exec(url)[1];

test.before(async () => {
  if (skip) return;
  flag(false);
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.EDITORS = `Tester:${FAM}:${crypto.createHash('sha256').update(CODE).digest('hex')}`;
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Thử kho ảnh','public')", [FAM]);
  await pool.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4), ($5,$2,$6,$4)', [
    LIVING, FAM, { name: 'Người Sống', sex: 'm', gen: 4, birth_date: '5/3/1962', born: '1962' }, 'test',
    DEAD, { name: 'Người Mất', sex: 'f', gen: 3, born: '1900', died: '1970' }]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  const login = await call('POST', '/api/login', { code: CODE });
  editorCookie = login.headers.get('set-cookie').split(';')[0];
});
test.after(async () => {
  flag(false);
  if (skip || !pool) return;
  if (close) await close();
  await pool.query('delete from photos where id = any($1)', [ids]);
  await pool.query('delete from persons where family_id=$1', [FAM]);
  await pool.query('delete from families where id=$1', [FAM]);
  await pool.end();
  fs.rmSync(ROOT, { recursive: true, force: true });
});

test('flag off: upload is re-encoded to WebP (no EXIF) and stored in Postgres; the same-origin route serves it', { skip }, async () => {
  flag(false);
  const up = await upload(dataUrl('image/jpeg', FIX));
  assert.equal(up.status, 200, up.buf.toString());
  const id = idOf(up.json.url); ids.push(id);
  const { rows: [row] } = await pool.query('select mime, bytes, media_key from photos where id=$1', [id]);
  assert.equal(row.mime, 'image/webp'); assert.equal(row.media_key, null);
  assert.ok(!row.bytes.includes('SECRET-ARTIST') && !row.bytes.includes('Exif') && !row.bytes.includes('<script>'));
  await pool.query('update persons set data = data || $2 where id=$1', [DEAD, { photo: up.json.url }]);
  const g = await call('GET', up.json.url);
  assert.equal(g.status, 200);
  assert.equal(g.headers.get('content-type'), 'image/webp');
  assert.deepEqual(g.buf, row.bytes);
  assert.equal((await call('GET', '/healthz')).json.media, undefined, 'no media field when off');
});

test('non-images are refused (flag off and on): text, SVG, a lying data URL', { skip }, async () => {
  for (const on of [false, true]) {
    flag(on);
    assert.equal((await upload(dataUrl('image/png', Buffer.from('not an image at all')))).status, 400);
    assert.equal((await upload(dataUrl('image/svg+xml', Buffer.from('<svg/>')))).status, 400);
    assert.equal((await upload('data:text/html;base64,' + Buffer.from('<script>1</script>').toString('base64'))).status, 400);
  }
  flag(false);
});

test('flag on: upload puts giapha/x/<yyyy>/<sha256>.webp (0640, no EXIF), bytes null; public -> CDN URL, private -> signed URL', { skip }, async () => {
  flag(true);
  const up = await upload(dataUrl('image/jpeg', FIX));
  assert.equal(up.status, 200, up.buf.toString());
  const id = idOf(up.json.url); ids.push(id);
  const { rows: [row] } = await pool.query('select mime, bytes, media_key from photos where id=$1', [id]);
  assert.equal(row.bytes, null);
  assert.equal(row.mime, 'image/webp');
  assert.match(row.media_key, new RegExp(`^giapha/x/${new Date().getUTCFullYear()}/[0-9a-f]{64}\\.webp$`));
  const file = path.join(ROOT, ...row.media_key.split('/'));
  const stored = fs.readFileSync(file);
  assert.equal(path.basename(file, '.webp'), crypto.createHash('sha256').update(stored).digest('hex'), 'content-addressed');
  assert.equal(fs.statSync(file).mode & 0o777, 0o640);
  assert.ok(!stored.includes('SECRET-ARTIST') && !stored.includes('Exif') && !stored.includes('POLYGLOT'));

  // nothing shows it yet: 404 for everyone
  assert.equal((await call('GET', up.json.url, undefined, editorCookie)).status, 404);

  // a living person's photo: members only -> the editor gets a signed private link, a guest 404
  await pool.query('update persons set data = data || $2 where id=$1', [LIVING, { photo: up.json.url }]);
  const pr = await call('GET', up.json.url, undefined, editorCookie);
  assert.equal(pr.status, 302);
  assert.equal(pr.headers.get('cache-control'), 'private, no-store');
  const su = new URL(pr.headers.get('location'));
  assert.equal(su.origin + su.pathname, `https://cdn.example.org/a/${row.media_key}`);
  const exp = Number(su.searchParams.get('expires'));
  assert.ok(Math.abs(exp - (Date.now() / 1000 + 600)) < 5, '10 minutes');
  assert.equal(su.searchParams.get('md5'), crypto.createHash('md5').update(`${exp}/a/${row.media_key} ${SECRET}`).digest('base64url'));
  assert.equal((await call('GET', up.json.url)).status, 404, 'guest: 404');
  assert.equal(fs.existsSync(file.replace('/x/', '/p/')), false, 'not published');

  // a deceased person's photo in a public family: guest-visible -> the stable public CDN URL, copied to p/
  await pool.query('update persons set data = data - \'photo\' where id=$1', [LIVING]);
  await pool.query('update persons set data = data || $2 where id=$1', [DEAD, { photo: up.json.url }]);
  const pu = await call('GET', up.json.url);
  assert.equal(pu.status, 302);
  assert.equal(pu.headers.get('location'), `https://cdn.example.org/a/${row.media_key.replace('/x/', '/p/')}`);
  assert.deepEqual(fs.readFileSync(file.replace('/x/', '/p/')), stored);

  const h = (await call('GET', '/healthz')).json;
  assert.equal(h.media.driver, 'fs');
  assert.equal(typeof h.media.disk_used_pct, 'number');
  assert.equal(typeof h.media.disk_warn, 'boolean');
  flag(false);
});

test('flag on: a legacy photo (bytes, no media_key) is still served from Postgres', { skip }, async () => {
  flag(false);
  const up = await upload(dataUrl('image/jpeg', FIX)); const id = idOf(up.json.url); ids.push(id);
  await pool.query('update persons set data = data || $2 where id=$1', [DEAD, { photo: up.json.url }]);
  flag(true);
  const g = await call('GET', up.json.url);
  assert.equal(g.status, 200);
  assert.equal(g.headers.get('content-type'), 'image/webp');
  flag(false);
});

test('flag on, disk at the refuse threshold: upload answers 507 with a Vietnamese message', { skip }, async () => {
  flag(true); process.env.MEDIA_DISK_REFUSE_PCT = '0.0001'; process.env.MEDIA_DISK_WARN_PCT = '0.0001';
  try {
    const fresh = await require('sharp')({ create: { width: 3, height: 3, channels: 3, background: '#' + TAG } }).png().toBuffer(); // a new key
    const r = await upload(dataUrl('image/png', fresh));
    assert.equal(r.status, 507);
    assert.match(r.json.error, /Kho ảnh đã đầy/);
  } finally { delete process.env.MEDIA_DISK_REFUSE_PCT; delete process.env.MEDIA_DISK_WARN_PCT; flag(false); }
});
