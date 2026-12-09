// AI connections: the families a signed-in session may connect an AI to (ai-oauth.js connectableFamilies). A Customer ID
// session made beside an owner/admin email holds that address unverified, so the owner's member row must not follow it.
// Needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... (skipped otherwise).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { Pool } = require('pg');
const { connectableFamilies } = require('../ai-oauth');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const OWNER = `owner.${TAG}@example.test`;
const FAM = `ai-roles-${TAG}`;
let pool; let deps;

async function accountWith(email, verified) {
  const { rows: [a] } = await pool.query("insert into accounts (name) values ('Tài khoản thử') returning id");
  await pool.query("insert into identities (account_id, type, value_norm, verified_at, is_primary) values ($1, $2, $3, $4, true)",
    [a.id, verified ? 'email' : 'customer_id', email, verified ? new Date() : null]);
  return a.id;
}
const sessionOf = (aid, via) => ({ name: 'Thử', email: OWNER, aid, via, exp: Date.now() + 3600e3 });

test.before(async () => {
  if (skip) return;
  pool = new Pool({ connectionString: URL_, max: 2 });
  deps = { pool };
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1, $1, 'Dòng họ thử', '楊', 'private')", [FAM]);
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Chủ', 'owner', 'active', $2)", [OWNER, FAM]);
});
test.after(async () => { await pool?.end().catch(() => {}); });

test('customer_id session beside an owner email (unverified) cannot connect the owner family', { skip }, async () => {
  const aid = await accountWith(OWNER, false);
  const fams = await connectableFamilies(deps, sessionOf(aid, 'customer_id'));
  assert.equal(fams.find((f) => f.id === FAM), undefined, 'no owner role through an unverified address');
});

test('customer_id session with the owner email verified by its own account keeps the role', { skip }, async () => {
  const aid = await accountWith(OWNER, true);
  const fams = await connectableFamilies(deps, sessionOf(aid, 'customer_id'));
  assert.equal(fams.find((f) => f.id === FAM)?.role, 'owner');
});

test('google session with the owner email keeps the role', { skip }, async () => {
  const aid = await pool.query("select account_id from identities where value_norm = $1 and verified_at is not null", [OWNER]).then((r) => r.rows[0].account_id);
  const fams = await connectableFamilies(deps, sessionOf(aid, 'google'));
  assert.equal(fams.find((f) => f.id === FAM)?.role, 'owner');
});
