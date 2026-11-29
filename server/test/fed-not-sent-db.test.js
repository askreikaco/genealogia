// Federation F1c (polish) on a SCRATCH database (GP_TEST_DATABASE_URL, skipped without it): the items a copy cannot send to its
// home (a source, a relation, a photo, a person delete) are recorded once as fed_outbox rows with status 'not_sent' and the
// reason, never queued for a send (migration 058 widens the status check).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `nsd-${TAG}`;
let pool;

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { pool: p } = require('../server'); pool = p;
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1,$1,'Họ không gửi','','public')", [FAM]);
});
test.after(async () => { if (skip) return; if (pool) await pool.end(); });

test('not sent: each item is recorded once with its reason; nothing is queued for the home', { skip }, async () => {
  const FG = require('../fed-grace');
  const row = { home_url: 'https://home.test' };
  const fam = { id: FAM };
  const items = [{ kind: 'source', ref: 'S1', summary: 'Nguồn A' }, { kind: 'relation', ref: '7', summary: 'Quan hệ: Cha con' }];
  assert.equal((await FG.recordNotSent(pool, row, fam, items)).length, 2, 'two new rows');
  assert.equal((await FG.recordNotSent(pool, row, fam, items)).length, 0, 'a second run records nothing new');
  const rows = (await pool.query('select status, kind, result_note from fed_outbox where family_id = $1 order by id', [FAM])).rows;
  assert.deepEqual(rows.map((r) => r.status), ['not_sent', 'not_sent']);
  assert.equal(rows[1].result_note, FG.NOT_SENT.relation);
  assert.equal((await pool.query("select count(*)::int n from fed_outbox where family_id = $1 and status = 'queued'", [FAM])).rows[0].n, 0);
});
