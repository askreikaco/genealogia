// Retention sweep (privacy plan). Deletes only the rows of the sign-in tables past their window and purges accounts whose
// deletion was requested GRACE_DAYS ago (privacy-routes.js). Never touches persons, families, history or trash.
// Dry run unless apply (server.js passes GP_RETENTION_APPLY === '1'): then it only logs counts.
'use strict';
const crypto = require('crypto');

const GRACE_DAYS = 30; // account deletion: days between the request and the purge
const ANON_NAME = 'Thành viên đã xóa'; // what history and attribution show after a purge

// Each rule: a table, the windows (SQL over its real time columns, see migrations 010, 025, 033) and the count it deletes.
const RULES = [
  { table: 'login_2fa', where: "expires_at < now() - interval '1 day'" },
  { table: 'account_tokens', where: "expires_at < now() - interval '30 days' or used_at < now() - interval '30 days'" },
  // sessions have no expiry column: a session revoked, or not seen, for 90 days is gone
  { table: 'sessions', where: "revoked_at < now() - interval '90 days' or last_seen_at < now() - interval '90 days'" },
  { table: 'mail_log', where: "created_at < now() - interval '180 days'" },
  { table: 'account_events', where: "at < now() - interval '400 days' and kind not in ('delete_requested', 'purged') and kind not like 'pledge%'" },
];

// Account key of a signed-in Google address (server.js acctKey).
const accountKeyOf = (email) => 'g-' + crypto.createHash('sha256').update(String(email)).digest('hex').slice(0, 24);

// The account's own rows go; the account row stays (anonymised) so contributions still show who made them.
async function purgeOne(client, accountId) {
  const { rows: mails } = await client.query("select value_norm from identities where account_id = $1 and type in ('email', 'google')", [accountId]);
  const emails = mails.map((r) => r.value_norm);
  await client.query('delete from identities where account_id = $1', [accountId]);
  await client.query('delete from sessions where account_id = $1', [accountId]);
  await client.query('delete from passkeys where account_id = $1', [accountId]);
  await client.query('delete from totp_factors where account_id = $1', [accountId]);
  await client.query('delete from recovery_codes where account_id = $1', [accountId]);
  await client.query('delete from login_2fa where account_id = $1', [accountId]);
  await client.query('delete from account_tokens where account_id = $1', [accountId]);
  // the account's rows that name it by email or account key (server.js acctKey: 'g-' + sha256(email)[0..24])
  const keys = emails.map(accountKeyOf);
  await client.query('delete from user_prefs where account_id = $1 or email = any($2)', [accountId, emails]);
  await client.query('delete from person_managers where account_id = $1 or email = any($2)', [accountId, emails]);
  // connections to AI tools: revoked, then removed (their preview batches go with them; requests keep a null token)
  await client.query('update ai_tokens set revoked_at = now() where revoked_at is null and (account_key = any($1) or identity->>\'email\' = any($2))', [keys, emails]);
  await client.query('delete from ai_tokens where account_key = any($1) or identity->>\'email\' = any($2)', [keys, emails]);
  // suggestions stay (the family's history); only the link to this address goes
  await client.query('update suggestions set account_email = null where account_email = any($1)', [emails]);
  await client.query("update members set status = 'removed' where (account_id = $1 or email = any($2)) and status <> 'removed'", [accountId, emails]);
  await client.query('update accounts set name = $2, deleted_at = now() where id = $1', [accountId, ANON_NAME]);
  await client.query("insert into account_events (account_id, kind, detail) values ($1, 'purged', '{}')", [accountId]);
}

// Accounts whose deletion was requested more than GRACE_DAYS ago. Dry run: the count only.
async function purgeDue(pool, apply) {
  const due = `delete_requested_at < now() - interval '${GRACE_DAYS} days' and deleted_at is null`;
  if (!apply) return (await pool.query(`select count(*)::int n from accounts where ${due}`)).rows[0].n;
  const client = await pool.connect();
  let n = 0;
  try {
    const { rows } = await client.query(`select id from accounts where ${due}`);
    for (const { id } of rows) {
      await client.query('begin');
      try {
        const { rows: [still] } = await client.query(`select id from accounts where id = $1 and ${due} for update`, [id]);
        if (still) { await purgeOne(client, id); n++; }
        await client.query('commit');
      } catch (e) { await client.query('rollback').catch(() => {}); console.error('purge failed:', e.message); }
    }
  } finally { client.release(); }
  return n;
}

// Returns { apply, rules: { table: count }, purged }. Counts are of rows deleted (apply) or that would be (dry run).
async function runRetention({ pool, apply = process.env.GP_RETENTION_APPLY === '1', log = console.log } = {}) {
  if (!pool) throw new Error('runRetention needs the pool');
  const out = { apply, rules: {}, purged: 0 };
  for (const r of RULES) {
    if (apply) out.rules[r.table] = (await pool.query(`delete from ${r.table} where ${r.where}`)).rowCount;
    else out.rules[r.table] = (await pool.query(`select count(*)::int n from ${r.table} where ${r.where}`)).rows[0].n;
  }
  out.purged = await purgeDue(pool, apply);
  log(`retention${apply ? '' : ' (dry run, GP_RETENTION_APPLY not set)'}: ${Object.entries(out.rules).map(([t, n]) => `${t} ${n}`).join(', ')}, accounts ${out.purged} ${apply ? 'purged' : 'would be purged'}`);
  return out;
}

module.exports = { runRetention, purgeDue, accountKeyOf, GRACE_DAYS, RULES, ANON_NAME };
