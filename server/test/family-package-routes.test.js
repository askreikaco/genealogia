// Family package routes against a SCRATCH database (GP_TEST_DATABASE_URL; skipped without it). Round trip, dry run,
// tampered file, privacy for a non-manager member, and the import never touching an existing family. Format: family-package.test.js.
'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { writeZip, readZip } = require('../zip-store');
const P = require('../family-package');
// ---- routes (scratch database) ----
const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `pkg-${TAG}`;
const OWNER = `pkg.owner.${TAG}@example.test`;
const MEMBER = `pkg.member.${TAG}@example.test`;
const OUTSIDER = `pkg.outsider.${TAG}@example.test`;
const PA = 'PK' + TAG.toUpperCase() + 'a'; const PB = 'PK' + TAG.toUpperCase() + 'b'; const PC = 'PK' + TAG.toUpperCase() + 'c';
const PH = crypto.randomBytes(12).toString('hex');
const EMB = Buffer.from('89504e470d0a1a0a' + crypto.randomBytes(40).toString('hex'), 'hex');
const PHOTO = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), crypto.randomBytes(300)]);
let base, pool, close, ownerC, memberC, outsiderC, exported1, importedId, importedMap, allIds;

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer()); let json = null; try { json = JSON.parse(buf.toString('utf8')); } catch {}
  return { status: r.status, json, buf, headers: r.headers };
}
async function importZip(zipBuf, dry, cookie) {
  const r = await fetch(`${base}/api/packages/import?dry_run=${dry ? 1 : 0}`, { method: 'POST', headers: { 'content-type': 'application/zip', ...(cookie ? { cookie } : {}) }, body: zipBuf });
  return { status: r.status, json: await r.json() };
}
// uid: the source family is still here, so the import gives every person a new uid (see package-uid.test.js)
const normalize = (rows, idMap, dropId) => rows.map((r) => {
  const o = JSON.parse(JSON.stringify(r, (k, v) => (['created_at', 'updated_at', 'exported_at', 'updated_by', 'created_by', 'short_id', 'ignored_at', 'matched_at', 'reviewed_at', 'uid'].includes(k) || (dropId && k === 'id') ? undefined : v)));
  return JSON.parse(JSON.stringify(o).replace(/"(P[A-Za-z0-9]+|N[0-9a-f]{12}|E[0-9a-f]{12}|S[0-9a-f]{12}|D[0-9a-f]{12})"/g, (m, g) => (idMap && idMap[m.slice(1, -1)] ? `"${idMap[m.slice(1, -1)]}"` : m)).replace(/\/api\/photos\/[0-9a-f]{24}/g, '/api/photos/X'));
});
const byJson = (a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1;
async function dataOf(buf) { const pk = P.parsePackage(buf); return { manifest: pk.manifest, data: pk.data, media: pk.media }; }
async function countsOf(famId) {
  const q = (sql) => pool.query(sql, [famId]).then((r) => Number(r.rows[0].n));
  return { persons: await q('select count(*)::int n from persons where family_id=$1'), events: await q('select count(*)::int n from events where family_id=$1'),
    stories: await q('select count(*)::int n from stories where family_id=$1'), sources: await q('select count(*)::int n from sources where family_id=$1'),
    rel: await q('select count(*)::int n from parent_child where family_id=$1'), photos: await q('select count(*)::int n from person_photos where family_id=$1') };
}

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.EDITORS = '';
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, place, visibility, living_visibility) values ($1,$1,'Họ gói thử','楊','Hà Tĩnh','public','private')", [FAM]);
  await pool.query('insert into photos (id, mime, bytes, by_user) values ($1,$2,$3,$4)', [PH, 'image/png', PHOTO, 'test']);
  await pool.query("insert into family_emblems (family_id, mime, data) values ($1,'image/png',$2)", [FAM, EMB]);
  await pool.query('insert into persons (id, family_id, data, updated_by, short_id) values ($1,$2,$3,$4,$5), ($6,$2,$7,$4,$8), ($9,$2,$10,$4,$11)', [
    PA, FAM, { name: 'Nguyễn Văn Ất', sex: 'm', born: '1950', birth_place: 'Hà Tĩnh', gen: 1, photo: `/api/photos/${PH}` }, OWNER, `PK${TAG}1`,
    PB, { name: 'Trần Thị Bảy', sex: 'f', born: '1952', living: 'living', contact_public: 'no', phone: '0988000111', birth_date: '1952-03-03', email: 'bay@example.test', gen: 2 }, `PK${TAG}2`,
    PC, { name: 'Lê Thị Chín', sex: 'f', born: '1900', died: '1970', death_date: '1970-05-05', phone: '0900000001', gen: 2 }, `PK${TAG}3`]);
  const srcId = 'D' + crypto.randomBytes(6).toString('hex');
  await pool.query("insert into sources (id, family_id, title, kind, author, year) values ($1,$2,'Gia phả họ','gia_pha','Ông Ất',1960)", [srcId, FAM]);
  const eid = 'E' + crypto.randomBytes(6).toString('hex');
  await pool.query(`insert into events (id, family_id, person_id, type, title, date_text, date_kind, date_from, lunar, place, description, people, sources, photos, date_cal)
    values ($1,$2,$3,'sinh','Ra đời','1950','exact','1950-01-01','15/8 ÂL','Hà Tĩnh','mô tả', '[]', $4, $5, 'lunar')`,
  [eid, FAM, PA, JSON.stringify([{ title: 'Gia phả họ', source_id: srcId, quality: 'goc' }]), JSON.stringify([`/api/photos/${PH}`])]);
  await pool.query("insert into events (id, family_id, person_id, type, title, date_text) values ($1,$2,$3,'nghe','Nghề của người sống','2000')", ['E' + crypto.randomBytes(6).toString('hex'), FAM, PB]);
  await pool.query("insert into stories (id, family_id, person_id, kind, title, body, photos) values ($1,$2,$3,'chuyen','Chuyện cũ','Nội dung chuyện','[]')", ['S' + crypto.randomBytes(6).toString('hex'), FAM, PA]);
  await pool.query("insert into parent_child (family_id, parent_id, child_id, kind) values ($1,$2,$3,'ruot')", [FAM, PC, PA]);
  await pool.query("insert into couple (family_id, a_id, b_id, kind, start_year) values ($1,$2,$3,'cuoi',1975)", [FAM, PA, PB]);
  const geo = 900000000 + Math.floor(Math.random() * 90000000);
  const { rows: [pl] } = await pool.query("insert into places (kind, lat, lon, precision, geonames_id, status) values ('village', 18.1, 105.8, 'village', $1, 'verified') returning id", [geo]);
  await pool.query("insert into place_names (place_id, name, name_fold, lang, is_primary) values ($1,'Hà Tĩnh','ha tinh','vi',true)", [pl.id]);
  await pool.query("insert into person_places (person_id, field, place_id, as_written, matched_by, matched_at) values ($1,'birth_place',$2,'Hà Tĩnh','test',now())", [PA, pl.id]);
  await pool.query("insert into person_photos (id, family_id, person_id, url, caption, year, is_profile, position, source_url) values ($1,$2,$3,$4,'Ảnh cưới',1975,true,0,'https://commons.wikimedia.org/wiki/File:Anh_cuoi.jpg')", ['PP' + crypto.randomBytes(6).toString('hex'), FAM, PA, `/api/photos/${PH}`]);
  await pool.query("insert into field_variants (person_id, family_id, field, value, source, quality, by_user, chosen) values ($1,$2,'name',$3,'sổ','cao','test',true)", [PA, FAM, JSON.stringify('Nguyễn Văn Ất')]);
  await pool.query("insert into suggestions (person_id, changes, note, by_name, status, family_id, account_email) values ($1, $2, 'góp ý thử', 'Người góp', 'pending', $3, 'x@example.test')", [PA, JSON.stringify({ born: '1951' }), FAM]);
  await pool.query("insert into members (email, name, family_id, role, status) values ($1,'Chủ thử',$2,'owner','active'), ($3,'Thành viên thử',$2,'member','active')", [OWNER, FAM, MEMBER]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  ownerC = (await call('POST', '/api/test/session', { email: OWNER, name: 'Chủ thử' })).headers.get('set-cookie').split(';')[0];
  memberC = (await call('POST', '/api/test/session', { email: MEMBER, name: 'Thành viên thử' })).headers.get('set-cookie').split(';')[0];
  outsiderC = (await call('POST', '/api/test/session', { email: OUTSIDER, name: 'Người ngoài' })).headers.get('set-cookie').split(';')[0];
});
test.after(async () => {
  if (skip || !pool) return;
  if (close) await close();
  for (const id of [FAM, importedId].filter(Boolean)) {
    await pool.query('delete from person_places where person_id in (select id from persons where family_id = $1)', [id]).catch(() => {});
    for (const t of ['suggestions', 'field_variants', 'person_photos', 'stories', 'events', 'couple', 'parent_child', 'sources', 'family_emblems', 'relation_migrations', 'members', 'persons']) {
      await pool.query(`delete from ${t} where family_id = $1`, [id]).catch(() => {});
    }
    await pool.query('delete from families where id = $1', [id]).catch(() => {});
  }
});

test('export: a manager gets the whole family as a package (files, tables, media)', { skip }, async () => {
  const r = await call('GET', `/api/families/${FAM}/package`, undefined, ownerC);
  assert.strictEqual(r.status, 200);
  exported1 = { ...(await dataOf(r.buf)), buf: r.buf };
  assert.strictEqual(exported1.manifest.format, 'giapha-package');
  assert.strictEqual(exported1.manifest.counts.persons, 3);
  assert.strictEqual(exported1.manifest.counts.events, 2);
  assert.strictEqual(exported1.manifest.counts.suggestions, 1);
  assert.strictEqual(exported1.media.size, 2, 'one photo file and one emblem file');
});
test('export: a non-manager member gets living people as placeholders, and no events, stories, photos or suggestions of them', { skip }, async () => {
  const r = await call('GET', `/api/families/${FAM}/package`, undefined, memberC);
  assert.strictEqual(r.status, 200);
  const pk = await dataOf(r.buf);
  const living = pk.data.persons.find((p) => p.id === PB);
  const dump = JSON.stringify(pk.data);
  assert.ok(!dump.includes('0988000111') && !dump.includes('bay@example.test') && !dump.includes('1952-03-03'), 'living private fields are in the package');
  assert.strictEqual(living.data.hidden_living, true);
  assert.ok(!pk.data.events.some((e) => e.person_id === PB), 'a living person event is in the package');
  assert.strictEqual(pk.data.suggestions.length, 0);
  assert.strictEqual(pk.manifest.privacy.living, 'placeholder');
  const dead = pk.data.persons.find((p) => p.id === PC);
  assert.ok(!('phone' in dead.data), 'a dead person contact is in the package');
});
test('export: a signed-out or outside viewer is refused', { skip }, async () => {
  assert.strictEqual((await call('GET', `/api/families/${FAM}/package`, undefined, undefined)).status, 401);
  assert.strictEqual((await call('GET', `/api/families/${FAM}/package`, undefined, outsiderC)).status, 403);
});
test('import: dry run writes nothing (row counts unchanged) and reports the counts', { skip }, async () => {
  const before = await countsOf(FAM);
  const fams = (await pool.query('select count(*)::int n from families')).rows[0].n;
  const r = await importZip(exported1.buf || readBuf(exported1), true, ownerC);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.dry_run, true);
  assert.strictEqual(r.json.counts.persons, 3);
  assert.strictEqual(r.json.counts.events, 2);
  assert.deepStrictEqual(await countsOf(FAM), before);
  assert.strictEqual((await pool.query('select count(*)::int n from families')).rows[0].n, fams);
});
test('import: a changed file is refused with 400', { skip }, async () => {
  const z = readZip(readBuf(exported1));
  const entries = [...z.keys()].map((name) => ({ name, data: name === 'data/persons.json' ? Buffer.from(z.get(name).toString().replace('"born":"1952"', '"born":"1953"')) : z.get(name) }));
  const r = await importZip(writeZip(entries), true, ownerC);
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /sha256/);
});
test('import: needs a signed-in account', { skip }, async () => {
  const r = await importZip(readBuf(exported1), true, undefined);
  assert.strictEqual(r.status, 401);
});
test('round trip: import makes a NEW family; export again gives the same data and the same media bytes', { skip }, async () => {
  const famBefore = await countsOf(FAM);
  const r = await importZip(readBuf(exported1), false, ownerC);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  importedId = r.json.family.id; importedMap = r.json.id_map; allIds = Object.assign({}, ...Object.values(importedMap));
  assert.notStrictEqual(importedId, FAM);
  assert.deepStrictEqual(await countsOf(FAM), famBefore, 'the source family changed');
  const again = await call('GET', `/api/families/${importedId}/package`, undefined, ownerC);
  assert.strictEqual(again.status, 200);
  const pk2 = await dataOf(again.buf);
  for (const name of ['persons', 'relations', 'events', 'stories', 'sources', 'person_photos', 'person_places', 'field_variants', 'suggestions', 'places']) {
    const drop = name === 'person_photos'; // a new id by design; its url is compared
    const a = normalize(exported1.data[name], allIds, drop).sort(byJson);
    const b = normalize(pk2.data[name], null, drop).sort(byJson);
    assert.deepStrictEqual(b, a, `${name} differs after the round trip`);
  }
  assert.deepStrictEqual([...exported1.media.values()].map((x) => crypto.createHash('sha256').update(x).digest('hex')).sort(),
    [...pk2.media.values()].map((x) => crypto.createHash('sha256').update(x).digest('hex')).sort(), 'media bytes differ');
});
test('import: the importer is the owner of the new family; the source family keeps its owner only', { skip }, async () => {
  const rows = (await pool.query('select email, role from members where family_id = $1 order by email', [importedId])).rows;
  assert.deepStrictEqual(rows, [{ email: OWNER, role: 'owner' }]);
});
test('import: a family already here is never touched by an import (the new family only)', { skip }, async () => {
  const before = JSON.stringify((await pool.query('select id, data from persons where family_id=$1 order by id', [FAM])).rows);
  await importZip(readBuf(exported1), false, ownerC);
  const after = JSON.stringify((await pool.query('select id, data from persons where family_id=$1 order by id', [FAM])).rows);
  assert.strictEqual(after, before);
});
function readBuf(x) { return x.buf || x; }

// The credit link of a gallery photo (person_photos.source_url) survives an export and an import; a package written
// before the field existed (no source_url in data/person_photos.json) still imports, with an empty link.
async function rezipWithoutSourceUrl(buf) {
  const z = readZip(buf);
  const manifest = JSON.parse(z.get('manifest.json').toString('utf8'));
  const rows = JSON.parse(z.get('data/person_photos.json').toString('utf8')).map(({ source_url, ...rest }) => rest);
  const data = Buffer.from(JSON.stringify(rows));
  for (const f of manifest.files) if (f.path === 'data/person_photos.json') { f.bytes = data.length; f.sha256 = crypto.createHash('sha256').update(data).digest('hex'); }
  const entries = [...z.keys()].map((name) => ({ name, data: name === 'manifest.json' ? Buffer.from(JSON.stringify(manifest)) : name === 'data/person_photos.json' ? data : z.get(name) }));
  return writeZip(entries);
}
test('package: source_url is exported and imported; a package without the field imports with an empty link', { skip }, async () => {
  const kept = await pool.query("select source_url from person_photos where family_id = $1 and source_url <> ''", [FAM]);
  assert.strictEqual(kept.rows.length, 1);
  const r = await importZip(readBuf(exported1), false, ownerC);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const imported = (await pool.query("select source_url from person_photos where family_id = $1 and source_url <> ''", [r.json.family.id])).rows;
  assert.deepStrictEqual(imported.map((x) => x.source_url), kept.rows.map((x) => x.source_url), 'round trip keeps the credit link');
  const old = await rezipWithoutSourceUrl(readBuf(exported1));
  const ro = await importZip(old, false, ownerC);
  assert.strictEqual(ro.status, 200, JSON.stringify(ro.json));
  const oldRows = (await pool.query('select source_url from person_photos where family_id = $1', [ro.json.family.id])).rows;
  assert.ok(oldRows.length >= 1);
  assert.ok(oldRows.every((x) => x.source_url === ''), 'an old package imports with an empty link');
  for (const id of [r.json.family.id, ro.json.family.id]) {
    for (const t of ['suggestions', 'field_variants', 'person_photos', 'stories', 'events', 'couple', 'parent_child', 'sources', 'family_emblems', 'relation_migrations', 'members', 'persons']) {
      await pool.query(`delete from ${t} where family_id = $1`, [id]).catch(() => {});
    }
    await pool.query('delete from families where id = $1', [id]).catch(() => {});
  }
});
