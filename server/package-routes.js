// Family package routes (family-package.js is the format; this file reads and writes the database).
//   GET  /api/families/:ref/package          any member: the family as a .giapha.zip (see manifest notes for what is in it)
//   POST /api/packages/import?dry_run=1      signed in: a package becomes a NEW family owned by the importer.
//                                            dry_run (default on): the same writes in one transaction, then rollback, so the
//                                            counts and problems are exactly what a real import would do. dry_run=0 commits.
// Never touches an existing family. Each family and person carries its uid (permanent id, migrations/048). Living people go out as placeholders unless the exporter is a manager (owner or admin).
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const P = require('./family-package');
const JOBS = require('./jobs');
const EV = require('./events');
const SR = require('./surname-rules');
const { publicView, effectiveLiving, isDead, CONTACT } = require('./core');

const { PackageError } = P;
const MAX_OWNED = 10;
const MAX_BYTES = 16 * 1024 * 1024;
const SCHEMA = fs.readdirSync(path.join(__dirname, 'migrations')).filter((x) => x.endsWith('.sql')).sort().pop();
const MANAGERS = ['owner', 'admin'];
const PERSONAL = ['created_by', 'updated_by', 'by_user', 'ignored_by', 'by_name', 'by_contact', 'account_email', 'reviewed_by', 'decided_by'];
const SERVER = 'giapha';

const newId = (prefix) => prefix + crypto.randomBytes(6).toString('hex');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The uid a package row keeps on this server: its own when no row here has it, null (a new uid) otherwise. The table is one of ours.
async function freeUid(q, table, uid) {
  if (!uid || !UUID.test(String(uid))) return null;
  return (await q.query(`select 1 from ${table} where uid = $1`, [uid])).rowCount ? null : String(uid);
}
const newPhotoId = () => crypto.randomBytes(12).toString('hex');
const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const omit = (row, keys) => { const o = { ...row }; for (const k of keys) delete o[k]; return o; };

// deps: { pool, HttpError, canSeePrivate, readSession, who, ownerOf }
module.exports = function mountPackage(app, deps) {
  const { pool, HttpError, canSeePrivate, readSession, who, ownerOf } = deps;

  // ---------- export ----------
  async function exportFamily(f, w) {
    const manager = MANAGERS.includes(w.role);
    const R = await EV.rules();
    const liveHidden = (d) => !manager && !isDead(d); // a living person: members of the book only, as the API reads them
    const { rows: prow } = await pool.query('select id, uid, data, field_ts, short_id, self_visibility, updated_at, updated_by from persons where family_id = $1 and not deleted order by id', [f.id]);
    const famLiv = f.living_visibility || 'private';
    const famRow = async (id) => (await pool.query('select * from families where id = $1', [id])).rows[0] || {};
    const persons = prow.map((r) => {
      let data = r.data;
      if (liveHidden(data)) data = publicView(data, { living: effectiveLiving(famLiv, r.self_visibility) });
      else if (!manager) for (const k of CONTACT) delete data[k];
      return { ...omit(r, manager ? [] : ['updated_by']), data };
    });
    const visible = new Map(prow.map((r) => [r.id, !liveHidden(r.data) || R.canSeeEventsOf(r.data, { member: false, familyReadable: true })]));
    const seenBy = (id) => visible.get(id) !== false;
    const ids = new Set(persons.map((p) => p.id));
    const relOut = async (table, cols) => (await pool.query(`select ${cols} from ${table} where family_id = $1 order by id`, [f.id])).rows
      .map((r) => ({ rel: table, ...omit(r, ['id', 'family_id', ...(manager ? [] : PERSONAL)]) }))
      .filter((r) => ids.has(r.parent_id ?? r.a_id) && ids.has(r.child_id ?? r.b_id));
    const relations = [...await relOut('parent_child', 'id, family_id, parent_id, child_id, kind, birth_order, private, created_at, created_by'),
      ...await relOut('couple', 'id, family_id, a_id, b_id, kind, order_a, order_b, start_year, end_year, private, note, created_at, created_by')];
    // moved_to / moved_at are this server's notice, not the tree's data: an import elsewhere must not inherit them.
    const family = [omit(await famRow(f.id), ['branch_home', 'branch_root', 'moved_to', 'moved_at'])];
    if (!SR.originVisibleTo(f.origin_visibility, w.role)) for (const k of ['origin_surname', 'origin_surname_han', 'origin_year', 'origin_reason']) delete family[0][k];
    const { rows: ev } = await pool.query('select * from events where family_id = $1 order by id', [f.id]);
    const events = ev.filter((e) => seenBy(e.person_id)).map((e) => omit(e, ['family_id', ...(manager ? [] : PERSONAL)]));
    const { rows: st } = await pool.query('select * from stories where family_id = $1 order by id', [f.id]);
    const stories = st.filter((s) => seenBy(s.person_id)).map((s) => omit(s, ['family_id', ...(manager ? [] : PERSONAL)]));
    const { rows: so } = await pool.query('select * from sources where family_id = $1 and deleted_at is null order by id', [f.id]);
    const sources = so.map((s) => omit(s, ['family_id', 'deleted_at', ...(manager ? [] : PERSONAL)]));
    const { rows: pp } = await pool.query('select pp.person_id, pp.field, pp.place_id, pp.as_written, pp.matched_by, pp.matched_at from person_places pp join persons p on p.id = pp.person_id where p.family_id = $1 order by pp.person_id, pp.field', [f.id]);
    const person_places = pp.filter((r) => seenBy(r.person_id));
    const placeIds = [...new Set(person_places.map((r) => r.place_id))];
    const places = await placeClosure(placeIds);
    const { rows: pc } = await pool.query('select * from person_photos where family_id = $1 order by id', [f.id]);
    const person_photos = pc.filter((r) => seenBy(r.person_id)).map((r) => omit(r, ['family_id', ...(manager ? [] : PERSONAL)]));
    const { rows: fv } = await pool.query('select * from field_variants where family_id = $1 order by id', [f.id]);
    const field_variants = fv.filter((r) => seenBy(r.person_id)).map((r) => omit(r, ['id', 'family_id', ...(manager ? [] : PERSONAL)]));
    const { rows: ci } = await pool.query('select * from consistency_ignores where tree_id = $1 order by rule, person_ids_key', [f.id]);
    const consistency_ignores = ci.map((r) => omit(r, ['tree_id', ...(manager ? [] : PERSONAL)]));
    let suggestions = [];
    if (manager) {
      const { rows: sg } = await pool.query('select * from suggestions where family_id = $1 order by id', [f.id]);
      suggestions = sg.map((r) => omit(r, ['id', 'family_id', 'ip_hash', 'receipt_hash', 'account_id']));
    }
    const tables = { family, persons, relations, places, person_places, sources, events, stories, person_photos, field_variants, consistency_ignores, suggestions };
    // media: every photo the exported rows point at, and the family's emblem
    const photoIds = [...P.photoIdsIn(tables)].sort();
    const media = [];
    if (photoIds.length) {
      const { rows: ph } = await pool.query('select id, mime, bytes, media_key from photos where id = any($1::text[])', [photoIds]);
      const store = ph.some((r) => !r.bytes) ? require('./media-store').fromEnv() : null; // bytes in the media store (photo-routes.js)
      for (const r of ph) { const bytes = r.bytes || (store && r.media_key ? await store.get(r.media_key) : null); if (bytes) media.push({ id: r.id, kind: 'photo', mime: r.mime, bytes }); }
      const missing = photoIds.filter((id) => !ph.some((r) => r.id === id));
      if (missing.length) tables.__missing = missing;
    }
    const { rows: em } = await pool.query('select mime, data from family_emblems where family_id = $1', [f.id]);
    if (em.length) media.push({ id: 'emblem', kind: 'emblem', mime: em[0].mime, bytes: em[0].data });
    const missingPhotos = tables.__missing || []; delete tables.__missing;
    const notes = [
      'Không có: tài khoản và đăng nhập, thành viên (members), thùng rác, lịch sử thay đổi, quyết định và phiếu bầu, nhận quản lý (tree_claims) và tệp đính kèm của người nhận quản lý, liên kết sang dòng họ khác (person_links), nhật ký mail, khóa AI.',
      'Ảnh của người còn sống chỉ đi theo khi người xuất là Chủ họ hoặc Người quản lý.',
      manager ? 'Người xuất là Chủ họ hoặc Người quản lý: gói có đủ dữ liệu, gồm góp ý đang chờ và ghi chú người sửa.'
        : 'Người xuất không phải Chủ họ hoặc Người quản lý: người còn sống chỉ có dòng tối thiểu (tên ẩn), không có sự kiện, câu chuyện, ảnh, nơi sinh; không có góp ý; không có ghi chú người sửa.',
      'Người đã xóa (thùng rác) không nằm trong gói; quan hệ với họ cũng không.',
      'Khi nhập: mọi mã (người, sự kiện, câu chuyện, nguồn, ảnh) được cấp mã mới; mã người viết tắt được giữ nếu chưa có trên máy chủ nhận. Mã bền (uid) của dòng họ và của từng người được giữ nếu chưa có trên máy chủ nhận; nếu trùng thì cấp mã mới và ghi trong kết quả nhập.',
      missingPhotos.length ? `Thiếu ${missingPhotos.length} ảnh trong kho khi xuất.` : null,
    ].filter(Boolean);
    const privacy = { viewer_role: w.role, living: manager ? 'full' : 'placeholder', living_events: manager ? 'included' : 'excluded',
      suggestions: manager ? 'included' : 'excluded', origin: SR.originVisibleTo(f.origin_visibility, w.role) ? 'included' : 'hidden' };
    return P.buildPackage({ family: { id: f.id, slug: f.slug, name: f.name }, source_server: SERVER, exported_at: new Date().toISOString(),
      schema: SCHEMA, privacy, notes, tables: { ...tables, places, family }, media });

    async function placeClosure(seed) {
      const out = new Map(); let frontier = seed.slice();
      while (frontier.length) {
        const { rows } = await pool.query('select * from places where id = any($1::int[])', [frontier]);
        for (const p of rows) out.set(p.id, p);
        const { rows: par } = await pool.query('select place_id, parent_id, valid_from, valid_to, source from place_parents where place_id = any($1::int[])', [rows.map((r) => r.id)]);
        frontier = [...new Set(par.map((r) => r.parent_id))].filter((id) => !out.has(id));
        for (const r of par) { const p = out.get(r.place_id); if (p) (p.parents = p.parents || []).push(omit(r, ['place_id'])); }
      }
      const list = [];
      for (const p of out.values()) {
        const { rows: names } = await pool.query('select name, name_fold, lang, valid_from, valid_to, is_primary, source from place_names where place_id = $1 order by id', [p.id]);
        list.push({ ...omit(p, ['created_by', 'created_at', 'updated_at']), names, parents: p.parents || [] });
      }
      return list.sort((a, b) => a.id - b.id);
    }
  }

  // The checks of a package export (any member; a branch has none); returns { f, w } or throws HttpError.
  async function exportable(req) {
    const { rows } = await pool.query('select * from families where id = $1 or slug = $1 order by (id = $1) desc limit 1', [String(req.params.ref || '')]);
    const f = rows[0];
    if (!f) throw new HttpError(404, 'Không tìm thấy dòng họ.');
    const w = await who(req, f.id);
    if (!w.email && !w.code) throw new HttpError(401, 'Đăng nhập để tải gói dòng họ.');
    if (!canSeePrivate(w)) throw new HttpError(403, 'Chỉ thành viên mới tải được gói dòng họ.');
    if (f.branch_home) throw new HttpError(400, 'Nhánh không có gói riêng: hãy tải gói của dòng họ gốc.');
    return { f, w };
  }
  const packageFile = async (f, w) => ({ body: await exportFamily(f, w), type: 'application/zip', filename: `${String(f.slug || f.id).replace(/[^a-z0-9-]/g, '')}.giapha.zip` });
  const sizeOf = async (f) => (await pool.query('select count(*)::int n from persons where family_id = $1 and not deleted', [f.id])).rows[0].n;
  const failed = (e, res, next) => (e instanceof HttpError ? res.status(e.status).json({ error: e.message }) : next(e));

  // Synchronous download (the client today): small trees inline, a large one waits its turn in the export queue (jobs.js).
  app.get('/api/families/:ref/package', async (req, res, next) => {
    try {
      const { f, w } = await exportable(req);
      const r = await JOBS.runSync({ size: await sizeOf(f), kind: 'package', run: () => packageFile(f, w) });
      JOBS.sendFile(res, r);
    } catch (e) { failed(e, res, next); }
  });
  // The same export as a job: 202 { job_id }; status and file at /api/jobs/:id (jobs.js).
  app.post('/api/families/:ref/package/jobs', async (req, res, next) => {
    try {
      const { f, w } = await exportable(req);
      JOBS.startFor(res, { owner: ownerOf(req), kind: 'package', run: () => packageFile(f, w), check: async (r) => canSeePrivate(await who(r, f.id)) });
    } catch (e) { failed(e, res, next); }
  });

  // ---------- import ----------
  // One package into the database. Returns { counts, skipped, problems, renamed, id_map, family }. Runs inside the caller's transaction.
  async function importInto(q, pkg, who_) {
    const { manifest, data, media } = pkg;
    const problems = []; const skipped = {}; const counts = {};
    const bump = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };
    const skip = (k, why) => { skipped[k] = (skipped[k] || 0) + 1; if (problems.length < 50) problems.push(why); };
    if (manifest.schema && String(manifest.schema) > SCHEMA) throw new PackageError(`Gói làm trên bản dữ liệu mới hơn máy chủ (${manifest.schema}).`);
    const src = data.family[0];
    if (!src || typeof src.name !== 'string' || !src.name.trim()) throw new PackageError('Gói không có tên dòng họ.');
    const owned = (await q.query("select count(*)::int n from members where email = $1 and role = 'owner' and status = 'active'", [who_.email])).rows[0].n;
    if (owned >= MAX_OWNED) throw new HttpError(409, `Mỗi tài khoản làm Chủ họ tối đa ${MAX_OWNED} dòng họ.`);
    // a new family: a free slug (the same rule as creating a family)
    const base = slugify(src.name) || 'ho-' + crypto.randomBytes(3).toString('hex');
    let slug = base; let n = 2;
    while ((await q.query('select 1 from families where id = $1 or slug = $1', [slug])).rowCount) slug = `${base}-${n++}`;

    // ids: every family-scoped id gets a new one; the map is used on every row below
    const ids = new Map(); // old id -> new id (persons, events, stories, sources, person_photos share one namespace)
    const idOf = (old, prefix) => { if (!ids.has(old)) ids.set(old, newId(prefix)); return ids.get(old); };
    for (const p of data.persons) idOf(p.id, 'N');
    for (const e of data.events) idOf(e.id, 'E');
    for (const s of data.stories) idOf(s.id, 'S');
    for (const s of data.sources) idOf(s.id, 'D');
    for (const p of data.person_photos) idOf(p.id, 'PH');
    const personIds = new Set(data.persons.map((p) => p.id));
    const photos = new Map(); // old photo id -> new photo id
    const oldPhoto = new Map(); // old photo id -> media entry
    for (const m of data.media) { if (m.kind === 'photo') oldPhoto.set(m.id, m); }
    const emblemMedia = data.media.find((m) => m.kind === 'emblem');

    // the family row
    const fr = { ...src };
    // permanent ids (migrations/048): the package's family uid and person uids are kept when free here, new ones otherwise
    const famUid = await freeUid(q, 'families', src.uid);
    const { rows: [famNew] } = await q.query(
      `insert into families (id, slug, name, han, place, color, visibility, short_name, origin_place, branch_gen, country,
         origin_surname, origin_surname_han, origin_year, origin_reason, origin_visibility, living_visibility, owner_inactive_months, vote_rule, news_posters, uid)
       values ($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,coalesce($20::uuid, gen_random_uuid())) returning id, slug, name, uid`,
      [slug, String(fr.name).slice(0, 80), fr.han ?? null, fr.place ?? null, fr.color ?? null, ['public', 'link', 'private'].includes(fr.visibility) ? fr.visibility : 'private',
        fr.short_name ?? null, fr.origin_place ?? null, fr.branch_gen ?? null, fr.country ?? null, fr.origin_surname ?? null, fr.origin_surname_han ?? null,
        fr.origin_year ?? null, fr.origin_reason ?? null, fr.origin_visibility ?? null, fr.living_visibility ?? null, fr.owner_inactive_months ?? 12,
        fr.vote_rule ?? null, fr.news_posters ?? null, famUid]);
    const fid = famNew.id; bump('family');
    const uids = { family: famUid ? 'kept' : 'new', persons: { kept: 0, new: 0 } };
    await q.query('insert into members (email, name, role, status, approved_by, approved_at, family_id) values ($1,$2,$3,$4,$5,now(),$6)',
      [who_.email, who_.name || who_.email, 'owner', 'active', 'gói dòng họ', fid]);
    await q.query("insert into relation_migrations (family_id, migrated_at, migrated_by, counts) values ($1, now(), $2, $3) on conflict do nothing",
      [fid, 'gói dòng họ', { note: 'imported in table mode' }]);

    // media first: a photo keeps its bytes under a new id; an emblem goes to the family
    for (const m of data.media) {
      const bytes = media.get(m.file);
      if (!bytes) { skip('media', `Thiếu ảnh ${m.file}`); continue; }
      if (m.kind === 'photo') {
        const nid = newPhotoId(); photos.set(m.id, nid);
        await q.query('insert into photos (id, mime, bytes, by_user) values ($1,$2,$3,$4)', [nid, m.mime, bytes, who_.email]);
        bump('photos');
      } else if (m.kind === 'emblem' && emblemMedia) {
        await q.query('insert into family_emblems (family_id, mime, data) values ($1,$2,$3)', [fid, m.mime, bytes]);
        bump('emblem');
      }
    }
    const remap = (v) => P.remapDeep(v, ids, photos);
    const sid = (x) => ids.get(x);

    // places: a place already on this server (same wikidata or geonames id) is used; others are added with their names
    const placeMap = new Map();
    for (const pl of data.places) {
      let existing = null;
      if (pl.wikidata_id) existing = (await q.query('select id from places where wikidata_id = $1', [pl.wikidata_id])).rows[0];
      if (!existing && pl.geonames_id) existing = (await q.query('select id from places where geonames_id = $1', [pl.geonames_id])).rows[0];
      if (existing) { placeMap.set(pl.id, existing.id); continue; }
      const { rows: [np] } = await q.query(
        `insert into places (kind, lat, lon, precision, wikidata_id, geonames_id, official_code, status, note) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [pl.kind || 'other', pl.lat ?? null, pl.lon ?? null, pl.precision ?? null, pl.wikidata_id ?? null, pl.geonames_id ?? null, pl.official_code ?? null, pl.status || 'pending', pl.note ?? null]);
      placeMap.set(pl.id, np.id); bump('places');
      for (const nm of pl.names || []) await q.query('insert into place_names (place_id, name, name_fold, lang, valid_from, valid_to, is_primary, source) values ($1,$2,$3,$4,$5,$6,$7,$8)',
        [np.id, nm.name, nm.name_fold, nm.lang || 'vi', nm.valid_from ?? null, nm.valid_to ?? null, !!nm.is_primary, nm.source ?? null]);
    }
    for (const pl of data.places) for (const par of pl.parents || []) {
      const a = placeMap.get(pl.id); const b = placeMap.get(par.parent_id);
      if (a && b && a !== b) await q.query('insert into place_parents (place_id, parent_id, valid_from, valid_to, source) values ($1,$2,$3,$4,$5) on conflict do nothing', [a, b, par.valid_from ?? null, par.valid_to ?? null, par.source ?? null]);
    }

    // persons: the short code is kept when free here, a new one otherwise
    for (const p of data.persons) {
      let short = p.short_id || null;
      if (short && (await q.query('select 1 from persons where short_id = $1', [short])).rowCount) { short = null; bump('short_id_renamed'); }
      if (!short && p.short_id) short = (await q.query('select giapha_new_short_id() s')).rows[0].s;
      const pUid = await freeUid(q, 'persons', p.uid);
      uids.persons[pUid ? 'kept' : 'new']++;
      await q.query('insert into persons (id, family_id, data, field_ts, short_id, self_visibility, updated_by, updated_at, uid) values ($1,$2,$3,$4,$5,$6,$7,coalesce($8::timestamptz, now()),coalesce($9::uuid, gen_random_uuid()))',
        [sid(p.id), fid, remap(p.data), p.field_ts || {}, short, p.self_visibility || 'inherit', who_.email, p.updated_at || null, pUid]);
      bump('persons');
    }
    if (src.founder_person_id && sid(src.founder_person_id)) await q.query('update families set founder_person_id = $2 where id = $1', [fid, sid(src.founder_person_id)]);

    for (const r of data.relations) {
      if (r.rel === 'parent_child') {
        if (!personIds.has(r.parent_id) || !personIds.has(r.child_id)) { skip('relations', 'Quan hệ có người không có trong gói'); continue; }
        await q.query('insert into parent_child (family_id, parent_id, child_id, kind, birth_order, private, created_by) values ($1,$2,$3,$4,$5,$6,$7)',
          [fid, sid(r.parent_id), sid(r.child_id), r.kind || 'ruot', r.birth_order ?? null, !!r.private, r.created_by ?? who_.email]);
        bump('parent_child');
      } else if (r.rel === 'couple') {
        if (!personIds.has(r.a_id) || !personIds.has(r.b_id)) { skip('relations', 'Quan hệ có người không có trong gói'); continue; }
        await q.query('insert into couple (family_id, a_id, b_id, kind, order_a, order_b, start_year, end_year, private, note, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [fid, sid(r.a_id), sid(r.b_id), r.kind || 'cuoi', r.order_a ?? null, r.order_b ?? null, r.start_year ?? null, r.end_year ?? null, !!r.private, r.note ?? null, r.created_by ?? who_.email]);
        bump('couple');
      }
    }
    for (const s of data.sources) {
      await q.query('insert into sources (id, family_id, title, kind, author, year, url, note, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [sid(s.id), fid, s.title, s.kind || 'khac', s.author ?? null, s.year ?? null, s.url ?? null, s.note ?? null, s.created_by ?? who_.email]);
      bump('sources');
    }
    for (const e of data.events) {
      if (!personIds.has(e.person_id)) { skip('events', 'Sự kiện của người không có trong gói'); continue; }
      await q.query(`insert into events (id, family_id, person_id, type, title, date_text, date_kind, date_from, date_to, lunar, place, place_new, description, people, sources, is_preferred, alt_of, created_by, photos, date_cal, legacy_key)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      [sid(e.id), fid, sid(e.person_id), e.type, e.title ?? '', e.date_text ?? null, e.date_kind ?? null, e.date_from ?? null, e.date_to ?? null, e.lunar ?? null,
        e.place ?? null, e.place_new ?? null, e.description ?? null, JSON.stringify(remap(e.people || [])), JSON.stringify(remap(e.sources || [])),
        !!e.is_preferred, e.alt_of ? remap(e.alt_of) : null, e.created_by ?? who_.email, JSON.stringify(remap(e.photos || [])), e.date_cal ?? null, null]);
      bump('events');
    }
    for (const s of data.stories) {
      if (!personIds.has(s.person_id)) { skip('stories', 'Câu chuyện của người không có trong gói'); continue; }
      await q.query('insert into stories (id, family_id, person_id, kind, title, body, photos, created_by, people) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [sid(s.id), fid, sid(s.person_id), s.kind || 'chuyen', s.title || '', s.body || '', JSON.stringify(remap(s.photos || [])), s.created_by ?? who_.email, JSON.stringify(remap(s.people || []))]);
      bump('stories');
    }
    for (const pp of data.person_places) {
      if (!personIds.has(pp.person_id) || !placeMap.has(pp.place_id)) { skip('person_places', 'Nơi của người không có trong gói'); continue; }
      await q.query('insert into person_places (person_id, field, place_id, as_written, matched_by, matched_at) values ($1,$2,$3,$4,$5,$6)',
        [sid(pp.person_id), pp.field, placeMap.get(pp.place_id), pp.as_written ?? null, pp.matched_by ?? null, pp.matched_at ?? null]);
      bump('person_places');
    }
    for (const ph of data.person_photos) {
      if (!personIds.has(ph.person_id)) { skip('person_photos', 'Ảnh của người không có trong gói'); continue; }
      await q.query('insert into person_photos (id, family_id, person_id, url, caption, year, is_profile, position, source_url, created_by, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce($11::timestamptz, now()),coalesce($12::timestamptz, now()))',
        [sid(ph.id), fid, sid(ph.person_id), remap(ph.url), ph.caption || '', ph.year ?? null, !!ph.is_profile, ph.position || 0, typeof ph.source_url === 'string' ? ph.source_url : '', ph.created_by ?? who_.email, ph.created_at || null, ph.updated_at || null]);
      bump('person_photos');
    }
    for (const fv of data.field_variants) {
      if (!personIds.has(fv.person_id)) { skip('field_variants', 'Dạng tên/giá trị của người không có trong gói'); continue; }
      await q.query('insert into field_variants (person_id, family_id, field, value, source, quality, by_user, chosen, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9::timestamptz, now()))',
        [sid(fv.person_id), fid, fv.field, JSON.stringify(remap(fv.value)), fv.source ?? null, fv.quality ?? null, fv.by_user ?? who_.email, !!fv.chosen, fv.created_at || null]);
      bump('field_variants');
    }
    for (const ci of data.consistency_ignores) {
      const key = String(ci.person_ids_key || '').split(',').map((x) => ids.get(x) || x).sort().join(',');
      await q.query('insert into consistency_ignores (tree_id, rule, person_ids_key, ignored_by, ignored_at) values ($1,$2,$3,$4,coalesce($5::timestamptz, now())) on conflict do nothing',
        [fid, ci.rule, key, ci.ignored_by ?? who_.email, ci.ignored_at || null]);
      bump('consistency_ignores');
    }
    for (const sg of data.suggestions) {
      if (!personIds.has(sg.person_id)) { skip('suggestions', 'Góp ý của người không có trong gói'); continue; }
      await q.query(`insert into suggestions (person_id, changes, note, by_name, by_contact, status, reason, reviewed_by, reviewed_at, base, family_id, account_email, notify_pending, created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,coalesce($14::timestamptz, now()))`,
      [sid(sg.person_id), JSON.stringify(remap(sg.changes || {})), sg.note ?? null, sg.by_name ?? null, sg.by_contact ?? null, sg.status || 'pending', sg.reason ?? null,
        sg.reviewed_by ?? null, sg.reviewed_at ?? null, sg.base == null ? null : JSON.stringify(remap(sg.base)), fid, sg.account_email ?? null, !!sg.notify_pending, sg.created_at || null]);
      bump('suggestions');
    }
    return { family: { id: fid, slug: famNew.slug, name: famNew.name, uid: famNew.uid }, counts, uids, skipped, problems, renamed: counts.short_id_renamed || 0,
      id_map: { persons: Object.fromEntries(data.persons.map((p) => [p.id, sid(p.id)])), events: Object.fromEntries(data.events.map((e) => [e.id, sid(e.id)])),
        stories: Object.fromEntries(data.stories.map((s) => [s.id, sid(s.id)])), sources: Object.fromEntries(data.sources.map((s) => [s.id, sid(s.id)])) },
    };
  }

  app.post('/api/packages/import', express.raw({ type: (r) => !/json|urlencoded|multipart/i.test(r.headers['content-type'] || ''), limit: MAX_BYTES }), async (req, res, next) => {
    const dry = req.query.dry_run !== '0';
    try {
      const email = readSession(req)?.email || null;
      if (!email) return res.status(401).json({ error: 'Đăng nhập bằng Google để nhập gói dòng họ.' });
      if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Chưa chọn tệp gói.' });
      const pkg = P.parsePackage(req.body);
      const who_ = { email, name: readSession(req)?.name || email };
      const client = await pool.connect();
      try {
        await client.query('begin');
        const out = await importInto(client, pkg, who_);
        if (dry) { await client.query('rollback'); return res.json({ ok: true, dry_run: true, manifest: summary(pkg.manifest), counts: out.counts, uids: out.uids, skipped: out.skipped, problems: out.problems, renamed: out.renamed }); }
        await client.query('commit');
        return res.json({ ok: true, dry_run: false, manifest: summary(pkg.manifest), family: out.family, counts: out.counts, uids: out.uids, skipped: out.skipped, problems: out.problems, renamed: out.renamed, id_map: out.id_map });
      } catch (e) {
        await client.query('rollback').catch(() => {});
        throw e;
      } finally { client.release(); }
    } catch (e) {
      if (e instanceof PackageError || e instanceof HttpError) return res.status(e.status || 400).json({ error: e.message });
      next(e);
    }
  });
  function summary(m) { return { format: m.format, version: m.version, exported_at: m.exported_at, schema: m.schema, family: m.family, counts: m.counts, privacy: m.privacy, notes: m.notes }; }
};
