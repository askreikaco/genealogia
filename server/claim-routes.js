// Nhận quản lý (claim a tree with no active owner) by community rules. A claim: relation, evidence and a file; a 90-day
// public notice; an objection with evidence starts a stakeholder vote; a grant is a 12-month trial as Người quản lý
// (stored as role owner). No app admin approves or rejects: the admin routes only remove a claim for an illegal or
// privacy violation (POST /api/app/claims/:id/remove) and read the moderation list and files. Rules: claim-rules.js;
// transitions and the sweep: claim-engine.js. Mounted by server.js; the hourly sweep is settleClaims (server.js).
// Profile claims (PR B1): "Đây là tôi" / "Tôi là con cháu người này" on one person, under the same engine with scope
// 'person' (GET/POST /api/persons/:id/claim...). A granted profile claim makes the claimant a person manager.
// Also: the app-admin review screen reads pending join links (person_links) for app admins.
'use strict';
const { famPath } = require('./fam-url');
const CR = require('./claim-rules');
const ENG = require('./claim-engine');
const PM = require('./person-managers');
const GV3 = require('./gov-g3'); // a profile claim's thread (claim:<id>): the claimant and the objectors take part (G3 threads)
const { isDead } = require('./core');

function mount(app, d) {
  const { pool, who, famOf, canRead, H, HttpError, readSession, mail, T, publicUrl } = d;
  const FG = require('./fed-grace'); // F1c: a read-only copy takes no claim, except a community-held (orphaned) one (claimBlock)
  const admins = () => CR.appAdmins(process.env.GP_APP_ADMINS);
  const emailOf = (req) => CR.norm(readSession(req)?.email) || null;
  const requireAdmin = (req) => {
    const e = emailOf(req);
    if (!CR.isAppAdmin(e, admins())) throw new HttpError(e ? 403 : 401, e ? 'Chỉ đội điều phối ứng dụng mới xem được trang này.' : 'Cần đăng nhập.');
    return e;
  };
  const nameOf = (data) => (data && data.name) || '';
  const eng = ENG.create({ pool, mail, T, publicUrl });
  const at = ENG.at;
  // The sweep never throws into a page: a failed sweep is logged and the page still answers.
  const settle = (nowMs) => eng.settleClaims(nowMs).catch((e) => { console.error('claims settle failed:', e.message); return null; });
  const idOf = (req) => { const id = Number(req.params.id); if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Mã đơn không hợp lệ.'); return id; };
  const fileFrom = (f) => {
    if (!f || typeof f !== 'object') return null;
    const buf = Buffer.from(String(f.data || ''), 'base64');
    return { name: String(f.name || 'tep').slice(0, 120), type: String(f.type || ''), bytes: buf.length, buf };
  };
  const loadClaim = async (q, id) => ENG.normRow((await q.query(`select ${ENG.SELECT_CLAIM} from tree_claims where id = $1`, [id])).rows[0]) || null;
  const familyRow = async (id) => (await pool.query('select id, uid, slug, name, visibility, read_only, orphaned_at from families where id = $1', [id])).rows[0];
  const sendFile = (res, f) => res.set('cache-control', 'no-store').set('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`).type(f.mime).send(f.data);

  // Active owners of a tree with their death / activity facts, then the tree state (claim-rules.treeState).
  async function ownersOf(q, famId) {
    const { rows } = await q.query(`select m.email, m.last_seen_at, m.approved_at, m.created_at, p.data as person_data
      from members m left join persons p on p.id = m.person_id and p.family_id = m.family_id
      where m.family_id = $1 and m.role = 'owner' and m.status = 'active'`, [famId]);
    const dead = new Set((await q.query('select email from council_deceased where family_id = $1', [famId])).rows.map((r) => CR.norm(r.email)));
    return rows.map((r) => CR.ownerFacts({ person_data: r.person_data, deceased_email: dead.has(CR.norm(r.email)) ? r.email : null,
      email: CR.norm(r.email), last_seen_at: r.last_seen_at, approved_at: r.approved_at, created_at: r.created_at }));
  }
  async function stateOf(q, famId, nowMs = Date.now()) {
    return CR.treeState(await ownersOf(q, famId), nowMs);
  }
  const histRow = (q, famId, field, oldV, newV, by) => eng.histRow(q, famId, field, oldV, newV, by);

  // What the viewer may do on one claim: stakeholders are active members of its family, the claimant and the objectors.
  // Throws 403 when the family cannot be read at all.
  async function viewerOf(req, c, f) {
    const w = await who(req, f.id);
    if (!canRead(f, w)) throw new HttpError(403, 'Bạn chưa xem được cây này.');
    const email = emailOf(req);
    const member = !!email && !w.code && w.status === 'active';
    const claimant = !!email && email === CR.norm(c.claimant_email);
    const objector = !!email && (await pool.query("select 1 from claim_objections where claim_id = $1 and objector_email = $2 and status = 'open'", [c.id, email])).rowCount > 0;
    const manager = c.scope === 'person' && (await PM.isManager(pool, f.id, c.person_id, email));
    return { w, email, member, claimant, objector, manager, stake: member || claimant || objector || manager };
  }

  // The state of one tree for anyone who can read it: its state, whether this viewer may claim, the notice, a trial.
  app.get('/api/claims', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!canRead(f, w)) throw new HttpError(403, 'Bạn chưa xem được cây này.');
    const nowMs = Date.now();
    await settle(nowMs);
    const st = await stateOf(pool, f.id, nowMs);
    const email = emailOf(req);
    const rows = (await pool.query(`select id, status, abandoned, claimant_email, claimant_name, relation,
        (extract(epoch from notice_until) * 1000)::float8 as notice_ms, (extract(epoch from vote_until) * 1000)::float8 as vote_ms
      from tree_claims where family_id = $1 and scope = 'tree' and status in ('notice', 'voting') order by id`, [f.id])).rows
      .map((r) => ({ ...r, notice_ms: Number(r.notice_ms), vote_ms: r.vote_ms == null ? null : Number(r.vote_ms) }));
    const mine = email ? rows.find((r) => r.claimant_email === email) : null;
    const block = FG.claimBlock(f) || CR.claimBlock({ state: st.state, signedIn: !!email && !w.code, isOwner: w.role === 'owner', hasOpen: !!mine });
    const notice0 = CR.publicNotice(rows.map((r) => ({ status: r.status, notice_until: r.notice_ms, abandoned: r.abandoned })), nowMs);
    const latest = rows.filter((r) => r.status === 'notice' && r.notice_ms > nowMs).sort((a, b) => b.notice_ms - a.notice_ms)[0];
    const notice = notice0 ? { ...notice0, id: Number(latest.id) } : null;
    const contest = rows.find((r) => r.status === 'voting') || null;
    const trial = (await pool.query(`select claimant_name, (extract(epoch from trial_until) * 1000)::float8 as until from tree_claims
      where family_id = $1 and scope = 'tree' and status in ('approved', 'voting') and trial_until > to_timestamp($2::float8 / 1000.0) order by trial_until desc limit 1`, [f.id, nowMs])).rows[0];
    res.json({ state: st.state, owners: st.owners, can_claim: !block, block, notice,
      my_claim: mine ? { id: Number(mine.id), status: mine.status, notice_until: mine.notice_ms, vote_until: mine.vote_ms } : null,
      contest: contest ? { id: Number(contest.id), vote_until: contest.vote_ms } : null,
      trial: trial ? { name: trial.claimant_name, until: Number(trial.until) } : null,
      days: CR.NOTICE_TREE_MS / CR.DAY });
  }));

  // Open a claim (one path for both entries: POST /api/claims and the routed POST /api/families/:ref/claim).
  // Gate: relation, evidence text (40+ characters) and one file. Refused while a handover is open or the viewer has a claim.
  async function openTreeClaim(f, w, email, { relation = '', relation_note = '', evidence = '', file = null, name = '' } = {}) {
    const copy = FG.claimBlock(f); if (copy) throw new HttpError(409, copy);
    const bad = CR.relationBlock({ relation, note: relation_note }) || CR.evidenceBlock({ evidence, file, needFile: true });
    if (bad) throw new HttpError(400, bad);
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('select id from families where id = $1 for update', [f.id]);
      const nowMs = Date.now();
      const st = await stateOf(client, f.id, nowMs);
      const hasOpen = (await client.query("select 1 from tree_claims where family_id = $1 and scope = 'tree' and claimant_email = $2 and status in ('notice', 'voting')", [f.id, email || ''])).rowCount > 0;
      const openHandover = (await client.query("select 1 from handover_requests where family_id = $1 and status = 'open'", [f.id])).rowCount > 0;
      const openClaim = (await client.query("select 1 from tree_claims where family_id = $1 and scope = 'tree' and status = 'notice' and notice_until > now()", [f.id])).rowCount > 0;
      const r = CR.routeClaim({ state: st.state, signedIn: !!email && !w.code, isOwner: w.role === 'owner', hasOpen, openHandover, openClaim });
      if (r.block) throw new HttpError(409, r.block);
      if (r.path !== 'claim') throw new HttpError(409, 'Dòng họ này có Chủ họ đang quản lý: việc nhận quyền đi theo quy trình chuyển quyền.');
      const who_ = (name || w.name || email || '').slice(0, 120);
      const until = CR.noticeUntil(nowMs);
      const ins = await client.query(`insert into tree_claims (family_id, claimant_email, claimant_name, evidence, abandoned, notice_until, relation, relation_note)
        values ($1,$2,$3,$4,$5,${at(until)},$6,$7) returning id`,
        [f.id, email, who_, String(evidence).trim(), st.state === 'abandoned', relation, String(relation_note || '').trim()]);
      const id = Number(ins.rows[0].id);
      if (file) await client.query('insert into tree_claim_files (claim_id, name, mime, size, data) values ($1,$2,$3,$4,$5)', [id, file.name, file.type, file.bytes, file.buf]);
      await eng.event(client, id, email, 'open', `${relation}${st.state === 'abandoned' ? ' · cây bỏ trống' : ''}`);
      await histRow(client, f.id, 'quan_ly', null, `mở đơn: ${who_}${st.state === 'abandoned' ? ' (cây bỏ trống)' : ''}`, email);
      await client.query('commit');
      if (st.state === 'abandoned') {
        const owners = await eng.ownerMails(pool, f.id, '');
        const m = T.treeClaimOpened({ family: f.name, claimant: who_, abandoned: true, until, url: famPath(publicUrl(), f, 'tree') });
        for (const o of owners) {
          await pool.query('insert into notices (email, family_id, kind, body) values ($1,$2,$3,$4)', [o, f.id, 'claim', m.subject]);
          await mail.send(pool, { familyId: f.id, kind: 'tree_claim', to: o, subject: m.subject, html: m.html, text: m.text }).catch(() => {});
        }
      }
      return { ok: true, id, notice_until: until, abandoned: st.state === 'abandoned' };
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }
  app.post('/api/claims', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    const b = req.body || {};
    res.json(await openTreeClaim(f, w, emailOf(req), {
      relation: String(b.relation || ''), relation_note: String(b.relation_note || '').slice(0, CR.MAX_RELATION_NOTE + 1),
      evidence: String(b.evidence || '').slice(0, CR.MAX_EVIDENCE + 1), file: fileFrom(b.file), name: readSession(req)?.name || '' }));
  }));

  // One claim, as the claim page shows it. Evidence text is public (it is the public notice); the files and the
  // objectors' names are for stakeholders only; a removed claim shows no evidence and no objections.
  async function claimView(c, v, nowMs) {
    const removed = c.status === 'removed';
    const objs = removed ? [] : (await pool.query(`select o.id, o.objector_email, o.objector_name, o.evidence, (extract(epoch from o.created_at) * 1000)::float8 as created_ms,
        fl.name as file_name, fl.mime as file_mime, fl.size as file_size
      from claim_objections o left join claim_objection_files fl on fl.objection_id = o.id
      where o.claim_id = $1 and o.status = 'open' order by o.id`, [c.id])).rows;
    const file = v.stake && !removed ? (await pool.query('select name, mime, size from tree_claim_files where claim_id = $1', [c.id])).rows[0] : null;
    const votes = removed ? { grant: 0, reject: 0 } : Object.fromEntries((await pool.query('select choice, count(*)::int n from claim_votes where claim_id = $1 group by choice', [c.id])).rows.map((r) => [r.choice, r.n]));
    const my = v.email ? (await pool.query('select choice from claim_votes where claim_id = $1 and voter_email = $2', [c.id, v.email])).rows[0] : null;
    const events = (await pool.query('select at, rule, note from claim_events where claim_id = $1 order by id', [c.id])).rows
      .map((e) => ({ at: new Date(e.at).getTime(), rule: e.rule, note: e.note }));
    const objectBlock = CR.objectionBlock({ claim: c, email: v.email, nowMs, alreadyObjected: v.objector });
    const voteBlock = CR.voteBlock({ claim: c, eligible: v.stake, choice: 'grant', nowMs });
    return {
      id: Number(c.id), family_id: c.family_id, scope: c.scope, person_id: c.person_id || null, kind: c.kind || null,
      status: c.status, claimant_name: c.claimant_name, relation: c.relation, relation_note: c.relation_note,
      abandoned: c.abandoned, notice_until: c.notice_ms, vote_until: c.vote_ms, trial_until: c.trial_ms, granted: c.granted_ms != null,
      removed: removed ? 'Đã gỡ vì vi phạm pháp luật/quyền riêng tư' : null,
      evidence: removed ? null : c.evidence,
      file: file ? { name: file.name, mime: file.mime, size: file.size } : null,
      objections: objs.map((o) => ({ id: Number(o.id), name: o.objector_name, evidence: o.evidence, created_ms: Number(o.created_ms),
        file: v.stake && o.file_name ? { name: o.file_name, mime: o.file_mime, size: o.file_size } : null })),
      votes: { grant: votes.grant || 0, reject: votes.reject || 0, quorum: CR.QUORUM }, timeline: events,
      me: { signed_in: !!v.email, stakeholder: v.stake, member: v.member, claimant: v.claimant, objector: v.objector, manager: !!v.manager,
        my_vote: my ? my.choice : null, can_object: !objectBlock, object_block: objectBlock || null,
        can_vote: !voteBlock, vote_block: voteBlock || null },
    };
  }
  app.get('/api/claims/:id', H(async (req, res) => {
    const id = idOf(req); await settle(Date.now());
    const c = await loadClaim(pool, id); if (!c) throw new HttpError(404, 'Không tìm thấy đơn.');
    const f = await familyRow(c.family_id);
    const v = await viewerOf(req, c, f);
    res.json(await claimView(c, v, Date.now()));
  }));

  // ---- profile claims (PR B1) ----
  // The person and the family it is in, for a request that names only the person. Read rules as for the family.
  async function personFor(req, personId) {
    if (!/^P\d{3,6}$|^N[0-9a-z-]{6,40}$/.test(String(personId || ''))) throw new HttpError(400, 'Mã người không hợp lệ.');
    const { rows } = await pool.query('select id, family_id, data, deleted from persons where id = $1', [personId]);
    const p = rows[0]; if (!p || p.deleted) throw new HttpError(404, 'Không tìm thấy người này.');
    const f = await familyRow(p.family_id);
    const w = await who(req, f.id);
    if (!canRead(f, w)) throw new HttpError(403, 'Bạn chưa xem được cây này.');
    return { p, f, w, email: emailOf(req), dead: isDead(p.data || {}) };
  }
  // The profile's claim state for this viewer: which claim applies (self for a living person, descendant for a deceased
  // one), why it cannot be opened now, the viewer's own claim, the public notice of an open claim, and the managers
  // (names for signed-in members only; guests get the count). A manager also sees the pending suggestions count.
  app.get('/api/persons/:id/claim', H(async (req, res) => {
    const { p, f, w, email, dead } = await personFor(req, req.params.id);
    const nowMs = Date.now();
    await settle(nowMs);
    const kind = dead ? 'descendant' : 'self';
    const signedIn = !!email && !w.code;
    const managed = await PM.isManager(pool, f.id, p.id, email);
    const mgrs = await PM.activeOf(pool, f.id, p.id);
    const mine = signedIn ? (await pool.query(`select id, status, notice_until, vote_until from tree_claims where family_id = $1 and scope = 'person'
      and person_id = $2 and claimant_email = $3 and status in ('notice', 'voting') limit 1`, [f.id, p.id, email])).rows[0] : null;
    const open = (await pool.query(`select id, kind, status, (extract(epoch from notice_until) * 1000)::float8 as notice_ms,
      (extract(epoch from vote_until) * 1000)::float8 as vote_ms from tree_claims where family_id = $1 and scope = 'person' and person_id = $2
      and (status = 'voting' or (status = 'notice' and notice_until > to_timestamp($3::float8 / 1000.0))) order by id desc limit 1`, [f.id, p.id, nowMs])).rows[0];
    const block = CR.personClaimBlock({ kind, dead, signedIn, hasOpen: !!mine, alreadyManager: managed });
    const members = signedIn && w.status === 'active';
    res.set('cache-control', 'no-store').json({
      person_id: p.id, kind, dead, signed_in: signedIn, can_claim: !block, block: block || null,
      my_claim: mine ? { id: Number(mine.id), status: mine.status, notice_until: mine.notice_ms ?? null, vote_until: mine.vote_ms ?? null } : null,
      open: open ? { id: Number(open.id), kind: open.kind, status: open.status, notice_until: open.notice_ms == null ? null : Number(open.notice_ms),
        vote_until: open.vote_ms == null ? null : Number(open.vote_ms) } : null,
      managers_count: mgrs.length,
      managers: members ? mgrs.map((m) => ({ name: m.name || 'Thành viên', role: m.role })) : null,
      managed_by_me: managed,
      can_trust: !!email && !w.code ? (managed || ['owner', 'admin'].includes(w.role)) : !!w.code, // G2: the ⋯ "Người tin cậy" (managers and family owners, admins)
      pending_suggestions: managed ? Number((await pool.query("select count(*)::int n from suggestions where person_id = $1 and family_id = $2 and status = 'pending'", [p.id, f.id])).rows[0].n) : 0,
    });
  }));
  // Open a profile claim. Gate: signed in, the kind the person's life implies, evidence (40+ characters) and one file.
  // The notice runs 30 days (self) or 90 days (descendant); the managers of the person are told in the app.
  app.post('/api/persons/:id/claims', H(async (req, res) => {
    const { p, f, w, email, dead } = await personFor(req, req.params.id);
    const copy = FG.claimBlock(f); if (copy) throw new HttpError(409, copy);
    if (!email || w.code) throw new HttpError(401, 'Cần đăng nhập bằng Google để nhận quản lý hồ sơ.');
    const b = req.body || {};
    const kind = dead ? 'descendant' : 'self';
    const evidence = String(b.evidence || '').trim().slice(0, CR.MAX_EVIDENCE + 1);
    const file = fileFrom(b.file);
    const bad = CR.evidenceBlock({ evidence, file, needFile: true });
    if (bad) throw new HttpError(400, bad);
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('select id from families where id = $1 for update', [f.id]);
      const nowMs = Date.now();
      const signedIn = !!email && !w.code;
      const hasOpen = (await client.query(`select 1 from tree_claims where family_id = $1 and scope = 'person' and person_id = $2
        and claimant_email = $3 and status in ('notice', 'voting')`, [f.id, p.id, email || ''])).rowCount > 0;
      const alreadyManager = await PM.isManager(client, f.id, p.id, email);
      const blk = CR.personClaimBlock({ kind, dead, signedIn, hasOpen, alreadyManager });
      if (blk) throw new HttpError(409, blk);
      const who_ = (w.name || readSession(req)?.name || email).slice(0, 120);
      const until = CR.personNoticeUntil(kind, nowMs);
      const ins = await client.query(`insert into tree_claims (family_id, claimant_email, claimant_name, evidence, abandoned, notice_until, relation, relation_note,
          scope, person_id, kind) values ($1,$2,$3,$4,false,${at(until)},$5,'','person',$6,$7) returning id`,
        [f.id, email, who_, evidence, CR.PERSON_RELATION[kind], p.id, kind]);
      const id = Number(ins.rows[0].id);
      await client.query('insert into tree_claim_files (claim_id, name, mime, size, data) values ($1,$2,$3,$4,$5)', [id, file.name, file.type, file.bytes, file.buf]);
      await eng.event(client, id, email, 'open', kind === 'self' ? 'đây là tôi' : 'con cháu người này');
      await GV3.openThread(client, f.id, p.id, `claim:${id}`, 'Đơn nhận quản lý', { owner: email, auto: true });
      const mgrs = (await PM.activeOf(client, f.id, p.id)).map((m) => m.email);
      if (mgrs.length) await eng.notify(client, f.id, mgrs, `Có đơn nhận quản lý hồ sơ ${p.data?.name || ''} đang chờ góp ý.`);
      await client.query('commit');
      res.json({ ok: true, id, kind, notice_until: until });
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }));

  // In-app notices of the claim kind (and G1 watch notices) for this viewer in this family, unread (F1c: the home-return notice reaches the
  // managers here). Read once: POST /api/notices/read marks the listed ones read.
  app.get('/api/notices', H(async (req, res) => {
    const f = await famOf(req); const email = emailOf(req);
    res.set('cache-control', 'no-store');
    if (!email) return res.json({ items: [] });
    const { rows } = await pool.query(`select id, body, created_at from notices where email = $1 and family_id = $2 and (kind = 'claim' or kind like 'watch:%')
      and read_at is null order by id desc limit 5`, [email, f.id]); // G1: a watched profile's change (gov-routes.js) shows here too
    res.json({ items: rows.map((r) => ({ id: String(r.id), body: r.body, at: r.created_at })) });
  }));
  app.post('/api/notices/read', H(async (req, res) => {
    const f = await famOf(req); const email = emailOf(req);
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map((x) => String(x)).filter((x) => /^\d{1,18}$/.test(x)).slice(0, 50);
    if (email && ids.length) await pool.query('update notices set read_at = now() where email = $1 and family_id = $2 and id::text = any($3::text[]) and read_at is null', [email, f.id, ids]);
    res.json({ ok: true });
  }));

  // An objection: signed in, with its own evidence (40+ characters; a file is optional). It opens or joins the vote.
  app.post('/api/claims/:id/objections', H(async (req, res) => {
    const id = idOf(req); await settle(Date.now());
    const email = emailOf(req);
    if (!email) throw new HttpError(401, 'Cần đăng nhập bằng Google để góp ý.');
    const c0 = await loadClaim(pool, id); if (!c0) throw new HttpError(404, 'Không tìm thấy đơn.');
    const f = await familyRow(c0.family_id);
    const v = await viewerOf(req, c0, f);
    const b = req.body || {};
    const file = fileFrom(b.file);
    const evidence = String(b.evidence || '').trim().slice(0, CR.MAX_EVIDENCE + 1);
    const bad = CR.evidenceBlock({ evidence, file, needFile: false });
    if (bad) throw new HttpError(400, bad);
    const client = await pool.connect();
    try {
      await client.query('begin');
      const nowMs = Date.now();
      const c = await loadClaim(client, id);
      const dup = (await client.query("select 1 from claim_objections where claim_id = $1 and objector_email = $2 and status = 'open'", [id, email])).rowCount > 0;
      const blk = CR.objectionBlock({ claim: c, email, nowMs, alreadyObjected: dup });
      if (blk) throw new HttpError(409, blk);
      const name = (v.w.name || readSession(req)?.name || email).slice(0, 120);
      const ins = await client.query('insert into claim_objections (claim_id, objector_email, objector_name, evidence) values ($1,$2,$3,$4) returning id', [id, email, name, evidence]);
      const oid = Number(ins.rows[0].id);
      if (file) await client.query('insert into claim_objection_files (objection_id, name, mime, size, data) values ($1,$2,$3,$4,$5)', [oid, file.name, file.type, file.bytes, file.buf]);
      if (c.status !== 'voting') await client.query(`update tree_claims set status = 'voting', vote_until = ${at(nowMs + CR.VOTE_MS)} where id = $1`, [id]);
      await eng.event(client, id, email, 'objection', `góp ý: ${name}`);
      if (c.person_id) await GV3.openThread(client, c.family_id, c.person_id, `claim:${id}`, 'Đơn nhận quản lý', { owner: c.claimant_email, auto: true });
      await eng.notify(client, c.family_id, [c.claimant_email], 'Đơn của bạn có góp ý. Dòng họ sẽ bỏ phiếu trong 30 ngày.');
      await client.query('commit');
      res.json({ ok: true, id: oid, status: 'voting' });
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }));

  // A stakeholder's vote: grant (đồng ý giao quản lý) or reject. One vote each; changeable until the vote ends.
  app.post('/api/claims/:id/vote', H(async (req, res) => {
    const id = idOf(req); await settle(Date.now());
    const c = await loadClaim(pool, id); if (!c) throw new HttpError(404, 'Không tìm thấy đơn.');
    const f = await familyRow(c.family_id);
    const v = await viewerOf(req, c, f);
    if (!v.email) throw new HttpError(401, 'Cần đăng nhập bằng Google để bỏ phiếu.');
    const choice = String((req.body || {}).choice || '');
    const bad = CR.voteBlock({ claim: c, eligible: v.stake, choice, nowMs: Date.now() });
    if (bad) throw new HttpError(v.stake ? 409 : 403, bad);
    await pool.query(`insert into claim_votes (claim_id, voter_email, choice) values ($1,$2,$3)
      on conflict (claim_id, voter_email) do update set choice = excluded.choice, created_at = now()`, [id, v.email, choice]);
    res.json({ ok: true, choice });
  }));

  // Evidence files: stakeholders only (active members of the family, the claimant, the objectors).
  app.get('/api/claims/:id/file', H(async (req, res) => {
    const id = idOf(req);
    const c = await loadClaim(pool, id); if (!c) throw new HttpError(404, 'Không tìm thấy đơn.');
    const v = await viewerOf(req, c, await familyRow(c.family_id));
    if (!v.stake) throw new HttpError(403, 'Chỉ thành viên dòng họ, người nộp đơn và người góp ý xem được tệp.');
    if (c.status === 'removed') throw new HttpError(404, 'Đơn này đã được gỡ.');
    const row = (await pool.query('select name, mime, data from tree_claim_files where claim_id = $1', [id])).rows[0];
    if (!row) throw new HttpError(404, 'Đơn này không có tệp.');
    sendFile(res, row);
  }));
  app.get('/api/claims/:id/objections/:oid/file', H(async (req, res) => {
    const id = idOf(req); const oid = Number(req.params.oid);
    if (!Number.isInteger(oid)) throw new HttpError(400, 'Mã góp ý không hợp lệ.');
    const c = await loadClaim(pool, id); if (!c) throw new HttpError(404, 'Không tìm thấy đơn.');
    const v = await viewerOf(req, c, await familyRow(c.family_id));
    if (!v.stake) throw new HttpError(403, 'Chỉ thành viên dòng họ, người nộp đơn và người góp ý xem được tệp.');
    const row = (await pool.query(`select fl.name, fl.mime, fl.data from claim_objection_files fl join claim_objections o on o.id = fl.objection_id
      where o.id = $1 and o.claim_id = $2`, [oid, id])).rows[0];
    if (!row) throw new HttpError(404, 'Góp ý này không có tệp.');
    sendFile(res, row);
  }));

  // The claimant withdraws an open claim (only while its notice runs).
  app.post('/api/claims/:id/withdraw', H(async (req, res) => {
    const id = idOf(req);
    const email = emailOf(req);
    if (!email) throw new HttpError(401, 'Cần đăng nhập.');
    const client = await pool.connect();
    try {
      await client.query('begin');
      const c = (await client.query('select * from tree_claims where id = $1 for update', [id])).rows[0];
      if (!c) throw new HttpError(404, 'Không tìm thấy đơn.');
      const bad = CR.withdrawBlock({ claim: c, email }); if (bad) throw new HttpError(409, bad);
      await client.query("update tree_claims set status = 'withdrawn', decided_at = now(), decided_by = $2 where id = $1", [id, email]);
      await eng.event(client, id, email, 'withdraw', 'người nộp đơn rút');
      await client.query('commit');
      res.json({ ok: true });
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }));

  // ---- app admin: moderation only (the list, the files, and removal for an illegal or privacy violation) ----
  app.get('/api/app/claims', H(async (req, res) => {
    requireAdmin(req);
    const nowMs = Date.now();
    await settle(nowMs);
    const rows = (await pool.query(`select c.id, c.family_id, f.name as family_name, f.slug, c.claimant_email, c.claimant_name, c.evidence, c.relation,
        c.abandoned, c.status, c.decided_at, c.decision_note, (extract(epoch from c.created_at) * 1000)::float8 as created_ms,
        (extract(epoch from c.notice_until) * 1000)::float8 as until, (extract(epoch from c.vote_until) * 1000)::float8 as vote_until,
        fl.name as file_name, fl.mime as file_mime, fl.size as file_size
      from tree_claims c join families f on f.id = c.family_id left join tree_claim_files fl on fl.claim_id = c.id
      where c.status in ('notice', 'voting', 'approved') or c.decided_at > now() - interval '30 days'
      order by (c.status in ('notice', 'voting', 'approved')) desc, c.created_at desc limit 200`)).rows;
    const claims = rows.map((r) => ({ id: Number(r.id), family_id: r.family_id, family_name: r.family_name, slug: r.slug,
      claimant_email: r.claimant_email, claimant_name: r.claimant_name, evidence: r.evidence, relation: r.relation, abandoned: r.abandoned,
      status: r.status, created_ms: Number(r.created_ms), until: Number(r.until), vote_until: r.vote_until == null ? null : Number(r.vote_until),
      decided_at: r.decided_at, decision_note: r.decision_note,
      file: r.file_name ? { name: r.file_name, mime: r.file_mime, size: r.file_size } : null }));
    const links = (await pool.query(`select l.id, l.a_family, l.b_family, l.proposed_by, l.created_at, l.reason,
        fa.name as a_name, fb.name as b_name, pa.data as a_data, pb.data as b_data
      from person_links l join families fa on fa.id = l.a_family join families fb on fb.id = l.b_family
      join persons pa on pa.id = l.a_person join persons pb on pb.id = l.b_person
      where l.status = 'pending' order by l.id`)).rows.map((r) => ({ id: Number(r.id), proposed_by: r.proposed_by, reason: r.reason,
      created_at: r.created_at, from_family: r.a_name, from_person: nameOf(r.a_data), to_family: r.b_name, to_person: nameOf(r.b_data) }));
    res.json({ claims, links, now: nowMs });
  }));

  app.get('/api/app/claims/:id/file', H(async (req, res) => {
    requireAdmin(req);
    const id = idOf(req);
    const f = (await pool.query('select name, mime, data from tree_claim_files where claim_id = $1', [id])).rows[0];
    if (!f) throw new HttpError(404, 'Đơn này không có tệp.');
    sendFile(res, f);
  }));

  // Moderation removal: illegal or privacy. Not a decision on the claim's merits; the page shows only that it was removed.
  app.post('/api/app/claims/:id/remove', H(async (req, res) => {
    const admin = requireAdmin(req);
    const id = idOf(req);
    const b = req.body || {};
    const reason = String(b.reason || '');
    const note = String(b.note || '').trim().slice(0, 300);
    let c;
    try { c = (await eng.remove(admin, id, reason, note)).claim; }
    catch (e) { if (e.status) throw new HttpError(e.status, e.message); throw e; }
    await pool.query('insert into notices (email, family_id, kind, body) values ($1,$2,$3,$4)', [c.claimant_email, c.family_id, 'claim',
      'Đơn nhận quản lý của bạn đã được gỡ vì vi phạm pháp luật hoặc quyền riêng tư.']);
    res.json({ ok: true });
  }));

  return { stateOf, ownersOf, requireAdmin, openTreeClaim, settleClaims: eng.settleClaims, fileFrom };
}

module.exports = { mount };
