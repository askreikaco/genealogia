// Governance G1: the Honor Code pledge (signed-in accounts), watching a profile, and the notices a change makes.
// Tables: accounts.pledged_at (migration 055), person_watches. A notice is kind 'watch:<person id>' in the existing
// notices table, so it shows in the notices banner (GET /api/notices) and at most one per person per watcher per day
// (Vietnam time). The actor who made the change is never told. Rules in gov-rules.js.
'use strict';
const { reasonOf, watchNoticeBody, relationPersons } = require('./gov-rules');
const EV = require('./events');
const { SYSTEM_MEMBER_SQL } = require('./system-accounts');

const lc = (s) => String(s || '').trim().toLowerCase();
const watchKind = (personId) => `watch:${personId}`;

// Writes one notice for each watcher of each changed person (no notice to the actor). Called after a commit.
async function notifyWatchers(pool, { famId, personIds, actorEmail }) {
  const R = await EV.rules();
  const actor = lc(actorEmail);
  for (const pid of new Set((personIds || []).filter(Boolean))) {
    const { rows: pr } = await pool.query('select data from persons where id=$1 and family_id=$2 and not deleted', [pid, famId]);
    if (!pr.length) continue;
    const { rows: ws } = await pool.query('select email from person_watches where person_id=$1 and family_id=$2 and email <> $3', [pid, famId, actor]);
    for (const { email } of ws) {
      const dup = await pool.query(`select 1 from notices where email=$1 and kind=$2
        and created_at >= (date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh') limit 1`, [email, watchKind(pid)]);
      if (dup.rowCount) continue;
      const member = (await pool.query(`select 1 from members where family_id=$1 and email=$2 and status='active' and not ${SYSTEM_MEMBER_SQL} limit 1`, [famId, email])).rowCount > 0;
      const seeDetails = R.canSeeEventsOf(pr[0].data, { member, familyReadable: true }); // a living person's name stays off the notice for a non-member
      await pool.query('insert into notices (email, family_id, kind, body) values ($1,$2,$3,$4)',
        [email, famId, watchKind(pid), watchNoticeBody({ name: seeDetails ? pr[0].data.name : '', seeDetails })]);
    }
  }
}

// Sets the reason on the history rows this transaction wrote for this author (now() is the transaction start).
async function stampReason(client, byUser, reason) {
  const r = reasonOf(reason); if (!r) return;
  await client.query('update history set reason=$2 where at = now() and reason is null and by_user=$1', [byUser, r]);
}

// The Honor Code (G1) is given when the account is created, or at a sign-in for an account that has none (POST /api/me/pledge,
// note AT_SIGNIN). /api/me reports it: { pledged_at, pledged_how (from the latest audit row: signup, invite, system, backfill,
// at sign-in), pledge_required }; pledge_required is true only for a signed-in account (with an account id) that has not agreed.
const HOW = { signup: 'khi tạo tài khoản', invite: 'qua lời mời', system: 'do hệ thống tạo', backfill: 'trước khi có mục này' };
const AT_SIGNIN = 'đồng ý khi đăng nhập';
const activeAid = (all) => { const acc = all && all.accs && all.accs[all.a]; return acc && acc.k === 'g' && acc.aid ? acc.aid : null; };
async function agreementOf(pool, all) {
  const aid = activeAid(all);
  if (!aid) return { pledged_at: null, pledged_how: null, pledge_required: false };
  const { rows } = await pool.query("select a.pledged_at, (select note from pledge_audit where account_id = a.id order by at desc, id desc limit 1) as note from accounts a where a.id = $1", [aid]);
  const r = rows[0];
  if (!r) return { pledged_at: null, pledged_how: null, pledge_required: false };
  if (!r.pledged_at) return { pledged_at: null, pledged_how: null, pledge_required: true };
  const via = String(r.note || '').replace('đồng ý cam kết qua ', '');
  return { pledged_at: new Date(r.pledged_at).toISOString(), pledged_how: r.note === AT_SIGNIN ? 'khi đăng nhập' : HOW[via] || HOW.system, pledge_required: false };
}

// The write gate (MASTER 2026-12-01): an account that has not agreed (pledged_at null) reads but does not write until it
// agrees. Every non-GET /api/ request from such an active account gets 428 { error: 'pledge_required' }, except the routes
// that manage the account and its sign-in (PLEDGE_FREE). Editor-code, device and guest sessions have no account: not gated.
const PLEDGE_FREE = /^\/api\/((login|logout)$|me\/(pledge|prefs|digest)$|accounts?(\/|$)|auth\/|passkey\/|device\/(start|poll)$|notices\/read$|cal-token|ai\/connections\/[^/]+\/revoke$|invites\/peek$|test\/)/;
function pledgeGate(pool, readSessionAll) {
  return async (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' || !req.path.startsWith('/api/') || PLEDGE_FREE.test(req.path)) return next();
    let aid = null;
    try { aid = activeAid(readSessionAll(req)); } catch { aid = null; }
    if (!aid) return next();
    try {
      const { rows } = await pool.query('select pledged_at from accounts where id = $1', [aid]);
      if (rows[0] && !rows[0].pledged_at) return res.status(428).json({ error: 'pledge_required' });
    } catch (e) { return next(e); }
    next();
  };
}

function mount(app, d) {
  const { pool, who, famOf, canRead, H, HttpError, readSessionAll, sameSite } = d;
  const signed = (w) => !!w.email && !w.code;

  // The signed-in account agrees to the Honor Code (the sheet at sign-in, or after a 428). One transaction: pledged_at and
  // one pledge_audit row. Already agreed: 200, nothing written.
  app.post('/api/me/pledge', sameSite, H(async (req, res) => {
    const all = readSessionAll(req); const aid = activeAid(all);
    if (!aid) throw new HttpError(401, 'Đăng nhập để đồng ý cam kết.');
    const c = await pool.connect();
    try {
      await c.query('begin');
      const { rows } = await c.query('select pledged_at from accounts where id = $1 for update', [aid]);
      if (!rows.length) throw new HttpError(401, 'Đăng nhập để đồng ý cam kết.');
      if (!rows[0].pledged_at) {
        await c.query('update accounts set pledged_at = now() where id = $1', [aid]);
        await c.query('insert into pledge_audit (account_id, note) values ($1, $2)', [aid, AT_SIGNIN]);
      }
      await c.query('commit');
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, ...(await agreementOf(pool, all)) });
  }));

  // The person ids the signed-in viewer watches in this family (the profile ⋯ menu reads them).
  app.get('/api/watches', H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!canRead(f, w)) throw new HttpError(403, 'Dòng họ này là riêng tư.');
    res.set('Cache-Control', 'no-store');
    if (!signed(w)) return res.json({ ids: [] });
    const { rows } = await pool.query('select person_id from person_watches where email=$1 and family_id=$2', [lc(w.email), f.id]);
    res.json({ ids: rows.map((r) => r.person_id) });
  }));

  app.post('/api/persons/:id/watch', sameSite, H(async (req, res) => {
    const f = await famOf(req); const w = await who(req, f.id);
    if (!canRead(f, w)) throw new HttpError(403, 'Dòng họ này là riêng tư.');
    if (!signed(w)) throw new HttpError(401, 'Đăng nhập để theo dõi hồ sơ.');
    const pid = String(req.params.id);
    const { rowCount } = await pool.query('select 1 from persons where id=$1 and family_id=$2 and not deleted', [pid, f.id]);
    if (!rowCount) throw new HttpError(404, 'Không tìm thấy người này.');
    const on = req.body?.on === true;
    if (on) await pool.query('insert into person_watches (email, person_id, family_id) values ($1,$2,$3) on conflict do nothing', [lc(w.email), pid, f.id]);
    else await pool.query('delete from person_watches where email=$1 and person_id=$2', [lc(w.email), pid]);
    res.json({ ok: true, watching: on });
  }));
}

module.exports = { mount, notifyWatchers, stampReason, agreementOf, pledgeGate, relationPersons };
