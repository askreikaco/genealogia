// Privacy for the signed-in account (privacy plan): its own data export (GET /api/me/data-export) and account deletion
// with a 30-day grace (POST /api/me/delete-request, POST /api/me/delete-cancel). The purge itself is in retention.js.
// Only the account itself reads or changes these. Nothing here carries another person's data, hashes or secrets.
'use strict';
const A = require('./accounts');
const RET = require('./retention');

const EXPORT_PER_HOUR = 3;

function mount(app, d) {
  const { pool, readSessionAll, sameSite, H, HttpError } = d;

  // The signed-in account of this request (cookie accounts only, with an account id and a session id).
  function ctx(req) {
    const s = readSessionAll(req);
    const acc = s && s.accs[s.a];
    if (!acc) throw new HttpError(401, 'Cần đăng nhập.');
    if (acc.k !== 'g') throw new HttpError(403, 'Tài khoản này không có trang tài khoản.');
    if (!A.UUID_RE.test(String(acc.aid || '')) || !A.SID_RE.test(String(acc.sid || ''))) throw new HttpError(401, 'Vui lòng đăng nhập lại.');
    return { aid: acc.aid, sid: acc.sid, at: Number(acc.at) || 0 };
  }
  // Emails that carry roles for this account: verified emails and the Google address (as members.account_id / email).
  async function roleEmails(aid) {
    const { rows } = await pool.query("select value_norm from identities where account_id = $1 and ((type = 'email' and verified_at is not null) or type = 'google')", [aid]);
    return [...new Set(rows.map((r) => r.value_norm))];
  }
  // A session is named by a handle (the same one the Account page shows), never by its id.
  const handleOf = (sid) => A.sha('s:' + sid).slice(0, 20);

  async function exportOf(aid) {
    const { rows: [acct] } = await pool.query('select id, name, created_at, pledged_at, delete_requested_at from accounts where id = $1', [aid]);
    if (!acct) throw new HttpError(404, 'Không tìm thấy tài khoản.');
    const ids = await A.identitiesOf(pool, aid);
    const emails = await roleEmails(aid);
    const { rows: sessions } = await pool.query('select id, label, ip_prefix, created_at, last_seen_at, revoked_at from sessions where account_id = $1 order by created_at', [aid]);
    const { rows: passkeys } = await pool.query('select id, label, created_at, last_used_at from passkeys where account_id = $1 order by created_at', [aid]);
    const { rows: [totp] } = await pool.query('select enabled from totp_factors where account_id = $1', [aid]);
    const { rows: memberships } = await pool.query('select family_id, role, status, created_at as joined from members where account_id = $1 or email = any($2) order by created_at', [aid, emails]);
    const { rows: events } = await pool.query('select kind, detail, ip_prefix, at from account_events where account_id = $1 order by at desc limit 1000', [aid]);
    const { rows: prefs } = await pool.query('select prefs, updated_at, gio_digest from user_prefs where account_id = $1 or email = any($2)', [aid, emails]);
    const { rows: managers } = await pool.query('select family_id, person_id, added_at from person_managers where account_id = $1 or email = any($2) order by added_at', [aid, emails]);
    const { rows: aiConns } = await pool.query('select id, client_name, family_id, created_at, last_used_at, expires_at, revoked_at from ai_tokens where account_key = any($1) or identity->>\'email\' = any($2) order by created_at', [emails.map(RET.accountKeyOf), emails]);
    const { rows: sugg } = await pool.query('select id, status, created_at from suggestions where account_id = $1 or account_email = any($2) order by created_at desc', [aid, emails]);
    return {
      export_version: 1,
      exported_at: new Date().toISOString(),
      account: { id: acct.id, name: acct.name, created_at: acct.created_at, pledged_at: acct.pledged_at, delete_requested_at: acct.delete_requested_at },
      sign_in_methods: ids.map((x) => ({ provider: x.type, value: x.value_norm, verified_at: x.verified_at, is_primary: x.is_primary, added_at: x.created_at, last_used_at: x.last_used_at })),
      sessions: sessions.map((x) => ({ handle: handleOf(x.id), device: x.label, ip_prefix: x.ip_prefix, created_at: x.created_at, last_seen_at: x.last_seen_at, revoked_at: x.revoked_at })),
      passkeys: passkeys.map((x) => ({ id: x.id, name: x.label, created_at: x.created_at, last_used_at: x.last_used_at })),
      two_step_enabled: !!(totp && totp.enabled),
      memberships: memberships.map((x) => ({ family_id: x.family_id, role: x.role, status: x.status, joined: x.joined })),
      account_events: events.map((x) => ({ kind: x.kind, detail: x.detail, ip_prefix: x.ip_prefix, at: x.at })),
      preferences: prefs.map((x) => ({ prefs: x.prefs, updated_at: x.updated_at, gio_digest: x.gio_digest })),
      managed_persons: managers.map((x) => ({ family_id: x.family_id, person_id: x.person_id, role: 'manager', added_at: x.added_at })),
      ai_connections: aiConns.map((x) => ({ id: x.id, client: x.client_name, family_id: x.family_id, created_at: x.created_at, last_used_at: x.last_used_at, expires_at: x.expires_at, revoked_at: x.revoked_at })),
      suggestions: sugg.map((x) => ({ id: x.id, status: x.status, created_at: x.created_at })),
    };
  }

  app.get('/api/me/data-export', H(async (req, res) => {
    const c = ctx(req);
    if (!A.hit(`export:${c.aid}`, EXPORT_PER_HOUR, 3600e3)) throw new HttpError(429, 'Bạn đã xuất dữ liệu nhiều lần trong một giờ. Thử lại sau.');
    const data = await exportOf(c.aid);
    res.set('Cache-Control', 'no-store');
    res.set('Content-Disposition', `attachment; filename="giapha-account-${c.aid}.json"`);
    res.json(data);
  }));

  // Deletion request: refused for a family owner (transfer first, as with leaving a family). Other sessions are signed out.
  app.post('/api/me/delete-request', sameSite, H(async (req, res) => {
    const c = ctx(req);
    if (!A.fresh(c.at)) return res.status(401).json({ error: 'Vui lòng đăng nhập lại để xác nhận đây là bạn.', reauth: true });
    const { rows: [acct] } = await pool.query('select id, name, deleted_at from accounts where id = $1', [c.aid]);
    if (!acct || acct.deleted_at) throw new HttpError(404, 'Không tìm thấy tài khoản.');
    if (!acct.name || String(req.body?.confirm ?? '').trim() !== String(acct.name).trim()) throw new HttpError(400, 'Nhập đúng tên tài khoản để xác nhận.');
    const emails = await roleEmails(c.aid);
    const { rows: owned } = await pool.query(
      "select m.family_id as id, f.name from members m left join families f on f.id = m.family_id where m.status = 'active' and m.role = 'owner' and (m.account_id = $1 or m.email = any($2))",
      [c.aid, emails]);
    if (owned.length) return res.status(409).json({ error: 'owner_must_transfer', families: owned });
    const { rows: [req1] } = await pool.query('update accounts set delete_requested_at = coalesce(delete_requested_at, now()) where id = $1 returning delete_requested_at', [c.aid]);
    const { rows: others } = await pool.query('select id from sessions where account_id = $1 and revoked_at is null and id <> $2', [c.aid, c.sid]);
    await A.revoke(pool, others.map((r) => r.id));
    await A.event(pool, c.aid, 'delete_requested', {}, req);
    const purgeAfter = new Date(new Date(req1.delete_requested_at).getTime() + RET.GRACE_DAYS * 864e5);
    res.json({ ok: true, purge_after: purgeAfter.toISOString() });
  }));

  app.post('/api/me/delete-cancel', sameSite, H(async (req, res) => {
    const c = ctx(req);
    const { rowCount } = await pool.query('update accounts set delete_requested_at = null where id = $1 and delete_requested_at is not null and deleted_at is null', [c.aid]);
    if (rowCount) await A.event(pool, c.aid, 'delete_cancelled', {}, req);
    res.json({ ok: true, cancelled: rowCount > 0 });
  }));
}

module.exports = { mount };
