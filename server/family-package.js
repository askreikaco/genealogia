// Family package (.giapha.zip, PR 1a of the data-portability plan): the format, not the database.
// Layout: manifest.json (format, version, family, schema, counts, privacy notes, the sha256 of every file), data/<table>.json
// (one file per table, rows as the database has them, ids as they are on the source server), media/<sha256>.<ext>
// (photo and emblem bytes, one file per distinct image). package-routes.js reads and writes the database side.
// This module is pure: it builds the zip from rows and checks a zip before anything is written.
'use strict';
const crypto = require('crypto');
const { writeZip, readZip } = require('./zip-store');

const FORMAT = 'giapha-package';
const VERSION = 1;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
// Order matters for the import: families first, persons before everything that points at a person.
const DATA_FILES = ['family', 'persons', 'relations', 'places', 'person_places', 'sources', 'events', 'stories',
  'person_photos', 'field_variants', 'consistency_ignores', 'suggestions', 'media'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const PHOTO_URL = /\/api\/photos\/([0-9a-f]{24})\b/g;

class PackageError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const jsonBuf = (v) => Buffer.from(JSON.stringify(v), 'utf8');

// Exact-match id remap, deep. Strings like '/api/photos/<id>' are rewritten inside the text. Anything unknown is kept
// as it is (the importer reports unknown references separately).
function remapDeep(v, ids, photos) {
  if (typeof v === 'string') {
    if (ids.has(v)) return ids.get(v);
    if (photos && v.includes('/api/photos/')) return v.replace(PHOTO_URL, (m, id) => (photos.has(id) ? `/api/photos/${photos.get(id)}` : m));
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => remapDeep(x, ids, photos));
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = remapDeep(v[k], ids, photos); return o; }
  return v;
}

// Photo ids the family's rows point at ('/api/photos/<id>' anywhere in its data): the import needs them all.
function photoIdsIn(rows) {
  const found = new Set();
  const walk = (v) => {
    if (typeof v === 'string') { for (const m of v.matchAll(PHOTO_URL)) found.add(m[1]); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(rows);
  return found;
}

// opts: { family, source_server, exported_at, schema, privacy: {viewer_role, living, suggestions, origin}, notes: [],
//         tables: { name: rows[] } (keys from DATA_FILES, 'media' excluded), media: [{ id, kind, mime, bytes: Buffer }] }
function buildPackage(opts) {
  const entries = []; const files = [];
  const media = []; const seen = new Map();
  for (const m of opts.media || []) {
    const ext = EXT[m.mime]; if (!ext) throw new PackageError(`Kiểu ảnh không xuất được: ${m.mime}`, 500);
    const h = sha256(m.bytes); const path = `media/${h}.${ext}`;
    if (!seen.has(path)) { seen.set(path, true); entries.push({ name: path, data: m.bytes }); files.push({ path, sha256: h, bytes: m.bytes.length }); }
    media.push({ id: m.id, kind: m.kind, mime: m.mime, file: path });
  }
  const counts = {};
  for (const name of DATA_FILES) {
    if (name === 'media') continue;
    const rows = opts.tables[name] ?? (name === 'family' ? [] : []);
    counts[name] = rows.length;
    const buf = jsonBuf(rows); const path = `data/${name}.json`;
    entries.push({ name: path, data: buf }); files.push({ path, sha256: sha256(buf), bytes: buf.length });
  }
  const mediaBuf = jsonBuf(media); entries.push({ name: 'data/media.json', data: mediaBuf });
  files.push({ path: 'data/media.json', sha256: sha256(mediaBuf), bytes: mediaBuf.length });
  counts.media = media.length;
  const manifest = {
    format: FORMAT, version: VERSION, exported_at: opts.exported_at, source_server: opts.source_server,
    family: opts.family, schema: opts.schema, counts, privacy: opts.privacy, notes: opts.notes || [], files, media,
  };
  entries.unshift({ name: 'manifest.json', data: jsonBuf(manifest) });
  return writeZip(entries);
}

// Reads and checks a package. Returns { manifest, data: { name: rows }, media: Map(path -> Buffer), counts }.
// Every file must be listed in the manifest with its size and sha256; an unlisted file or a mismatch is refused.
function parsePackage(buf) {
  let zip;
  try { zip = readZip(buf); } catch (e) { throw new PackageError(e.message || 'Tệp zip hỏng.'); }
  const mf = zip.get('manifest.json');
  if (!mf) throw new PackageError('Gói thiếu manifest.json.');
  let manifest;
  try { manifest = JSON.parse(mf.toString('utf8')); } catch { throw new PackageError('manifest.json không đọc được.'); }
  if (!manifest || manifest.format !== FORMAT) throw new PackageError('Không phải gói dòng họ (giapha-package).');
  if (!Number.isInteger(manifest.version) || manifest.version > VERSION) throw new PackageError('Phiên bản gói mới hơn máy chủ này.');
  if (!Array.isArray(manifest.files)) throw new PackageError('manifest không có danh sách tệp.');
  const listed = new Map(manifest.files.map((f) => [f.path, f]));
  if (listed.size !== manifest.files.length) throw new PackageError('manifest có tệp trùng.');
  for (const name of zip.keys()) {
    if (name === 'manifest.json') continue;
    const f = listed.get(name);
    if (!f) throw new PackageError(`Tệp không có trong manifest: ${name}`);
    const bytes = zip.get(name);
    if (bytes.length !== f.bytes || bytes.length > MAX_FILE_BYTES) throw new PackageError(`Sai kích thước tệp: ${name}`);
    if (sha256(bytes) !== f.sha256) throw new PackageError(`Sai mã sha256 (tệp bị sửa hoặc hỏng): ${name}`);
  }
  for (const f of manifest.files) if (!zip.has(f.path)) throw new PackageError(`Thiếu tệp: ${f.path}`);
  const data = {};
  for (const name of DATA_FILES) {
    if (name === 'media') continue;
    const b = zip.get(`data/${name}.json`);
    if (!b) throw new PackageError(`Thiếu data/${name}.json`);
    let rows; try { rows = JSON.parse(b.toString('utf8')); } catch { throw new PackageError(`data/${name}.json không phải JSON.`); }
    if (!Array.isArray(rows)) throw new PackageError(`data/${name}.json phải là danh sách.`);
    if (manifest.counts?.[name] !== rows.length) throw new PackageError(`Số dòng không khớp manifest: ${name}`);
    data[name] = rows;
  }
  const mediaList = zip.get('data/media.json') ? JSON.parse(zip.get('data/media.json').toString('utf8')) : [];
  if (!Array.isArray(mediaList)) throw new PackageError('data/media.json không hợp lệ.');
  const media = new Map();
  for (const m of mediaList) {
    if (!zip.has(m.file)) throw new PackageError(`Thiếu ảnh: ${m.file}`);
    media.set(m.file, zip.get(m.file));
  }
  return { manifest, data: { ...data, media: mediaList }, media };
}

module.exports = { FORMAT, VERSION, DATA_FILES, PackageError, buildPackage, parsePackage, remapDeep, photoIdsIn, sha256 };
