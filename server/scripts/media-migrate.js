#!/usr/bin/env node
// Copies the photos still held in Postgres to the media store (MEDIA_DRIVER, media-store.js). Dry run by default.
//   node scripts/media-migrate.js              -> counts and sizes, writes nothing
//   node scripts/media-migrate.js --apply      -> re-encodes each photo (EXIF/GPS strip), puts giapha/x/<yyyy>/<sha256>.webp,
//                                                 sets photos.media_key; bytes and mime are KEPT (rollback = unset MEDIA_DRIVER)
//   node scripts/media-migrate.js --drop-bytes -> after a verified --apply: bytes = null, mime = image/webp where the object is in the store
// Needs DATABASE_URL and the MEDIA_* env. Idempotent (content-addressed keys; a put of an existing key is a no-op).
'use strict';
const { Pool } = require('pg');
const MS = require('../media-store');
const { reencode } = require('../photo-routes');

async function main(argv = process.argv.slice(2)) {
  const apply = argv.includes('--apply'); const drop = argv.includes('--drop-bytes');
  const store = MS.fromEnv();
  if (!store) throw new Error('MEDIA_DRIVER is not set');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const out = { mode: drop ? 'drop-bytes' : apply ? 'apply' : 'dry-run', todo: 0, bytes: 0, done: 0, failed: [], dropped: 0 };
  try {
    if (drop) {
      const { rows } = await pool.query('select id, media_key from photos where media_key is not null and bytes is not null');
      for (const r of rows) if (await store.has(r.media_key)) { await pool.query("update photos set bytes = null, mime = 'image/webp' where id = $1 and media_key = $2", [r.id, r.media_key]); out.dropped++; }
      return out;
    }
    const { rows: ids } = await pool.query('select id, length(bytes)::int n from photos where media_key is null and bytes is not null order by at');
    out.todo = ids.length; out.bytes = ids.reduce((a, r) => a + r.n, 0);
    if (!apply) return out;
    for (const { id } of ids) {
      try {
        const { rows: [p] } = await pool.query('select bytes, at from photos where id = $1', [id]);
        const img = await reencode(p.bytes);
        const key = MS.keyFor('giapha', 'x', img.buf, 'webp', new Date(p.at));
        await store.put(key, img.buf);
        await pool.query('update photos set media_key = $2 where id = $1 and media_key is null', [id, key]);
        out.done++;
      } catch (e) { out.failed.push({ id, error: e.message }); }
    }
    return out;
  } finally { await pool.end(); }
}

if (require.main === module) main().then((o) => console.log(JSON.stringify(o)), (e) => { console.error(e.message); process.exit(1); });
module.exports = { main };
