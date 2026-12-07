// Photo upload + media-store serving (mounted by server.js before its GET /api/photos/:id).
// Every upload is re-encoded server-side to WebP (sharp): EXIF/GPS/XMP/ICC and any trailing or polyglot payload are
// dropped, since only decoded pixels are written back. Only JPEG/PNG/WebP input is accepted.
// Records keep the same-origin reference /api/photos/<id> in both modes, so the access rule (server.js photoAccess) is
// unchanged. MEDIA_DRIVER unset: the bytes stay in Postgres and server.js serves them as before. MEDIA_DRIVER set: the
// bytes go to the media store (media-store.js) under giapha/x/<yyyy>/<sha256>.webp, and GET answers 302 to
//   a photo a guest may see  -> its public CDN URL giapha/p/<yyyy>/<sha256>.webp (copied from x/ on first view)
//   any other allowed viewer -> a 10-minute nginx secure_link URL to giapha/x/...
//   anyone else              -> 404 (same as today).
'use strict';
const crypto = require('crypto');
const MS = require('./media-store');

const APP = 'giapha';
const IN_FORMATS = new Set(['jpeg', 'png', 'webp']);
const MAX_IN = 600 * 1024;

// Buffer -> { buf, mime } (WebP, no metadata). Throws a 400 for anything that does not decode as JPEG/PNG/WebP.
async function reencode(input) {
  const sharp = require('sharp');
  let meta;
  try { meta = await sharp(input, { limitInputPixels: 40e6 }).metadata(); } catch { throw new MS.MediaError(400, 'not an image'); }
  if (!IN_FORMATS.has(meta.format)) throw new MS.MediaError(400, 'not an image');
  try {
    const buf = await sharp(input, { limitInputPixels: 40e6, failOn: 'error' }).rotate() // apply EXIF orientation, then it is gone
      .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer(); // sharp writes no metadata unless asked (no keepMetadata/withMetadata)
    return { buf, mime: 'image/webp' };
  } catch { throw new MS.MediaError(400, 'not an image'); }
}

function mount(app, { pool, need, actorName, photoAccess, express, reencode: re = reencode }) {
  app.post('/api/photos', need('editor'), express.json({ limit: '1mb' }), async (req, res, next) => {
    try {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.data || ''));
      if (!m) return res.status(400).json({ error: 'Ảnh không hợp lệ.' });
      const raw = Buffer.from(m[2], 'base64');
      if (raw.length > MAX_IN) return res.status(413).json({ error: 'Ảnh quá lớn (tối đa 600 KB).' });
      let img;
      try { img = await re(raw); } catch (e) { if (e.status === 400) return res.status(400).json({ error: 'Ảnh không hợp lệ.' }); throw e; }
      const id = crypto.randomBytes(12).toString('hex');
      const store = MS.fromEnv();
      if (store) {
        const key = MS.keyFor(APP, 'x', img.buf);
        try { await store.put(key, img.buf); } catch (e) { if (e.status === 507) return res.status(507).json({ error: 'Kho ảnh đã đầy, tạm thời chưa tải ảnh lên được. Vui lòng báo người quản lý.' }); throw e; }
        await pool.query('insert into photos (id, mime, bytes, media_key, by_user) values ($1,$2,null,$3,$4)', [id, img.mime, key, actorName(req.who)]);
      } else {
        await pool.query('insert into photos (id, mime, bytes, by_user) values ($1,$2,$3,$4)', [id, img.mime, img.buf, actorName(req.who)]);
      }
      res.json({ url: `/api/photos/${id}` });
    } catch (e) { next(e); }
  });

  // Flag on and the photo is in the media store: redirect. Otherwise fall through to server.js (bytes from Postgres).
  app.get('/api/photos/:id', async (req, res, next) => {
    try {
      const store = MS.fromEnv();
      if (!store || !/^[0-9a-f]{24}$/.test(req.params.id)) return next();
      const { rows } = await pool.query('select media_key from photos where id=$1', [req.params.id]);
      if (!rows.length || !rows[0].media_key) return next();
      const access = await photoAccess(req, req.params.id);
      if (!access.allowed) return res.status(404).end();
      const xKey = rows[0].media_key;
      if (access.open) {
        const pKey = MS.publicKey(xKey);
        let published = await store.has(pKey);
        if (!published) {
          const b = await store.get(xKey); if (!b) return res.status(404).end();
          try { await store.put(pKey, b); published = true; } catch (e) { if (e.status !== 507) throw e; } // disk/quota full: signed link instead
        }
        if (published) return res.set('Cache-Control', 'public, max-age=300').redirect(302, store.publicUrl(pKey)); // short: visibility can change
      }
      return res.set('Cache-Control', 'private, no-store').redirect(302, store.signedUrl(xKey));
    } catch (e) { next(e); }
  });
}

// /healthz field: null when the feature is off.
async function health() {
  const store = MS.fromEnv();
  if (!store) return null;
  try { return await store.health(); } catch { return { driver: store.driver, error: 'statfs failed' }; }
}

module.exports = { mount, reencode, health };
