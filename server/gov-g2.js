// Governance G2: the trusted list per profile (person_trusted), earned reputation (accepted góp ý minus 2 x rejected,
// per family, 365 days; shown only to the person), family thresholds, and the curator vote (curator_motions, curator_votes).
// Rules in gov-g2-rules.js. The hourly sweep (server.js) settles due motions; reads settle them too. Nothing is promoted
// without a passed vote. Mounted by server.js (mount) and used by /api/suggest (isTrusted) and /api/members (membersExtras).
'use strict';
const RG = require('./gov-g2-rules');
const CR = require('./claim-rules');
const PM = require('./person-managers');
const { SYSTEM_MEMBER_SQL } = require('./system-accounts');

const lc = (s) => RG.norm(s);
const MEMBER_OK = `m.status = 'active' and not ${SYSTEM_MEMBER_SQL.replace(/members\./g, 'm.')}`;
// Accepted and rejected góp ý per account email in one family, reviewed within the window. Counts only; the caller decides who sees them.
async function countsOf(q, famId, email = null) {
  const { rows } = await q.query(`select lower(account_email) as email,
      count(*) filter (where status = 'approved')::int as accepted, count(*) filter (where status = 'rejected')::int as rejected
    from suggestions where family_id = $1 and account_email is not null and status in ('approved', 'rejected')
      and reviewed_at >= now() - make_interval(days => $2) ${email ? 'and lower(account_email) = $3' : ''} group by lower(account_email)`,
  email ? [famId, RG.REP_WINDOW_DAYS, lc(email)] : [famId, RG.REP_WINDOW_DAYS]);
  return new Map(rows.map((r) => [r.email, { accepted: r.accepted, rejected: r.rejected }]));
}
async function thresholdsOf(q, famId) {
  const { rows } = await q.query('select rep_editor_at, rep_curator_at from families where id = $1', [famId]);
  return RG.thresholdsOf(rows[0]);
}
// Members page extras (managers only): the emails whose score earns the Biên tab suggestion, and the thresholds.
async function membersExtras(q, famId) {
  const th = await thresholdsOf(q, famId);
  const counts = await countsOf(q, famId);
  const { rows } = await q.query(`select lower(email) as email, role from members m where family_id = $1 and status = 'active'`, [famId]);
  const suggest = new Set(rows.filter((r) => RG.editorSuggested(score(counts, r.email), r.role, th.editor_at)).map((r) => r.email));
  return { thresholds: th, suggest };
}
const score = (counts, email) => { const c = counts.get(lc(email)); return c ? RG.reputationOf(c) : 0; };

// Is this signed-in email a trusted person of this profile (an active member, listed for the person)?
async function isTrusted(q, famId, personId, email) {
  if (!email || !personId) return false;
  const { rowCount } = await q.query(`select 1 from person_trusted t join members m on m.family_id = t.family_id and m.email = t.email
    where t.family_id = $1 and t.person_id = $2 and t.email = $3 and ${MEMBER_OK} limit 1`, [famId, personId, lc(email)]);
  return rowCount > 0;
}

function mount(app, d) {
  const { pool, who, famOf, canRead, H, HttpError, readSession } = d;
  const signedIn = (w) => !!w.email && !w.code;
  const activeMember = async (famId, email) => (await pool.query(`select m.email, m.name, m.role, m.status, ${SYSTEM_MEMBER_SQL.replace(/members\./g, 'm.')} as system
    from members m where m.family_id = $1 and m.email = $2`, [famId, lc(email)])).rows[0] || null;
  const famRoleOk = (w) => w.role === 'owner' || w.role === 'admin' || !!w.code; // family managers (an editor code is admin)
  const emailOf = (req) => lc(readSession(req)?.email) || null;

  // ---- the trusted list (profile ⋯ "Người tin cậy"): the person's managers and the family's owners and admins only.
  async function trustedCtx(req, personId) {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!canRead(f, w)) throw new HttpError(403, 'Dòng họ này là riêng tư.');
    const p = (await pool.query('select id from persons where id = $1 and family_id = $2 and not deleted', [personId, f.id])).rows[0];
    if (!p) throw new HttpError(404, 'Không tìm thấy người này.');
    const manager = signedIn(w) && (famRoleOk(w) || await PM.isManager(pool, f.id, personId, w.email));
    return { f, w, manager };
  }
  app.get('/api/persons/:id/trusted', H(async (req, res) => {
    const { f, manager } = await trustedCtx(req, String(req.params.id));
    if (!manager) throw new HttpError(403, 'Chỉ người quản lý hồ sơ và Chủ họ, Người quản lý xem được danh sách này.');
    const { rows } = await pool.query(`select t.email, m.name from person_trusted t left join members m on m.family_id = t.family_id and m.email = t.email
      where t.person_id = $1 and t.family_id = $2 order by t.email`, [String(req.params.id), f.id]);
    res.set('Cache-Control', 'no-store').json({ items: rows.map((r) => ({ email: r.email, name: r.name || '' })) });
  }));
  app.post('/api/persons/:id/trusted', H(async (req, res) => {
    const personId = String(req.params.id);
    const { f, w, manager } = await trustedCtx(req, personId);
    if (!manager) throw new HttpError(403, 'Chỉ người quản lý hồ sơ và Chủ họ, Người quản lý thêm được người tin cậy.');
    if (!signedIn(w)) throw new HttpError(401, 'Đăng nhập để sửa danh sách.');
    const on = req.body?.on !== false;
    const email = lc(req.body?.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpError(400, 'Email không hợp lệ.');
    const member = await activeMember(f.id, email);
    const bad = RG.trustBlock({ manager: true, member: member ? { status: member.status, system: member.system } : null, on });
    if (bad) throw new HttpError(409, bad);
    if (on) await pool.query('insert into person_trusted (family_id, person_id, email, added_by) values ($1,$2,$3,$4) on conflict do nothing', [f.id, personId, email, lc(w.email)]);
    else await pool.query('delete from person_trusted where person_id = $1 and family_id = $2 and email = $3', [personId, f.id, email]);
    res.json({ ok: true, email, on });
  }));

  // ---- reputation: the signed-in person's own number (never anyone else's).
  app.get('/api/me/reputation', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    res.set('Cache-Control', 'no-store');
    if (!signedIn(w)) return res.json({ signed_in: false });
    const c = (await countsOf(pool, f.id, w.email)).get(lc(w.email)) || { accepted: 0, rejected: 0 };
    res.json({ signed_in: true, score: RG.reputationOf(c), accepted: c.accepted, rejected: c.rejected, days: RG.REP_WINDOW_DAYS });
  }));

  // ---- family thresholds (managers). Read and write: owners and admins.
  app.get('/api/gov/settings', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!famRoleOk(w)) throw new HttpError(signedIn(w) ? 403 : 401, 'Chỉ Chủ họ và Người quản lý xem được ngưỡng này.');
    res.set('Cache-Control', 'no-store').json({ ...(await thresholdsOf(pool, f.id)), defaults: { editor_at: RG.DEFAULT_EDITOR_AT, curator_at: RG.DEFAULT_CURATOR_AT } });
  }));
  app.post('/api/gov/settings', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!famRoleOk(w)) throw new HttpError(signedIn(w) ? 403 : 401, 'Chỉ Chủ họ và Người quản lý đổi được ngưỡng này.');
    const bad = RG.thresholdsBlock(req.body || {}); if (bad) throw new HttpError(400, bad);
    await pool.query('update families set rep_editor_at = $2, rep_curator_at = $3 where id = $1', [f.id, Number(req.body.editor_at), Number(req.body.curator_at)]);
    res.json({ ok: true, editor_at: Number(req.body.editor_at), curator_at: Number(req.body.curator_at) });
  }));

  // ---- the curator vote: list (members and above), propose (managers or a signed-in member), vote (active members).
  const motionView = (m, mine, names) => ({ id: Number(m.id), kind: m.kind, email: m.email, name: m.name || '', status: m.status, rule: m.rule || null,
    vote_until: m.vote_ms == null ? null : Number(m.vote_ms), decided_at: m.decided_at || null, yes: m.yes || 0, no: m.no || 0,
    my_vote: mine.get(Number(m.id)) || null, proposed_by: names.get(lc(m.proposed_by)) || '' });
  async function motionRows(q, famId) {
    return (await q.query(`select m.*, (extract(epoch from m.vote_until) * 1000)::float8 as vote_ms,
        (select count(*)::int from curator_votes v where v.motion_id = m.id and v.choice = 'grant') as yes,
        (select count(*)::int from curator_votes v where v.motion_id = m.id and v.choice = 'reject') as no
      from curator_motions m where m.family_id = $1 order by m.id desc limit 30`, [famId])).rows;
  }
  app.get('/api/gov/curators', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!signedIn(w)) throw new HttpError(401, 'Đăng nhập để xem Người hiệu đính.');
    if (w.status !== 'active') throw new HttpError(403, 'Chỉ thành viên dòng họ xem được.');
    await settleMotions(pool, Date.now(), { famId: f.id });
    const mine = new Map((await pool.query(`select v.motion_id, v.choice from curator_votes v join curator_motions m on m.id = v.motion_id
      where m.family_id = $1 and v.voter_email = $2`, [f.id, lc(w.email)])).rows.map((r) => [Number(r.motion_id), r.choice]));
    const rows = await motionRows(pool, f.id);
    const names = new Map((await pool.query('select lower(email) as email, name from members where family_id = $1', [f.id])).rows.map((r) => [r.email, r.name || '']));
    const curators = (await pool.query(`select email, name from members where family_id = $1 and role = 'curator' and status = 'active' order by name, email`, [f.id])).rows;
    res.set('Cache-Control', 'no-store').json({
      curators: curators.map((c) => ({ email: c.email, name: c.name || c.email })),
      motions: rows.map((m) => motionView(m, mine, names)),
      can_propose: signedIn(w) && w.status === 'active', my_email: lc(w.email), days: RG.MOTION_DAYS,
    });
  }));
  app.post('/api/gov/motions', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!signedIn(w) || w.status !== 'active') throw new HttpError(signedIn(w) ? 403 : 401, 'Đăng nhập là thành viên để đề nghị.');
    const kind = String(req.body?.kind || ''); const email = lc(req.body?.email);
    const client = await pool.connect();
    try {
      await client.query('begin');
      const target = await activeMember(f.id, email);
      const th = await thresholdsOf(client, f.id);
      const c = (await countsOf(client, f.id, email)).get(email) || { accepted: 0, rejected: 0 };
      const eligible = !!target && RG.curatorEligible(RG.reputationOf(c), target.role, th.curator_at);
      const open = (await client.query("select 1 from curator_motions where family_id = $1 and email = $2 and status = 'voting'", [f.id, email])).rowCount > 0;
      const bad = RG.motionBlock({ kind, proposerOk: true, target: target ? { role: target.role, status: target.status, system: target.system } : null, eligible: kind === 'grant' ? eligible : true, openExists: open });
      if (bad) throw new HttpError(409, bad);
      const { rows } = await client.query(`insert into curator_motions (family_id, email, name, kind, proposed_by, vote_until)
        values ($1,$2,$3,$4,$5, now() + make_interval(days => $6)) returning id`, [f.id, email, target.name || null, kind, lc(w.email), RG.MOTION_DAYS]);
      const id = Number(rows[0].id);
      const body = kind === 'grant' ? `${target.name || email} được đề nghị làm Người hiệu đính. Biểu quyết trong ${RG.MOTION_DAYS} ngày.`
        : `Đề nghị bỏ vai trò Người hiệu đính của ${target.name || email}. Biểu quyết trong ${RG.MOTION_DAYS} ngày.`;
      await client.query(`insert into notices (email, family_id, kind, body) select m.email, $1, 'curator', $2 from members m
        where m.family_id = $1 and m.status = 'active' and not ${SYSTEM_MEMBER_SQL.replace(/members\./g, 'm.')}`, [f.id, body]);
      await client.query('commit');
      res.json({ ok: true, id });
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }));
  app.post('/api/gov/motions/:id/vote', H(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(404, 'Không tìm thấy biểu quyết.');
    const m0 = (await pool.query('select family_id from curator_motions where id = $1', [id])).rows[0];
    if (!m0) throw new HttpError(404, 'Không tìm thấy biểu quyết.');
    const f = await famOf(req); if (f.id !== m0.family_id) throw new HttpError(404, 'Không tìm thấy biểu quyết.');
    const w = await who(req, f.id);
    if (!signedIn(w)) throw new HttpError(401, 'Đăng nhập để bỏ phiếu.');
    await settleMotions(pool, Date.now(), { famId: f.id });
    const m = (await pool.query(`select m.*, (extract(epoch from m.vote_until) * 1000)::float8 as vote_ms from curator_motions m where m.id = $1`, [id])).rows[0];
    const me = await activeMember(f.id, w.email);
    const eligible = !!me && me.status === 'active' && !me.system && lc(w.email) !== m.email;
    const choice = String(req.body?.choice || '');
    const bad = RG.motionVoteBlock({ motion: m ? { status: m.status, vote_ms: m.vote_ms, email: m.email } : null, eligible, choice, nowMs: Date.now() });
    if (bad) throw new HttpError(eligible ? 409 : 403, bad);
    await pool.query(`insert into curator_votes (motion_id, voter_email, choice) values ($1,$2,$3)
      on conflict (motion_id, voter_email) do update set choice = excluded.choice, created_at = now()`, [id, lc(w.email), choice]);
    res.json({ ok: true, choice });
  }));

}

// Settles every due motion (or the family's, when famId is given). A grant that passes makes a member or editor a curator;
// a remove that passes returns the curator to the role before the last granted motion (or editor). Each is one transaction.
async function settleMotions(pool, nowMs = Date.now(), { famId = null } = {}) {
  const out = { granted: 0, removed: 0, rejected: 0 };
  const ids = (await pool.query(`select id from curator_motions where status = 'voting' and vote_until <= to_timestamp($1::float8 / 1000.0)
    ${famId ? 'and family_id = $2' : ''} order by id limit 200`, famId ? [nowMs, famId] : [nowMs])).rows.map((r) => Number(r.id));
  for (const id of ids) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      const m = (await c.query(`select m.*, (extract(epoch from m.vote_until) * 1000)::float8 as vote_ms from curator_motions m where id = $1 for update skip locked`, [id])).rows[0];
      if (!m || !RG.motionDue({ status: m.status, vote_ms: m.vote_ms }, nowMs)) { await c.query('rollback'); continue; }
      const members = new Set((await c.query(`select lower(m.email) as email from members m where m.family_id = $1 and m.status = 'active' and not ${SYSTEM_MEMBER_SQL.replace(/members\./g, 'm.')}`, [m.family_id])).rows.map((r) => r.email));
      const votes = (await c.query('select voter_email, choice from curator_votes where motion_id = $1', [id])).rows
        .filter((v) => members.has(v.voter_email) && v.voter_email !== m.email);
      const t = RG.motionOutcome(votes.map((v) => v.choice));
      let rule = t.rule; let status = 'rejected'; let fromRole = null;
      if (t.passes) {
        const target = (await c.query('select role from members where family_id = $1 and email = $2 for update', [m.family_id, m.email])).rows[0];
        if (m.kind === 'grant') {
          if (target && ['member', 'editor'].includes(target.role)) {
            await c.query("update members set role = 'curator' where family_id = $1 and email = $2", [m.family_id, m.email]);
            await c.query('insert into family_history (family_id, field, old_value, new_value, by_user) values ($1,$2,$3,$4,$5)',
              [m.family_id, 'quan_ly', target.role, `người hiệu đính: ${m.name || m.email}`, `rule:${rule}`]);
            fromRole = target.role; status = 'granted';
          } else rule = 'target_changed';
        } else if (target && target.role === 'curator') {
          // back to the role the last granted motion recorded (from_role); editor when none is recorded
          const last = (await c.query(`select from_role from curator_motions where family_id = $1 and email = $2 and kind = 'grant' and status = 'granted'
            order by id desc limit 1`, [m.family_id, m.email])).rows[0];
          const role = last && ['member', 'editor'].includes(last.from_role) ? last.from_role : 'editor';
          await c.query("update members set role = $3 where family_id = $1 and email = $2", [m.family_id, m.email, role]);
          await c.query('insert into family_history (family_id, field, old_value, new_value, by_user) values ($1,$2,$3,$4,$5)',
            [m.family_id, 'quan_ly', 'người hiệu đính', `${role === 'member' ? 'thành viên' : 'biên tập viên'}: ${m.name || m.email}`, `rule:${rule}`]);
          status = 'granted';
        } else rule = 'target_changed';
      }
      await c.query('update curator_motions set status = $2, rule = $3, from_role = $4, decided_at = now() where id = $1', [id, status, rule, fromRole]);
      await c.query('commit');
      if (status === 'granted') out[m.kind === 'grant' ? 'granted' : 'removed']++; else out.rejected++;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }
  return out;
}

module.exports = { mount, isTrusted, membersExtras, countsOf, settleMotions, thresholdsOf };
