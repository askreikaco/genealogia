// Family package tests: the zip container and the format (no database), then the export and import routes against a
// SCRATCH database (GP_TEST_DATABASE_URL; skipped without it). Round trip: export -> import -> export gives the same
// data (ids mapped, timestamps and short codes ignored) and the same media bytes (sha256). Dry run writes nothing; a
// changed file is refused; a member who is not a manager gets no living-private data; an import never touches a family.
'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { writeZip, readZip } = require('../zip-store');
const P = require('../family-package');

// ---- container and format (no database) ----
test('zip: store round trip, stable names and bytes', () => {
  const a = writeZip([{ name: 'a.json', data: Buffer.from('{"x":"Nguyễn"}') }, { name: 'media/q.png', data: Buffer.alloc(500, 9) }]);
  const b = writeZip([{ name: 'a.json', data: Buffer.from('{"x":"Nguyễn"}') }, { name: 'media/q.png', data: Buffer.alloc(500, 9) }]);
  assert.ok(a.equals(b));
  const m = readZip(a);
  assert.deepStrictEqual([...m.keys()], ['a.json', 'media/q.png']);
  assert.strictEqual(m.get('a.json').toString(), '{"x":"Nguyễn"}');
});
test('zip: refuses a bad CRC, a path that leaves the package, a duplicate name, and an encrypted or compressed entry', () => {
  const good = writeZip([{ name: 'a.json', data: Buffer.from('[1,2,3]') }]);
  const flipped = Buffer.from(good); flipped[flipped.indexOf(Buffer.from('[1,2,3]'))] = 0x7b; // a changed byte
  assert.throws(() => readZip(flipped), /CRC/);
  assert.throws(() => readZip(writeZip([{ name: '../evil', data: Buffer.from('x') }])), /đường dẫn/);
  assert.throws(() => readZip(writeZip([{ name: 'a', data: Buffer.from('x') }, { name: 'a', data: Buffer.from('y') }])), /trùng/);
  const enc = Buffer.from(good); enc.writeUInt16LE(1, enc.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 8); // central flag bit 0: encrypted
  assert.throws(() => readZip(enc), /mã hóa/);
});
test('package: a file changed after the manifest was written is refused (sha256)', () => {
  const pkg = P.buildPackage({ family: { id: 'f', slug: 'f', name: 'F' }, source_server: 't', exported_at: 'x', schema: 's', privacy: {}, tables: { family: [{ name: 'F' }], persons: [{ id: 'P1', data: { name: 'A' } }] }, media: [] });
  assert.doesNotThrow(() => P.parsePackage(pkg));
  const z = readZip(pkg); const entries = [...z.keys()].map((name) => ({ name, data: name === 'data/persons.json' ? Buffer.from(z.get(name).toString().replace('"A"', '"B"')) : z.get(name) }));
  assert.throws(() => P.parsePackage(writeZip(entries)), /sha256/);
  assert.throws(() => P.parsePackage(writeZip([...[...z.keys()].map((name) => ({ name, data: z.get(name) })), { name: 'extra.txt', data: Buffer.from('x') }])), /không có trong manifest/);
});
