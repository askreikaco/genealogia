// Emails whose member rows count for a signed-in session. One rule for every server path (server.js whoFor, rolesByFamily;
// ai-oauth.js connectableFamilies). Session shape: readSession's { email, aid, via }.
'use strict';
const ACC = require('./accounts');

// A Customer ID session counts its sign-in email only when this account holds that address verified itself (the REIKA
// account made beside an owner/admin email holds it unverified, so the owner's member rows do not follow it).
// Other sessions: the session email plus the account's verified emails.
async function roleEmails(db, acc) {
  if (!acc.aid) return [acc.email];
  const own = await ACC.emailsOf(db, acc.aid);
  if (acc.via !== 'customer_id') return [...new Set([acc.email, ...own])];
  const { rows } = await db.query("select 1 from identities where account_id = $1 and value_norm = $2 and verified_at is not null and type <> 'customer_id' limit 1", [acc.aid, acc.email]);
  return [...new Set([...(rows.length ? [acc.email] : []), ...own])];
}
module.exports = { roleEmails };
