// Minimal ZIP (store only, no compression, no encryption, no zip64) for family packages (family-package.js).
// Stored entries only keeps the package small to audit and dependency-free (no zip library). Reading refuses anything
// it cannot check: a compressed or encrypted entry, a path that leaves the package, a duplicate name, or sizes past the limits.
'use strict';
const zlib = require('zlib');

const SIG_LOCAL = 0x04034b50, SIG_CENTRAL = 0x02014b50, SIG_END = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const MAX_ENTRIES = 1000;
const MAX_TOTAL = 64 * 1024 * 1024;

const crc32 = (buf) => zlib.crc32 ? zlib.crc32(buf) >>> 0 : crcSlow(buf);
let table = null;
function crcSlow(buf) {
  if (!table) { table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } }
  let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// entries: [{ name, data: Buffer }] -> Buffer. Dates are fixed (1980-01-01) so the same entries give the same bytes.
function writeZip(entries) {
  if (entries.length > MAX_ENTRIES) throw new Error('zip: too many entries');
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; const DOS_TIME = 0;
  const parts = []; const central = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'); const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(SIG_LOCAL, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(FLAG_UTF8, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(SIG_CENTRAL, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(FLAG_UTF8, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(DOS_TIME, 12); ch.writeUInt16LE(DOS_DATE, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += lh.length + name.length + data.length;
  }
  const cdStart = offset; let cdSize = 0; for (const b of central) cdSize += b.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_END, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(cdStart, 16);
  return Buffer.concat([...parts, ...central, end]);
}

// buf -> Map(name -> Buffer). Throws Error with a message on anything unsafe or unsupported.
function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('zip: tệp quá nhỏ');
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) { if (buf.readUInt32LE(i) === SIG_END) { eocd = i; break; } }
  if (eocd < 0) throw new Error('zip: không có mục lục');
  const count = buf.readUInt16LE(eocd + 10); const cdSize = buf.readUInt32LE(eocd + 12); const cdOff = buf.readUInt32LE(eocd + 16);
  if (count > MAX_ENTRIES) throw new Error('zip: quá nhiều tệp');
  if (cdOff + cdSize > buf.length) throw new Error('zip: mục lục hỏng');
  const out = new Map(); let total = 0; let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CENTRAL) throw new Error('zip: mục lục hỏng');
    const flags = buf.readUInt16LE(p + 8); const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16); const csize = buf.readUInt32LE(p + 20); const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28); const xlen = buf.readUInt16LE(p + 30); const clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (flags & 1) throw new Error('zip: tệp được mã hóa');
    if (method !== 0) throw new Error('zip: chỉ nhận tệp không nén');
    if (csize !== usize) throw new Error('zip: kích thước không khớp');
    if (!safeName(name)) throw new Error('zip: đường dẫn không hợp lệ');
    if (out.has(name)) throw new Error('zip: trùng tên tệp');
    total += usize; if (total > MAX_TOTAL) throw new Error('zip: quá lớn');
    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== SIG_LOCAL) throw new Error('zip: tệp hỏng');
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    if (start + usize > buf.length) throw new Error('zip: tệp bị cắt');
    const data = buf.subarray(start, start + usize);
    if (crc32(data) !== crc) throw new Error('zip: CRC sai');
    out.set(name, Buffer.from(data));
  }
  return out;
}

function safeName(n) {
  return typeof n === 'string' && n.length > 0 && n.length <= 200 && !n.startsWith('/') && !n.includes('\\') && !n.includes('\0')
    && !n.split('/').some((s) => s === '..' || s === '.' || s === '');
}

module.exports = { writeZip, readZip, crc32, MAX_TOTAL, MAX_ENTRIES };
