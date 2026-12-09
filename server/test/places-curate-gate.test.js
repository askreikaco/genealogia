// Places curator gate (places-curate-routes.js curator): owner/admin of a family on this instance. The role counts through
// role-emails.js roleEmails, like every other grant: a Customer ID session made beside an owner's email (held unverified by
// its own account) is not a curator; the same session with the address verified by its account is; a Google session is.
// Needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... (skipped otherwise). Invented addresses only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const express = require('express');
const { Pool } = require('pg');
const { mount } = require('../places-curate-routes');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const OWNER = `owner.curate.${TAG}@example.test`;
const FAM = `curate-gate-${TAG}`;
let pool; let srv; let base; let current = null;

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const H = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (e) { if (e instanceof HttpError) return res.status(e.status).json({ error: e.message }); next(e); }
};

async function accountWith(email, type, verified) {
  const { rows: [a] } = await pool.query("insert into accounts (name) values ('Tài khoản thử') returning id");
  await pool.query('insert into identities (account_id, type, value_norm, verified_at, is_primary) values ($1, $2, $3, $4, true)',
    [a.id, type, email, verified ? new Date() : null]);
  return a.id;
}
const sessionOf = (aid, via) => ({ name: 'Thử', email: OWNER, aid, via, exp: Date.now() + 3600e3 });
async function pendingStatus(sess) {
  current = sess;
  const r = await fetch(base + '/api/places/pending');
  return r.status;
}

test.before(async () => {
  if (skip) return;
  pool = new Pool({ connectionString: URL_, max: 2 });
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1, $1, 'Dòng họ thử', '楊', 'private')", [FAM]);
  await pool.query("insert into members (email, name, role, status, family_id) values ($1, 'Chủ', 'owner', 'active', $2)", [OWNER, FAM]);
  const app = express();
  mount(app, { pool, readSession: () => current, who: null, famOf: null, canRead: null, H, HttpError });
  srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(async () => {
  if (skip) return;
  await new Promise((r) => srv.close(r));
  await pool.query('delete from members where family_id = $1', [FAM]);
  await pool.query('delete from families where id = $1', [FAM]);
  await pool.end();
});

test('customer_id session beside an owner email (unverified on its account) is not a curator', { skip }, async () => {
  const aid = await accountWith(OWNER, 'customer_id', false);
  assert.equal(await pendingStatus(sessionOf(aid, 'customer_id')), 403);
});

let verifiedAid = null;
test('customer_id session whose account verified the owner email is a curator', { skip }, async () => {
  verifiedAid = await accountWith(OWNER, 'email', true);
  assert.equal(await pendingStatus(sessionOf(verifiedAid, 'customer_id')), 200);
});

test('google session with the owner email is a curator', { skip }, async () => {
  assert.equal(await pendingStatus(sessionOf(verifiedAid, 'google')), 200);
});
