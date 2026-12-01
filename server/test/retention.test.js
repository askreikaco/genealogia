// Retention sweep (retention.js) on a real DB: dry run deletes nothing; apply deletes only the rows past each window.
// Needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... (skipped otherwise).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
let pool, RET, seed = {};

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { pool: p } = require('../server');
  pool = p;
  RET = require('../retention');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  const { rows: [acc] } = await pool.query("insert into accounts (name) values ('Ret ' || $1) returning id", [TAG]);
  seed.aid = acc.id;
  // one old and one fresh row per table (interval is relative to now())
  const ago = (d) => `now() - interval '${d} days'`;
  seed.login_old = (await pool.query(`insert into login_2fa (id, account_id, expires_at) values ($1, $2, ${ago(3)}) returning id`, ['old-' + TAG, acc.id])).rows[0].id;
  seed.login_new = (await pool.query(`insert into login_2fa (id, account_id, expires_at) values ($1, $2, now() + interval '5 minutes') returning id`, ['new-' + TAG, acc.id])).rows[0].id;
  seed.tok_old = (await pool.query(`insert into account_tokens (hash, account_id, purpose, target, expires_at, used_at) values ($1, $2, 'email_verify', 'x', ${ago(40)}, null) returning hash`, ['old-' + TAG, acc.id])).rows[0].hash;
  seed.tok_used_old = (await pool.query(`insert into account_tokens (hash, account_id, purpose, target, expires_at, used_at) values ($1, $2, 'email_verify', 'x', now() + interval '1 day', ${ago(31)}) returning hash`, ['used-' + TAG, acc.id])).rows[0].hash;
  seed.tok_new = (await pool.query(`insert into account_tokens (hash, account_id, purpose, target, expires_at) values ($1, $2, 'email_verify', 'x', now() + interval '20 minutes') returning hash`, ['new-' + TAG, acc.id])).rows[0].hash;
  seed.sess_old = (await pool.query(`insert into sessions (id, account_id, last_seen_at, revoked_at) values ($1, $2, ${ago(120)}, ${ago(100)}) returning id`, [crypto.randomBytes(16).toString('hex'), acc.id])).rows[0].id;
  seed.sess_new = (await pool.query(`insert into sessions (id, account_id) values ($1, $2) returning id`, [crypto.randomBytes(16).toString('hex'), acc.id])).rows[0].id;
  seed.mail_old = (await pool.query(`insert into mail_log (created_at, kind, to_email, subject, status) values (${ago(200)}, 'test', 'x@example.test', 's', 'sent') returning id`)).rows[0].id;
  seed.mail_new = (await pool.query(`insert into mail_log (kind, to_email, subject, status) values ('test', 'x@example.test', 's', 'sent') returning id`)).rows[0].id;
  seed.ev_old = (await pool.query(`insert into account_events (account_id, kind, at) values ($1, 'signin', ${ago(500)}) returning id`, [acc.id])).rows[0].id;
  seed.ev_keep_pledge = (await pool.query(`insert into account_events (account_id, kind, at) values ($1, 'pledge_agreed', ${ago(500)}) returning id`, [acc.id])).rows[0].id;
  seed.ev_keep_del = (await pool.query(`insert into account_events (account_id, kind, at) values ($1, 'delete_requested', ${ago(500)}) returning id`, [acc.id])).rows[0].id;
  seed.ev_new = (await pool.query(`insert into account_events (account_id, kind) values ($1, 'signin') returning id`, [acc.id])).rows[0].id;
});

test.after(async () => {
  if (skip) return;
  await pool.query('delete from accounts where id = $1', [seed.aid]);
  await pool.query('delete from mail_log where id = any($1)', [[seed.mail_old, seed.mail_new]]);
  await pool?.end().catch(() => {});
});

const present = async (sql, v) => (await pool.query(sql, [v])).rowCount === 1;

test('dry run: counts the rows past each window and deletes nothing', { skip }, async () => {
  const out = await RET.runRetention({ pool, apply: false, log: () => {} });
  assert.equal(out.apply, false);
  for (const t of ['login_2fa', 'account_tokens', 'sessions', 'mail_log', 'account_events']) assert.ok(out.rules[t] >= 1, `${t} counted`);
  assert.ok(await present('select 1 from login_2fa where id = $1', seed.login_old), 'old login still there');
  assert.ok(await present('select 1 from mail_log where id = $1', seed.mail_old), 'old mail still there');
  assert.ok(await present('select 1 from account_events where id = $1', seed.ev_old), 'old event still there');
});

test('apply: deletes only the rows past each window; keeps fresh rows, pledges and delete requests', { skip }, async () => {
  const out = await RET.runRetention({ pool, apply: true, log: () => {} });
  assert.equal(out.apply, true);
  assert.equal(await present('select 1 from login_2fa where id = $1', seed.login_old), false);
  assert.equal(await present('select 1 from login_2fa where id = $1', seed.login_new), true);
  assert.equal(await present('select 1 from account_tokens where hash = $1', seed.tok_old), false);
  assert.equal(await present('select 1 from account_tokens where hash = $1', seed.tok_used_old), false);
  assert.equal(await present('select 1 from account_tokens where hash = $1', seed.tok_new), true);
  assert.equal(await present('select 1 from sessions where id = $1', seed.sess_old), false);
  assert.equal(await present('select 1 from sessions where id = $1', seed.sess_new), true);
  assert.equal(await present('select 1 from mail_log where id = $1', seed.mail_old), false);
  assert.equal(await present('select 1 from mail_log where id = $1', seed.mail_new), true);
  assert.equal(await present('select 1 from account_events where id = $1', seed.ev_old), false);
  assert.equal(await present('select 1 from account_events where id = $1', seed.ev_keep_pledge), true);
  assert.equal(await present('select 1 from account_events where id = $1', seed.ev_keep_del), true);
  assert.equal(await present('select 1 from account_events where id = $1', seed.ev_new), true);
});

test('the default is a dry run: no GP_RETENTION_APPLY means no delete', { skip }, async () => {
  const prev = process.env.GP_RETENTION_APPLY; delete process.env.GP_RETENTION_APPLY;
  try {
    const out = await RET.runRetention({ pool, log: () => {} });
    assert.equal(out.apply, false);
  } finally { if (prev !== undefined) process.env.GP_RETENTION_APPLY = prev; }
});
