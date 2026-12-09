// Per-person invite links: the database side (table family_invites, migration 065). Rules are in invite-rules.js.
// Every function takes the pool (or a client) first. Errors that the user should see are InviteRefuse (status + text).
'use strict';
const R = require('./invite-rules');
const { roleEmails } = require('./role-emails');

class InviteRefuse extends Error {
  constructor(status, msg) { super(msg); this.status = status; this.refuse = true; }
}

// The invite as the guest page shows it: family name and slug (for the join link), label, role, status. No token, no email.
async function inviteInfo(db, token, now = Date.now()) {
  if (!R.tokenOk(token)) return null;
  const { rows } = await db.query(`select i.id, i.label, i.role, i.expires_at, i.max_uses, i.uses, i.revoked_at, f.id as family_id, f.name as family_name, f.han, f.slug
    from family_invites i join families f on f.id = i.family_id where i.token_hash = $1`, [R.hashToken(token)]);
  const r = rows[0];
  if (!r) return null;
  return { family_id: r.family_id, family_name: r.family_name, han: r.han || '', slug: r.slug, label: r.label, role: r.role, status: R.statusOf(r, now) };
}

// A new link for a family. Returns { id, token, row } (the token is shown once, never stored).
async function createInvite(db, fam, { label, role, days, maxUses, actor, now = Date.now() }) {
  const token = R.makeToken();
  const { rows } = await db.query(`insert into family_invites (family_id, label, role, token_hash, created_by, expires_at, max_uses)
    values ($1,$2,$3,$4,$5,$6,$7) returning id, label, role, created_by, created_at, expires_at, max_uses, uses, revoked_at, revoked_by`,
  [fam.id, label, role, R.hashToken(token), String(actor || '').slice(0, 200) || null, R.expiryFrom(days, now), maxUses]);
  return { id: Number(rows[0].id), token, row: rows[0] };
}

// The family's links, newest first, each with its status. Never the token or its hash.
async function listInvites(db, famId, now = Date.now()) {
  const { rows } = await db.query(`select id, label, role, created_by, created_at, expires_at, max_uses, uses, revoked_at, revoked_by
    from family_invites where family_id = $1 order by created_at desc, id desc limit 300`, [famId]);
  return rows.map((r) => ({ ...r, id: Number(r.id), status: R.statusOf(r, now), status_label: R.STATUS_LABEL[R.statusOf(r, now)] }));
}

// Revoke one link of this family. Returns the row's label and role (for the audit line).
async function revokeInvite(db, famId, id, actor) {
  const { rows } = await db.query(`update family_invites set revoked_at = now(), revoked_by = $3
    where id = $1 and family_id = $2 and revoked_at is null returning label, role`, [id, famId, String(actor || '').slice(0, 200) || null]);
  if (!rows[0]) throw new InviteRefuse(404, 'Không tìm thấy liên kết này, hoặc đã thu hồi.');
  return rows[0];
}

async function tx(db, fn) {
  const c = await db.connect();
  try { await c.query('begin'); const out = await fn(c); await c.query('commit'); return out; }
  catch (e) { await c.query('rollback').catch(() => {}); throw e; }
  finally { c.release(); }
}

// Redeem a link for a signed-in Google account. One transaction, the invite row locked, so two people cannot both take
// the last use. Result: { ok, already, family, slug, role, label }.
//  - already an active member: { already: true } and nothing changes (also a second redeem by the same person).
//  - otherwise the membership is created (or a pending / removed row of this email is made active) with the link's role,
//    and uses goes up by one.
async function redeemInvite(db, token, { email, name, now = Date.now(), acc = null }) {
  const e = String(email || '').trim().toLowerCase();
  if (!R.tokenOk(token)) throw new InviteRefuse(404, R.GONE_MSG);
  return tx(db, async (c) => {
    const inv = (await c.query(`select i.*, f.name as family_name, f.slug, f.read_only from family_invites i
      join families f on f.id = i.family_id where i.token_hash = $1 for update of i`, [R.hashToken(token)])).rows[0];
    if (!inv) throw new InviteRefuse(404, R.GONE_MSG);
    const base = { family: inv.family_name, fam: inv.family_id, slug: inv.slug, role: inv.role, label: inv.label };
    // the member row of this session: one of its role emails (role-emails.js); a Customer ID session's unverified address is none
    const emails = acc ? await roleEmails(c, acc) : [e];
    const m = (await c.query("select id, status from members where family_id = $1 and email = any($2) order by (status = 'active') desc, id limit 1",
      [inv.family_id, emails])).rows[0];
    if (m && m.status === 'active') return { ok: true, already: true, ...base };
    if (inv.read_only) throw new InviteRefuse(409, 'Đây là bản sao chỉ đọc. Liên kết mời không dùng được ở đây.');
    if (R.statusOf(inv, now) !== 'active') throw new InviteRefuse(410, R.GONE_MSG);
    if (m) {
      await c.query("update members set status = 'active', role = $2, approved_by = 'Liên kết mời', approved_at = now(), name = coalesce(name, $3) where id = $1",
        [m.id, inv.role, String(name || e).slice(0, 200)]);
    } else {
      // a row of this address that the session does not hold (unverified): not ours to take over
      if ((await c.query('select 1 from members where family_id = $1 and email = $2', [inv.family_id, e])).rowCount) {
        throw new InviteRefuse(409, 'Email này đã có trong dòng họ nhưng chưa được xác minh cho tài khoản này. Hãy nhờ Chủ họ.');
      }
      await c.query(`insert into members (email, name, role, status, approved_by, approved_at, family_id)
        values ($1, $2, $3, 'active', 'Liên kết mời', now(), $4)`, [e, String(name || e).slice(0, 200), inv.role, inv.family_id]);
    }
    await c.query('update family_invites set uses = uses + 1 where id = $1', [inv.id]);
    // TODO(#210): record the consent as via 'invite' in pledge_audit once #210 lands (no pledge_audit table on master yet).
    return { ok: true, already: false, ...base };
  });
}

module.exports = { InviteRefuse, inviteInfo, createInvite, listInvites, revokeInvite, redeemInvite };
