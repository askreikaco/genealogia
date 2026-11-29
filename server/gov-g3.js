// Governance G3: "Đã xác minh" by a member vote (person_verified, verify_motions), the three-flip field lock
// (person_field_locks), discussion threads on a profile (discuss_threads, thread_comments, thread_mediators) and the
// community mediators (mediator_volunteers). Rules in gov-g3-rules.js; the vote engine is gov-g2-rules.js (quorum 3, majority).
// Mounted by server.js (mount). Used by applyOp / the ops route (gatedFields, lockDueFor, lockFields) and the hourly sweep (settleVerify).
'use strict';
const RG = require('./gov-g3-rules');
const RG2 = require('./gov-g2-rules');
const PM = require('./person-managers');
const { PLEDGE_MSG } = require('./gov-rules');
const { SYSTEM_MEMBER_SQL } = require('./system-accounts');

const lc = (s) => RG.norm(s);
const NOT_SYS = `not ${SYSTEM_MEMBER_SQL.replace(/members\./g, 'm.')}`;
const signed = (w) => !!w.email && !w.code;

// Family managers (owners, admins, an editor code) and curators may edit verified profiles and unlock fields.
const managerRole = (w) => w.role === 'owner' || w.role === 'admin' || w.role === 'curator' || !!w.code;
async function canDirect(q, famId, personId, w) {
  if (managerRole(w)) return true;
  return signed(w) && await PM.isManager(q, famId, personId, w.email);
}

// Has the person (or one of its events) a source of quality 'goc' (Tài liệu gốc)?
async function hasGocSource(q, famId, personId) {
  const ev = await q.query(`select 1 from events where family_id=$1 and person_id=$2 and sources @> '[{"quality":"goc"}]' limit 1`, [famId, personId]);
  if (ev.rowCount) return true;
  const p = await q.query(`select 1 from persons where id=$1 and family_id=$2 and (data::jsonb)->'sources' @> '[{"quality":"goc"}]' limit 1`, [personId, famId]);
  return p.rowCount > 0;
}

// The profile's status: verified, and the fields locked now.
async function stateOf(q, famId, personId) {
  const v = (await q.query('select verified_at from person_verified where family_id=$1 and person_id=$2', [famId, personId])).rows[0];
  const locks = (await q.query('select field, locked_until from person_field_locks where family_id=$1 and person_id=$2 and locked_until > now() order by field', [famId, personId])).rows;
  return { verified: !!v, verified_at: v ? v.verified_at : null, locks: locks.map((r) => ({ field: r.field, until: r.locked_until })) };
}

// The fields of an edit that wait as góp ý: every field of a verified profile, the locked fields otherwise. Managers and curators apply directly.
async function gatedFields(q, famId, personId, fieldKeys, w) {
  if (await canDirect(q, famId, personId, w)) return [];
  const st = await stateOf(q, famId, personId);
  if (st.verified) return fieldKeys;
  const locked = new Set(st.locks.map((l) => l.field));
  return fieldKeys.filter((k) => locked.has(k));
}

// Called before a change is written: is this change the third flip of the field in seven days? The window starts at the last
// lock or unlock marker, so a manager's unlock starts the count again.
async function lockDueFor(q, famId, personId, field, newValue) {
  const { rows } = await q.query(`select old_value, new_value from history
    where person_id=$1 and field=$2 and at >= greatest(now() - make_interval(days => $3),
      coalesce((select max(greatest(l.locked_until, coalesce(l.unlocked_at, '-infinity'::timestamptz))) from person_field_locks l
        where l.family_id=$4 and l.person_id=$1 and l.field=$2), '-infinity'::timestamptz))
    order by at, id`, [personId, field, RG.FLIP_WINDOW_DAYS, famId]);
  return RG.lockDue(rows.map((r) => ({ old: r.old_value, new: r.new_value })), newValue);
}

// Discussion thread get-or-create (the owner of the item may join in). Returns the thread id.
async function openThread(q, famId, personId, threadKey, title, { owner = null, auto = false } = {}) {
  const { rows } = await q.query(`insert into discuss_threads (family_id, person_id, thread_key, title, owner_email, auto) values ($1,$2,$3,$4,$5,$6)
    on conflict (family_id, thread_key) do update set owner_email = coalesce(discuss_threads.owner_email, excluded.owner_email) returning id`,
  [famId, personId, threadKey, title, owner ? lc(owner) : null, auto]);
  return Number(rows[0].id);
}

// A claim's thread (claim:<id>): the claimant and the objectors of that claim may take part (not only members).
async function claimParty(q, claimId, email) {
  const e = lc(email); if (!e || !/^\d{1,12}$/.test(String(claimId))) return false;
  const c = await q.query('select 1 from tree_claims where id = $1 and lower(claimant_email) = $2', [claimId, e]);
  if (c.rowCount) return true;
  return (await q.query('select 1 from claim_objections where claim_id = $1 and lower(objector_email) = $2 limit 1', [claimId, e])).rowCount > 0;
}

// Locks the fields that made their third flip (inside applyOp's transaction): a 14-day lock, a thread that opens by itself, a notice to members.
async function lockFields(q, famId, personId, fields, name = '') {
  for (const field of fields) {
    await q.query(`insert into person_field_locks (family_id, person_id, field, locked_until, created_at) values ($1,$2,$3, now() + make_interval(days => $4), now())
      on conflict (person_id, field) do update set family_id = excluded.family_id, locked_until = excluded.locked_until, unlocked_at = null, created_at = now()`,
    [famId, personId, field, RG.LOCK_DAYS]);
    await openThread(q, famId, personId, `lock:${field}`, `Mục bị khóa: ${field}`, { auto: true });
    await q.query(`insert into notices (email, family_id, kind, body) select m.email, $1, 'lock', $2 from members m
      where m.family_id = $1 and m.status = 'active' and ${NOT_SYS}`,
    [famId, `Mục “${field}” của ${name || 'một hồ sơ'} bị khóa ${RG.LOCK_DAYS} ngày sau 3 lần đổi trong 7 ngày. Mở mục Thảo luận để trao đổi.`]);
  }
}

// Settles every due verify motion (or the family's, when famId is given). A grant that passes marks the profile verified,
// a remove that passes clears it. Each motion is one transaction. Nothing changes without a passed vote.
async function settleVerify(pool, nowMs = Date.now(), { famId = null } = {}) {
  const out = { granted: 0, removed: 0, rejected: 0 };
  const ids = (await pool.query(`select id from verify_motions where status = 'voting' and vote_until <= to_timestamp($1::float8 / 1000.0)
    ${famId ? 'and family_id = $2' : ''} order by id limit 200`, famId ? [nowMs, famId] : [nowMs])).rows.map((r) => Number(r.id));
  for (const id of ids) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      const m = (await c.query(`select m.*, (extract(epoch from m.vote_until) * 1000)::float8 as vote_ms from verify_motions m where id = $1 for update skip locked`, [id])).rows[0];
      if (!m || !RG2.motionDue({ status: m.status, vote_ms: m.vote_ms }, nowMs)) { await c.query('rollback'); continue; }
      const members = new Set((await c.query(`select lower(m.email) as email from members m where m.family_id = $1 and m.status = 'active' and ${NOT_SYS}`, [m.family_id])).rows.map((r) => r.email));
      const choices = (await c.query('select voter_email, choice from verify_votes where motion_id = $1', [id])).rows
        .filter((v) => members.has(v.voter_email)).map((v) => v.choice);
      const t = RG2.motionOutcome(choices);
      let status = 'rejected';
      if (t.passes) {
        if (m.kind === 'grant') {
          await c.query('insert into person_verified (family_id, person_id, verified_by) values ($1,$2,$3) on conflict do nothing', [m.family_id, m.person_id, `vote:${id}`]);
          status = 'granted';
        } else {
          await c.query('delete from person_verified where family_id = $1 and person_id = $2', [m.family_id, m.person_id]);
          status = 'removed';
        }
        await c.query('insert into family_history (family_id, field, old_value, new_value, by_user) values ($1,$2,$3,$4,$5)',
          [m.family_id, 'xac_minh', JSON.stringify(m.kind === 'grant' ? 'chưa' : 'đã'), JSON.stringify(m.kind === 'grant' ? 'đã xác minh' : 'gỡ xác minh'), `rule:${t.rule}`]);
      }
      await c.query('update verify_motions set status = $2, rule = $3, decided_at = now() where id = $1', [id, status, t.rule]);
      const label = m.kind === 'grant' ? 'xác minh' : 'gỡ xác minh';
      await c.query(`insert into notices (email, family_id, kind, body) select m.email, $1, 'verify', $2 from members m where m.family_id = $1 and m.status = 'active' and ${NOT_SYS}`,
        [m.family_id, status === 'rejected' ? `Biểu quyết ${label} hồ sơ đã kết thúc: không thông qua, giữ nguyên.` : `Biểu quyết ${label} hồ sơ đã kết thúc: đã thông qua.`]);
      await c.query('commit');
      if (status === 'granted') out.granted++; else if (status === 'removed') out.removed++; else out.rejected++;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }
  return out;
}

function mount(app, d) {
  const { pool, who, famOf, canRead, H, HttpError, sameSite, accountUnpledged } = d;
  // G1 (server side): the community writes below wait for the Honor Code (a signed-in account's pledged_at); 428, then the client asks.
  const pledgeWait = async (req) => { if (accountUnpledged && await accountUnpledged(req)) throw new HttpError(428, PLEDGE_MSG); };
  const activeMember = async (famId, email) => (await pool.query(`select m.status from members m where m.family_id = $1 and m.email = $2 and ${NOT_SYS} limit 1`, [famId, lc(email)])).rows[0]?.status === 'active';
  const memberOk = async (famId, w) => signed(w) && w.status === 'active' && await activeMember(famId, w.email);
  const need = (f, w) => { if (!canRead(f, w)) throw new HttpError(403, 'Dòng họ này là riêng tư.'); };
  const personOf = async (famId, pid) => {
    const p = (await pool.query('select id, data from persons where id = $1 and family_id = $2 and not deleted', [pid, famId])).rows[0];
    if (!p) throw new HttpError(404, 'Không tìm thấy người này.');
    return p;
  };

  // ---- the profile's status, its open verify vote, its locks and threads (everyone who reads the family sees the status)
  app.get('/api/persons/:id/gov', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id); need(f, w);
    const pid = String(req.params.id); await personOf(f.id, pid);
    await settleVerify(pool, Date.now(), { famId: f.id });
    const st = await stateOf(pool, f.id, pid);
    const out = { verified: st.verified, verified_at: st.verified_at, locks: st.locks, member: false };
    if (await memberOk(f.id, w)) {
      const me = lc(w.email);
      const open = (await pool.query(`select m.id, m.kind, m.proposed_by, (extract(epoch from m.vote_until) * 1000)::float8 as vote_ms,
          (select count(*)::int from verify_votes v where v.motion_id = m.id and v.choice = 'grant') as yes,
          (select count(*)::int from verify_votes v where v.motion_id = m.id and v.choice = 'reject') as no,
          (select v.choice from verify_votes v where v.motion_id = m.id and v.voter_email = $3) as mine
        from verify_motions m where m.family_id = $1 and m.person_id = $2 and m.status = 'voting' order by m.id desc limit 1`, [f.id, pid, me])).rows[0];
      const threads = (await pool.query(`select t.id, t.thread_key, t.title, t.auto, (select count(*)::int from thread_comments c where c.thread_id = t.id) as n
        from discuss_threads t where t.family_id = $1 and t.person_id = $2 order by t.id`, [f.id, pid])).rows;
      out.member = true;
      out.motion = open ? { id: Number(open.id), kind: open.kind, vote_until: Number(open.vote_ms), yes: open.yes, no: open.no, my_vote: open.mine || null, days: RG.VERIFY_DAYS } : null;
      out.has_goc = await hasGocSource(pool, f.id, pid);
      out.can_direct = await canDirect(pool, f.id, pid, w);
      out.threads = threads.map((t) => ({ id: Number(t.id), key: t.thread_key, title: t.title, auto: t.auto, count: t.n }));
      out.my_email = me;
    }
    // A claimant or an objector takes part in the claim's thread without being a member: their threads are listed to them.
    if (signed(w)) {
      const mine = (await pool.query(`select t.id, t.thread_key, t.title, t.auto, (select count(*)::int from thread_comments c where c.thread_id = t.id) as n
        from discuss_threads t where t.family_id = $1 and t.person_id = $2 and t.thread_key like 'claim:%' and (
          exists (select 1 from tree_claims c where c.id = substring(t.thread_key from 7)::bigint and lower(c.claimant_email) = $3)
          or exists (select 1 from claim_objections o where o.claim_id = substring(t.thread_key from 7)::bigint and lower(o.objector_email) = $3))
        order by t.id`, [f.id, pid, lc(w.email)])).rows;
      out.claim_threads = mine.map((t) => ({ id: Number(t.id), key: t.thread_key, title: t.title, auto: t.auto, count: t.n }));
    }
    res.set('Cache-Control', 'no-store').json(out);
  }));

  // ---- propose: grant (needs a 'goc' source) or remove. Active members only. One open vote per profile.
  app.post('/api/persons/:id/verify-motion', sameSite, H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id); need(f, w);
    await pledgeWait(req);
    if (!signed(w) || w.status !== 'active') throw new HttpError(signed(w) ? 403 : 401, 'Đăng nhập là thành viên để đề nghị.');
    const pid = String(req.params.id); const p = await personOf(f.id, pid);
    const kind = String(req.body?.kind || '');
    const client = await pool.connect();
    try {
      await client.query('begin');
      const verified = (await client.query('select 1 from person_verified where family_id=$1 and person_id=$2', [f.id, pid])).rowCount > 0;
      const hasGoc = await hasGocSource(client, f.id, pid);
      const openExists = (await client.query("select 1 from verify_motions where family_id=$1 and person_id=$2 and status='voting'", [f.id, pid])).rowCount > 0;
      const bad = RG.verifyBlock({ kind, proposerOk: true, verified, hasGoc, openExists });
      if (bad) throw new HttpError(409, bad);
      const { rows } = await client.query(`insert into verify_motions (family_id, person_id, kind, proposed_by, vote_until)
        values ($1,$2,$3,$4, now() + make_interval(days => $5)) returning id`, [f.id, pid, kind, lc(w.email), RG.VERIFY_DAYS]);
      const id = Number(rows[0].id); const name = p.data?.name || 'hồ sơ này';
      const body = kind === 'grant' ? `${name} được đề nghị “Đã xác minh”. Biểu quyết trong ${RG.VERIFY_DAYS} ngày.`
        : `Đề nghị gỡ “Đã xác minh” của ${name}. Biểu quyết trong ${RG.VERIFY_DAYS} ngày.`;
      await client.query(`insert into notices (email, family_id, kind, body) select m.email, $1, 'verify', $2 from members m where m.family_id = $1 and m.status = 'active' and ${NOT_SYS}`, [f.id, body]);
      await openThread(client, f.id, pid, `verify:${id}`, kind === 'grant' ? 'Đề nghị xác minh' : 'Đề nghị gỡ xác minh', { owner: w.email });
      await client.query('commit');
      res.json({ ok: true, id });
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }));

  // ---- vote: active members (the G2 engine: a yes/no, the vote can be changed until it closes)
  app.post('/api/gov/verify-motions/:id/vote', sameSite, H(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(404, 'Không tìm thấy biểu quyết.');
    const m0 = (await pool.query('select family_id from verify_motions where id = $1', [id])).rows[0];
    if (!m0) throw new HttpError(404, 'Không tìm thấy biểu quyết.');
    const f = await famOf(req); if (f.id !== m0.family_id) throw new HttpError(404, 'Không tìm thấy biểu quyết.');
    const w = await who(req, f.id);
    if (!signed(w)) throw new HttpError(401, 'Đăng nhập để bỏ phiếu.');
    await settleVerify(pool, Date.now(), { famId: f.id });
    const m = (await pool.query('select m.status, (extract(epoch from m.vote_until) * 1000)::float8 as vote_ms from verify_motions m where m.id = $1', [id])).rows[0];
    const eligible = await memberOk(f.id, w);
    const choice = String(req.body?.choice || '');
    const choiceVal = choice === 'yes' ? 'grant' : choice === 'no' ? 'reject' : choice;
    const bad = RG2.motionVoteBlock({ motion: m ? { status: m.status, vote_ms: m.vote_ms } : null, eligible, choice: choiceVal, nowMs: Date.now() });
    if (bad) throw new HttpError(eligible ? 409 : 403, bad);
    await pool.query(`insert into verify_votes (motion_id, voter_email, choice) values ($1,$2,$3)
      on conflict (motion_id, voter_email) do update set choice = excluded.choice, created_at = now()`, [id, lc(w.email), choiceVal]);
    res.json({ ok: true, choice: choiceVal });
  }));

  // ---- unlock a field (managers, curators): the flips before now no longer count
  app.post('/api/persons/:id/locks/:field/unlock', sameSite, H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id); need(f, w);
    const pid = String(req.params.id); await personOf(f.id, pid);
    if (!signed(w) && !w.code) throw new HttpError(401, 'Đăng nhập để mở khóa.');
    if (!(await canDirect(pool, f.id, pid, w))) throw new HttpError(403, 'Chỉ Chủ họ, Người quản lý, Người hiệu đính hoặc người quản lý hồ sơ mở khóa được.');
    const r = await pool.query(`update person_field_locks set locked_until = now(), unlocked_at = now()
      where family_id = $1 and person_id = $2 and field = $3 and locked_until > now()`, [f.id, pid, String(req.params.field)]);
    if (!r.rowCount) throw new HttpError(404, 'Mục này không bị khóa.');
    res.json({ ok: true });
  }));

  // ---- threads: get or create one (profile | lock:<field> | sug:<id> | verify:<id>). Members, and the item's owner.
  const KEY = /^(profile|lock:[a-z_]{1,40}|sug:\d{1,12}|verify:\d{1,12}|claim:\d{1,12})$/;
  app.post('/api/persons/:id/threads', sameSite, H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id); need(f, w);
    if (!signed(w)) throw new HttpError(401, 'Đăng nhập để thảo luận.');
    await pledgeWait(req);
    const pid = String(req.params.id); await personOf(f.id, pid);
    const key = String(req.body?.key || 'profile');
    if (!KEY.test(key)) throw new HttpError(400, 'Mục thảo luận không hợp lệ.');
    let owner = null; let title = 'Thảo luận về hồ sơ';
    if (key.startsWith('sug:')) {
      const s = (await pool.query('select account_email, person_id, family_id from suggestions where id = $1', [key.slice(4)])).rows[0];
      if (!s || s.family_id !== f.id || s.person_id !== pid) throw new HttpError(404, 'Không tìm thấy góp ý.');
      owner = s.account_email; title = 'Góp ý';
    } else if (key.startsWith('verify:')) {
      const m = (await pool.query('select proposed_by, person_id, family_id from verify_motions where id = $1', [key.slice(7)])).rows[0];
      if (!m || m.family_id !== f.id || m.person_id !== pid) throw new HttpError(404, 'Không tìm thấy biểu quyết.');
      owner = m.proposed_by; title = 'Biểu quyết xác minh';
    } else if (key.startsWith('claim:')) {
      const c = (await pool.query('select claimant_email, person_id, family_id from tree_claims where id = $1', [key.slice(6)])).rows[0];
      if (!c || c.family_id !== f.id || c.person_id !== pid) throw new HttpError(404, 'Không tìm thấy đơn.');
      owner = c.claimant_email; title = 'Đơn nhận quản lý';
    } else if (key.startsWith('lock:')) title = `Mục bị khóa: ${key.slice(5)}`;
    const member = await memberOk(f.id, w);
    const party = key.startsWith('claim:') && await claimParty(pool, key.slice(6), w.email);
    if (!member && !party && !(owner && lc(owner) === lc(w.email))) throw new HttpError(403, 'Chỉ thành viên dòng họ và người gửi góp ý hoặc đề nghị này mở được thảo luận.');
    const id = await openThread(pool, f.id, pid, key, title, { owner });
    res.json({ ok: true, id });
  }));

  // Who may read or join a thread: an active member, an invited mediator, or the item's owner.
  async function threadCtx(req, id) {
    if (!Number.isInteger(id) || id < 1) throw new HttpError(404, 'Không tìm thấy thảo luận.');
    const t = (await pool.query('select * from discuss_threads where id = $1', [id])).rows[0];
    if (!t) throw new HttpError(404, 'Không tìm thấy thảo luận.');
    const f = await famOf(req); if (f.id !== t.family_id) throw new HttpError(404, 'Không tìm thấy thảo luận.');
    const w = await who(req, f.id); need(f, w);
    const me = lc(w.email);
    const member = await memberOk(f.id, w);
    const invited = signed(w) && (await pool.query('select 1 from thread_mediators where thread_id = $1 and email = $2', [id, me])).rowCount > 0;
    const owner = signed(w) && !!t.owner_email && lc(t.owner_email) === me;
    const party = String(t.thread_key).startsWith('claim:') && signed(w) && await claimParty(pool, String(t.thread_key).slice(6), me);
    return { t, f, w, me, member, invited, owner, party, allowed: member || invited || owner || party };
  }
  const commentView = (c, me) => ({ id: Number(c.id), name: c.author_name || c.author_email, mine: lc(c.author_email) === me, mediator: !!c.mediator,
    body: c.withdrawn_at || c.hidden_at ? null : c.body, withdrawn: !!c.withdrawn_at, hidden: !!c.hidden_at, hidden_reason: c.hidden_at ? c.hidden_reason : null,
    edited: !!c.edited_at, created_at: c.created_at, can_edit: lc(c.author_email) === me && !c.withdrawn_at && !c.hidden_at });

  app.get('/api/threads/:id', H(async (req, res) => {
    const c = await threadCtx(req, Number(req.params.id));
    if (!signed(c.w)) throw new HttpError(401, 'Đăng nhập để xem thảo luận.');
    if (!c.allowed) throw new HttpError(403, 'Chỉ thành viên dòng họ, hòa giải viên được mời và người gửi góp ý liên quan xem được thảo luận này.');
    const rows = (await pool.query(`select cm.*, exists (select 1 from thread_mediators tm where tm.thread_id = cm.thread_id and tm.email = cm.author_email) as mediator
      from thread_comments cm where cm.thread_id = $1 order by cm.id`, [c.t.id])).rows;
    const meds = (await pool.query('select email from thread_mediators where thread_id = $1 order by created_at, email', [c.t.id])).rows;
    const names = new Map((await pool.query('select lower(email) as email, name from members where family_id = $1', [c.t.family_id])).rows.map((r) => [r.email, r.name]));
    res.set('Cache-Control', 'no-store').json({
      thread: { id: Number(c.t.id), person_id: c.t.person_id, key: c.t.thread_key, title: c.t.title, auto: c.t.auto },
      comments: rows.map((r) => commentView(r, c.me)),
      mediators: meds.map((m) => ({ email: m.email, name: names.get(lc(m.email)) || '' })),
      can_comment: c.allowed, can_invite: c.member || await canDirect(pool, c.t.family_id, c.t.person_id, c.w), can_hide: await canDirect(pool, c.t.family_id, c.t.person_id, c.w), me: c.me,
      rate: RG.RATE,
    });
  }));

  app.post('/api/threads/:id/comments', sameSite, H(async (req, res) => {
    const c = await threadCtx(req, Number(req.params.id));
    await pledgeWait(req);
    const rateCount = signed(c.w) ? (await pool.query(`select count(*)::int as n from thread_comments where author_email = $1 and created_at > now() - make_interval(mins => $2)`, [c.me, RG.RATE.minutes])).rows[0].n : 0;
    const bad = RG.commentBlock({ signed: signed(c.w), allowed: c.allowed, body: req.body?.body, rateCount });
    if (bad) throw new HttpError(rateCount >= RG.RATE.max ? 429 : (!c.allowed && signed(c.w) ? 403 : 400), bad);
    const body = String(req.body.body).trim();
    const { rows } = await pool.query('insert into thread_comments (thread_id, author_email, author_name, body) values ($1,$2,$3,$4) returning id',
      [c.t.id, c.me, String(c.w.name || c.w.email).slice(0, 120), body]);
    res.json({ ok: true, id: Number(rows[0].id) });
  }));

  const ownComment = async (req) => {
    const id = Number(req.params.id);
    const row = (await pool.query(`select cm.*, t.family_id, t.person_id from thread_comments cm join discuss_threads t on t.id = cm.thread_id where cm.id = $1`, [id])).rows[0];
    if (!row) throw new HttpError(404, 'Không tìm thấy bình luận.');
    const f = await famOf(req); if (f.id !== row.family_id) throw new HttpError(404, 'Không tìm thấy bình luận.');
    const w = await who(req, f.id);
    if (!signed(w) || lc(row.author_email) !== lc(w.email)) throw new HttpError(403, 'Chỉ người viết bình luận này sửa hoặc rút lại được.');
    if (row.withdrawn_at || row.hidden_at) throw new HttpError(409, 'Bình luận này không còn sửa được.');
    return { row, w, f };
  };
  app.patch('/api/comments/:id', sameSite, H(async (req, res) => {
    const { row, w } = await ownComment(req);
    const bad = RG.commentBlock({ signed: signed(w), allowed: true, body: req.body?.body, rateCount: 0 });
    if (bad) throw new HttpError(400, bad);
    await pool.query('update thread_comments set body = $2, edited_at = now() where id = $1', [row.id, String(req.body.body).trim()]);
    res.json({ ok: true });
  }));
  app.post('/api/comments/:id/withdraw', sameSite, H(async (req, res) => {
    const { row } = await ownComment(req);
    await pool.query('update thread_comments set withdrawn_at = now() where id = $1', [row.id]);
    res.json({ ok: true });
  }));
  // A manager hides an abusive comment with a reason. The text stays in the record; everyone sees it as hidden.
  app.post('/api/comments/:id/hide', sameSite, H(async (req, res) => {
    const id = Number(req.params.id);
    const row = (await pool.query('select cm.id, cm.hidden_at, t.family_id, t.person_id from thread_comments cm join discuss_threads t on t.id = cm.thread_id where cm.id = $1', [id])).rows[0];
    if (!row) throw new HttpError(404, 'Không tìm thấy bình luận.');
    const f = await famOf(req); if (f.id !== row.family_id) throw new HttpError(404, 'Không tìm thấy bình luận.');
    const w = await who(req, f.id);
    if (!signed(w) && !w.code) throw new HttpError(401, 'Đăng nhập để ẩn bình luận.');
    const bad = RG.hideBlock({ manager: await canDirect(pool, f.id, row.person_id, w), reason: req.body?.reason });
    if (bad) throw new HttpError(403, bad);
    await pool.query('update thread_comments set hidden_at = now(), hidden_by = $2, hidden_reason = $3 where id = $1',
      [id, lc(w.email) || 'quản lý', String(req.body.reason).trim().slice(0, RG.HIDE_REASON_MAX)]);
    res.json({ ok: true, hidden: true });
  }));

  // Invite up to two volunteer mediators to a thread (active members). Each gets a notice. They decide nothing.
  app.post('/api/threads/:id/mediators', sameSite, H(async (req, res) => {
    const c = await threadCtx(req, Number(req.params.id));
    // A family manager (Chủ họ, Người quản lý, Người hiệu đính, a person's manager) may invite on any thread; members may not, unless they manage.
    if (!c.member && !(await canDirect(pool, c.t.family_id, c.t.person_id, c.w))) throw new HttpError(403, 'Chỉ thành viên dòng họ mời hòa giải viên.');
    const asked = [...new Set((Array.isArray(req.body?.emails) ? req.body.emails : []).map(lc).filter(Boolean))].slice(0, 5);
    const already = new Set((await pool.query('select email from thread_mediators where thread_id = $1', [c.t.id])).rows.map((r) => lc(r.email)));
    const requested = asked.filter((e) => !already.has(e));
    if (asked.length && !requested.length) throw new HttpError(409, 'Hòa giải viên này đã được mời.');
    const volunteers = new Set((await pool.query('select email from mediator_volunteers where email = any($1::text[])', [requested])).rows.map((r) => lc(r.email)));
    const bad = RG.inviteBlock({ invitedCount: already.size, requested, volunteers });
    if (bad) throw new HttpError(409, bad);
    for (const e of requested) {
      await pool.query('insert into thread_mediators (thread_id, email, invited_by) values ($1,$2,$3) on conflict do nothing', [c.t.id, e, c.me]);
      await pool.query('insert into notices (email, family_id, kind, body) values ($1,$2,$3,$4)', [e, c.t.family_id, 'mediator',
        `Bạn được mời làm hòa giải viên trong thảo luận “${c.t.title}”. Hòa giải viên trao đổi, không quyết định thay dòng họ.`]);
    }
    res.json({ ok: true, invited: requested });
  }));

  // Community volunteers: a signed-in person opts in (Cài đặt). The list is shown to signed-in people only.
  app.get('/api/me/mediator', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    res.set('Cache-Control', 'no-store');
    if (!signed(w)) return res.json({ signed_in: false, on: false });
    const on = (await pool.query('select 1 from mediator_volunteers where email = $1', [lc(w.email)])).rowCount > 0;
    res.json({ signed_in: true, on });
  }));
  app.post('/api/me/mediator', sameSite, H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!signed(w)) throw new HttpError(401, 'Đăng nhập để đăng ký làm hòa giải viên.');
    const on = req.body?.on === true;
    if (on) await pool.query('insert into mediator_volunteers (email, name) values ($1,$2) on conflict (email) do update set name = excluded.name', [lc(w.email), String(w.name || '').slice(0, 120)]);
    else await pool.query('delete from mediator_volunteers where email = $1', [lc(w.email)]);
    res.json({ ok: true, on });
  }));
  app.get('/api/mediators', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!signed(w)) throw new HttpError(401, 'Đăng nhập để xem danh sách hòa giải viên.');
    const { rows } = await pool.query('select email, name from mediator_volunteers order by name nulls last, email limit 200');
    res.set('Cache-Control', 'no-store').json({ items: rows.map((r) => ({ email: r.email, name: r.name || r.email })) });
  }));
}

module.exports = { mount, stateOf, gatedFields, canDirect, lockDueFor, lockFields, settleVerify, hasGocSource, openThread, claimParty };
