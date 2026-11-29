// "Same person" links between two family trees: propose, accept / reject, remove, list, and a person search in the
// other tree for the link sheet. Rules in links-rules.js. Mounted by server.js. History rows go on both persons.
'use strict';
const L = require('./links-rules');
const CR = require('./claim-rules');
const ENG = require('./claim-engine');
const { isDead, effectiveLiving } = require('./core');
const FL = require('./fed-links'); // F3: links with a side on another server

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
const yearOf = (v) => { const m = /(\d{4})/.exec(String(v || '')); return m ? m[1] : ''; };

function mount(app, d) {
  const { pool, who, famOf, findFamily, canRead, H, HttpError } = d;
  const FR = require('./fed-remote'); // F1b: a read-only copy takes no links (copyBlock)
  const personRow = async (q, id) => (await q.query('select id, family_id, deleted, data from persons where id=$1', [id])).rows[0] || null;
  const famLabel = (f) => f.short_name || f.name;
  const hist = ENG.linkHist;
  const actor = (w) => w.editor || w.email || w.name || 'khách';

  // Propose a link from a person in family fA (viewer wA) to a person in another family. Also used by the match
  // suggestions (match-routes.js), so a suggested link follows exactly the same checks and statuses.
  async function propose(req, fA, wA, b) {
    if (FR.copyBlock(fA)) throw new HttpError(409, FR.copyBlock(fA)); // F1b: no link from a copy (before any role check)
    if (!['owner', 'admin', 'curator', 'editor'].includes(wA.role)) throw new HttpError(wA.email || wA.code ? 403 : 401, 'Cần quyền biên tập ở cây này.');
    b = b || {};
    if (!L.isPid(b.person) || !L.isPid(b.other_person)) throw new HttpError(400, 'Thiếu người cần liên kết.');
    const fB = await findFamily(b.other_family); if (!fB) throw new HttpError(404, 'Không tìm thấy cây kia.');
    if (FR.copyBlock(fB)) throw new HttpError(409, FR.copyBlock(fB)); // F1b: no link to a copy
    const wB = await who(req, fB.id);
    if (!canRead(fB, wB)) throw new HttpError(403, 'Bạn chưa xem được cây kia.');
    const reason = String(b.reason || '').trim().slice(0, 300) || null;
    const client = await pool.connect();
    try {
      await client.query('begin');
      const pa = await personRow(client, b.person); const pb = await personRow(client, b.other_person);
      if (pa && pa.family_id !== fA.id) throw new HttpError(404, 'Không tìm thấy người ở cây này.');
      if (pb && pb.family_id !== fB.id) throw new HttpError(404, 'Không tìm thấy người ở cây kia.');
      const err = L.validateLink(pa, pb); if (err) throw new HttpError(400, err);
      const dupe = await client.query(
        `select id, status from person_links where status <> 'rejected' and (
           (a_family=$1 and a_person=$2 and b_family=$3) or (b_family=$1 and b_person=$2 and a_family=$3)
           or (a_family=$3 and a_person=$4 and b_family=$1) or (b_family=$3 and b_person=$4 and a_family=$1))`, [fA.id, pa.id, fB.id, pb.id]);
      if (dupe.rowCount) throw new HttpError(409, dupe.rows[0].status === 'pending' ? 'Đã có liên kết đang chờ duyệt.' : 'Người này đã liên kết với cây kia.');
      // An editor code is admin in every tree (server.js whoFor): its rights count in the tree the request is made in only.
      const status = L.statusFor(wA.role, wB.code ? 'editor' : wB.role);
      const by = actor(wA);
      // A pending link has a 30-day public notice (links-rules linkStage: it applies only while the receiving tree has no manager).
      const ins = await client.query(
        `insert into person_links (a_family, a_person, b_family, b_person, status, reason, proposed_by, accepted_by, decided_at, notice_until)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning id`,
        [fA.id, pa.id, fB.id, pb.id, status, reason, by, status === 'accepted' ? by : null, status === 'accepted' ? new Date() : null,
          status === 'pending' ? new Date(Date.now() + L.LINK_NOTICE_MS) : null]);
      if (!ins.rowCount) throw new HttpError(409, 'Liên kết này đã có (hoặc đã bị từ chối: gỡ rồi đề xuất lại).');
      if (status === 'accepted') {
        await hist(client, pa.id, `Cùng một người với ${pb.data.name || ''} (${famLabel(fB)})`, null, true, by);
        await hist(client, pb.id, `Cùng một người với ${pa.data.name || ''} (${famLabel(fA)})`, null, true, by);
      }
      await client.query('commit');
      return { id: ins.rows[0].id, status };
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }
  app.post('/api/links', H(async (req, res) => {
    const fA = await famOf(req); const wA = await who(req, fA.id);
    res.json({ ok: true, ...(await propose(req, fA, wA, req.body || {})) });
  }));

  // Accept or reject a pending link: owner/admin of the receiving tree (b).
  for (const action of ['accept', 'reject']) {
    app.post(`/api/links/:id/${action}`, H(async (req, res) => {
      const id = Number(req.params.id); if (!Number.isInteger(id)) throw new HttpError(400, 'Mã liên kết không hợp lệ.');
      const client = await pool.connect();
      try {
        await client.query('begin');
        const lk = (await client.query('select * from person_links where id=$1 for update', [id])).rows[0];
        if (!lk) throw new HttpError(404, 'Không tìm thấy liên kết.');
        if (lk.status !== 'pending') throw new HttpError(409, 'Liên kết này đã được xử lý.');
        if (lk.b_remote_uri) throw new HttpError(409, 'Máy chủ kia sẽ quyết định liên kết này.');
        const wB = await who(req, lk.b_family);
        if (!CR.canDecideLink({ roleB: wB.role })) throw new HttpError(wB.email || wB.code ? 403 : 401, 'Chỉ Chủ họ hoặc Người quản lý của cây nhận duyệt được.');
        const by = actor(wB); const status = action === 'accept' ? 'accepted' : 'rejected';
        if (status === 'accepted') await ENG.acceptLink(client, lk, by);
        else { await client.query("update person_links set status='rejected', accepted_by=$2, decided_at=now() where id=$1", [id, by]); await FL.onRejected(client, lk); }
        await client.query('commit');
        await FL.sendQueued(pool).catch(() => {}); // F3: a decision on a link with a side elsewhere is sent now (the tick retries)
        res.json({ ok: true, status });
      } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
    }));
  }

  // Object to a pending link under the community notice: a signed-in member of either tree, with a reason (links-rules
  // linkObjectionBlock). The link then stays pending until a manager of the receiving tree decides.
  app.post('/api/links/:id/object', H(async (req, res) => {
    const id = Number(req.params.id); if (!Number.isInteger(id)) throw new HttpError(400, 'Mã liên kết không hợp lệ.');
    const client = await pool.connect();
    try {
      await client.query('begin');
      const lk = (await client.query('select * from person_links where id=$1 for update', [id])).rows[0];
      if (!lk) throw new HttpError(404, 'Không tìm thấy liên kết.');
      if (lk.b_remote_uri) throw new HttpError(409, 'Máy chủ kia sẽ quyết định liên kết này.');
      const wA = lk.a_family ? await who(req, lk.a_family) : {}; const wB = lk.b_family ? await who(req, lk.b_family) : {};
      const email = wA.email || wB.email || null;
      const member = (!!wA.email && L.isMember(wA.role)) || (!!wB.email && L.isMember(wB.role));
      const reason = String((req.body || {}).reason || '').trim();
      const objections = (await client.query('select objector_email from link_objections where link_id=$1', [id])).rows;
      const noticeEndMs = lk.notice_until ? new Date(lk.notice_until).getTime() : null;
      const stage = L.linkStage({ status: lk.status, hasManager: await ENG.hasManager(client, lk.b_family), noticeEndMs,
        objections: objections.length, nowMs: Date.now() });
      const why = L.linkObjectionBlock({ stage, noticeOpen: noticeEndMs != null && noticeEndMs > Date.now(), signedIn: !!email, member,
        alreadyObjected: !!email && objections.some((o) => String(o.objector_email).toLowerCase() === email.toLowerCase()), reason });
      if (why) throw new HttpError(!email ? 401 : !member ? 403 : 409, why);
      const by = wA.email ? wA : wB;
      await client.query('insert into link_objections (link_id, objector_email, objector_name, reason) values ($1,$2,$3,$4)',
        [id, email, (by.name || email).slice(0, 120), reason.slice(0, L.OBJECT_MAX)]);
      await client.query('commit');
      res.json({ ok: true, objections: objections.length + 1 });
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }));

  // Remove a link: owner/admin of either tree.
  app.delete('/api/links/:id', H(async (req, res) => {
    const id = Number(req.params.id); if (!Number.isInteger(id)) throw new HttpError(400, 'Mã liên kết không hợp lệ.');
    const remoteRow = (await pool.query('select * from person_links where id=$1 and (a_remote_uri is not null or b_remote_uri is not null)', [id])).rows[0];
    if (remoteRow) { // F3: the local side decides its own removal; the other server is told (fed-links.js removeRemote)
      const wL = await who(req, remoteRow.a_family || remoteRow.b_family);
      if (!L.isTop(wL.role)) throw new HttpError(wL.email || wL.code ? 403 : 401, 'Chỉ Chủ họ hoặc Người quản lý của cây này gỡ được.');
      await FL.removeRemote(pool, remoteRow, actor(wL));
      return res.json({ ok: true });
    }
    const client = await pool.connect();
    try {
      await client.query('begin');
      const lk = (await client.query('select * from person_links where id=$1 for update', [id])).rows[0];
      if (!lk) throw new HttpError(404, 'Không tìm thấy liên kết.');
      const wA = await who(req, lk.a_family); const wB = await who(req, lk.b_family);
      if (!L.canRemove(wA.role, wB.role)) throw new HttpError(wA.email || wA.code ? 403 : 401, 'Chỉ Chủ họ hoặc Người quản lý của một trong hai cây gỡ được.');
      const TR = require('./trash'); const wT = isTopRole(wA) ? wA : wB;
      await TR.brake((await findFamily(isTopRole(wA) ? lk.a_family : lk.b_family)) || { id: lk.a_family, slug: lk.a_family, name: lk.a_family }, wT);
      await client.query('delete from person_links where id=$1', [id]);
      const trashId = await TR.put(client, { famId: isTopRole(wA) ? lk.a_family : lk.b_family, kind: 'person_link', itemId: id, personId: isTopRole(wA) ? lk.a_person : lk.b_person, label: 'Liên kết với cây khác', rows: [lk], w: wT, by: actor(wT) });
      if (lk.status === 'accepted') {
        const by = actor(isTopRole(wA) ? wA : wB);
        await hist(client, lk.a_person, 'Liên kết với cây khác', true, null, by);
        await hist(client, lk.b_person, 'Liên kết với cây khác', true, null, by);
      }
      await client.query('commit');
      res.json({ ok: true, trash_id: trashId });
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }));
  const isTopRole = (w) => L.isTop(w.role);

  // Tree context (#tree ↑/↓): for an accepted link, the other person's parents in their tree (visible ones by name,
  // same rule as the person) and whether they have any parent there at all.
  async function upInfo(status, fo, wo, other) {
    if (status !== 'accepted') return {};
    const pids = new Set((await pool.query('select parent_id from parent_child where family_id = $1 and child_id = $2', [fo.id, other.person])).rows.map((x) => x.parent_id));
    for (const k of ['parent', 'other_parent']) if (other.data[k]) pids.add(other.data[k]);
    const other_parents = [];
    if (pids.size) for (const p of (await pool.query('select id, data from persons where id = any($1) and family_id = $2 and not deleted', [[...pids], fo.id])).rows) {
      if (L.canSeeOther(p.data, wo.role, canRead(fo, wo))) other_parents.push({ id: p.id, name: p.data.name || '' });
    }
    return { other_parents, other_has_parents: pids.size > 0, other_inlaw: !!other.data.spouse_of };
  }
  // Links of one tree (accepted, plus pending ones this viewer proposed or may decide). The other side's person is
  // given only when the viewer may read it there (deceased: anyone who can read that tree; living: its members).
  app.get('/api/links', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!canRead(f, w)) throw new HttpError(403, 'Bạn chưa xem được cây này.');
    // Lazy settle: a link whose notice has ended with no objection is accepted now (the hourly sweep does the same).
    await ENG.settleLinks(pool).catch((e) => console.error('links settle failed:', e.message));
    const { rows } = await pool.query(
      `select l.*, pa.data as a_data, pb.data as b_data,
         (select count(*)::int from link_objections o where o.link_id = l.id) as obj_n,
         exists(select 1 from link_objections o where o.link_id = l.id and o.objector_email = $2) as mine
       from person_links l
       join persons pa on pa.id = l.a_person and not pa.deleted join persons pb on pb.id = l.b_person and not pb.deleted
       where (l.a_family = $1 or l.b_family = $1) and l.status <> 'rejected' order by l.id`, [f.id, w.email || '']);
    const nowMs = Date.now();
    const out = [];
    for (const r of await FL.remoteRowsOf(pool, f.id)) { // F3: the other side is a public person on another server
      const incoming = !!r.a_remote_uri; const localA = !!r.a_family;
      const objs = (await pool.query('select objector_email from link_objections where link_id=$1', [r.id])).rows;
      const noticeEndMs = r.notice_until ? new Date(r.notice_until).getTime() : null;
      const stage = !incoming ? (r.status === 'pending' ? 'remote' : 'decided')
        : L.linkStage({ status: r.status, hasManager: await ENG.hasManager(pool, f.id), noticeEndMs, objections: objs.length, nowMs });
      const member = !!w.email && L.isMember(w.role);
      const mine = !!w.email && objs.some((o) => String(o.objector_email).toLowerCase() === w.email.toLowerCase());
      const host = new URL(r.remote_origin).host;
      out.push({ id: r.id, status: r.status, person: localA ? r.a_person : r.b_person, other_family: null, other_label: host, other_name: r.remote_name || '',
        other_years: '', other_person: null, other_uri: r.a_remote_uri || r.b_remote_uri, other_host: host, remote: true, incoming, hidden: false,
        reason: r.reason, proposed_by: member || incoming ? r.proposed_by : null, can_decide: incoming && r.status === 'pending' && L.canDecide(w.role),
        stage, notice_until: r.status === 'pending' ? r.notice_until : null, objections: r.status === 'pending' ? objs.length : 0, my_objection: mine,
        objectable: incoming && r.status === 'pending' && stage !== 'manager' && noticeEndMs > nowMs && member && !mine });
    }
    for (const r of rows) {
      const hereA = r.a_family === f.id;
      const other = { family: hereA ? r.b_family : r.a_family, person: hereA ? r.b_person : r.a_person, data: hereA ? r.b_data : r.a_data };
      const fo = await findFamily(other.family); if (!fo) continue;
      const wo = await who(req, fo.id);
      // Community rule (links-rules linkStage): a pending link into a tree with no manager has a public notice and, after
      // an objection, stays visible to the public until a manager of the receiving tree decides.
      const stage = L.linkStage({ status: r.status, hasManager: await ENG.hasManager(pool, r.b_family), noticeEndMs: r.notice_until ? new Date(r.notice_until).getTime() : null,
        objections: r.obj_n, nowMs });
      const publicPending = ['notice', 'due', 'objected'].includes(stage);
      const decide = r.status === 'pending' && !hereA && L.canDecide(w.role);
      if (r.status === 'pending' && !decide && !publicPending && !['owner', 'admin', 'curator', 'editor'].includes(w.role)) continue;
      if (!canRead(fo, wo)) continue; // the other tree is not readable to this viewer: not named at all
      // The other side's record is shown as links always did; a public notice still reaches the viewer as a redacted row
      // (no name, no reason, no years) when the other side's record is not theirs to see (living, not a member there).
      const seeOther = L.canSeeOther(other.data, wo.role, true);
      if (!seeOther && !publicPending && !decide) continue; // a manager who decides sees the redacted row too
      const member = (!!w.email && L.isMember(w.role)) || (!!wo.email && L.isMember(wo.role));
      const noticeOpen = r.notice_until != null && new Date(r.notice_until).getTime() > nowMs;
      out.push({ id: r.id, status: r.status, person: hereA ? r.a_person : r.b_person, other_family: fo.id, other_label: famLabel(fo),
        other_person: seeOther ? other.person : null, other_name: seeOther ? other.data.name || '' : '',
        other_years: seeOther ? [yearOf(other.data.born || other.data.birth_date), yearOf(other.data.died)].filter(Boolean).join('–') : '',
        reason: seeOther ? r.reason : null, proposed_by: member ? r.proposed_by : null, can_decide: decide, incoming: !hereA, hidden: !seeOther,
        ...(seeOther ? await upInfo(r.status, fo, wo, other) : {}),
        stage, notice_until: r.status === 'pending' ? r.notice_until : null, objections: r.status === 'pending' ? r.obj_n : 0, my_objection: !!r.mine,
        objectable: r.status === 'pending' && stage !== 'manager' && noticeOpen && member && !r.mine });
    }
    res.json({ items: out });
  }));

  // Person search in another tree for the link sheet: by name, accent-insensitive, at most 20 rows; only trees the
  // viewer can read, and living people of a private tree only for its members (public trees show names anyway).
  app.get('/api/links/search', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!canRead(f, w)) throw new HttpError(403, 'Bạn chưa xem được cây này.');
    const q = fold(req.query.q).slice(0, 60);
    if (q.length < 2) return res.json({ items: [] });
    const { rows: fr } = await pool.query('select living_visibility from families where id=$1', [f.id]);
    const famLiv = fr[0]?.living_visibility || 'private';
    const { rows } = await pool.query("select id, data, self_visibility from persons where family_id=$1 and not deleted", [f.id]);
    // P1d: a living person is listed to a non-member only when they show as name only ('names': their name, sex and
    // generation; no years, no alias). A placeholder (private) is not listed: a name match would reveal that they exist.
    const member = ['owner', 'admin', 'curator', 'editor', 'member'].includes(w.role);
    const named = (r) => !member && !isDead(r.data) && effectiveLiving(famLiv, r.self_visibility) === 'names';
    const items = rows.filter((r) => (member || isDead(r.data) || named(r)) && (fold(r.data.name).includes(q) || (!named(r) && fold(r.data.alias).includes(q)))).slice(0, 20)
      .map((r) => (named(r)
        ? { id: r.id, name: r.data.name || '', sex: r.data.sex || '', years: '', gen: r.data.gen || null }
        : { id: r.id, name: r.data.name || '', sex: r.data.sex || '', years: [yearOf(r.data.born || r.data.birth_date), yearOf(r.data.died)].filter(Boolean).join('–'), gen: r.data.gen || null }));
    res.json({ items });
  }));
  return { propose };
}

module.exports = { mount };
