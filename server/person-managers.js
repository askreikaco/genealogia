// Người quản lý hồ sơ (person managers): the accounts that manage one person's profile (person_managers rows). A row
// counts only while it is active: no trial end, or the trial has not ended (a descendant claim's 12-month trial).
// Used by the suggestion path (direct apply, person-scoped review), the elder routes, the living view and claim-routes.
'use strict';
const CR = require('./claim-rules');

const ACTIVE_SQL = '(pm.trial_until is null or pm.trial_until > now())';
const norm = (e) => CR.norm(e);

// The person ids this account manages in one family (active rows only).
async function managedIds(pool, famId, email) {
  if (!email) return new Set();
  const { rows } = await pool.query(`select pm.person_id from person_managers pm where pm.family_id = $1 and pm.email = $2 and ${ACTIVE_SQL}`, [famId, norm(email)]);
  return new Set(rows.map((r) => r.person_id));
}
async function isManager(pool, famId, personId, email) {
  if (!email || !personId) return false;
  const { rowCount } = await pool.query(`select 1 from person_managers pm where pm.family_id = $1 and pm.person_id = $2 and pm.email = $3 and ${ACTIVE_SQL}`,
    [famId, personId, norm(email)]);
  return rowCount > 0;
}
// The active managers of one person: [{ email, name, role }] (name and role from an active membership of the family).
async function activeOf(pool, famId, personId) {
  const { rows } = await pool.query(`select pm.email, m.name, m.role from person_managers pm
      left join members m on m.family_id = pm.family_id and m.email = pm.email and m.status = 'active'
    where pm.family_id = $1 and pm.person_id = $2 and ${ACTIVE_SQL} order by pm.email`, [famId, personId]);
  return rows.map((r) => ({ email: r.email, name: r.name || '', role: r.role || null }));
}

module.exports = { managedIds, isManager, activeOf, ACTIVE_SQL };
