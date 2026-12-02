// Family setting show_children_in_law (display only: each child's spouse is listed under Con on a person's Quan hệ list).
// The DB part needs GP_TEST_DATABASE_URL (a scratch DB; the test creates and drops its own): the default is on for a family
// that never set it; PATCH by the owner stores a boolean and writes one family_history row (field show_children_in_law);
// a non-boolean is 400; a member is 403; the value comes back on GET /api/families/:ref (the /v1 read reads the same row);
// PATCH /v1/families/:ref/children-in-law (the v1 write) takes only this field, with the same auth and history row.
'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skipDb = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run the DB part';

test('DB: show_children_in_law defaults to true; PATCH stores a boolean and writes the family history; member 403', { skip: skipDb }, async (t) => {
  const { Pool } = require('pg');
  const TAG = crypto.randomBytes(3).toString('hex');
  const dbName = `giapha_cil_${TAG}`;
  const u = new URL(URL_); const admin = new Pool({ connectionString: URL_, max: 1 });
  await admin.query(`create database "${dbName}"`);
  u.pathname = '/' + dbName; process.env.DATABASE_URL = u.href; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool } = require('../../server');
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const OWNER = `owner.cil.${TAG}@example.test`; const MEM = `mem.cil.${TAG}@example.test`;
  const F = `cil-${TAG}`;
  try {
    await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Họ CIL','public')", [F]);
    await pool.query("insert into members (email, name, role, status, family_id) values ($1,'owner','owner','active',$2), ($3,'mem','member','active',$2)", [OWNER, F, MEM]);
    const call = async (method, p, body, cookie) => {
      const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
      return { status: r.status, json };
    };
    const session = async (email) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email }) })).headers.get('set-cookie').split(';')[0];
    const cOwner = await session(OWNER); const cMem = await session(MEM);

    await t.test('the default is on (a family that never set it)', async () => {
      const g = await call('GET', `/api/families/${F}`);
      assert.equal(g.status, 200);
      assert.equal(g.json.show_children_in_law, true);
    });

    await t.test('a non-boolean is refused with 400 and nothing is written', async () => {
      const r = await call('PATCH', `/api/families/${F}`, { show_children_in_law: 'no' }, cOwner);
      assert.equal(r.status, 400);
      assert.equal((await pool.query('select show_children_in_law from families where id=$1', [F])).rows[0].show_children_in_law, true);
    });

    await t.test('a member cannot change it (403)', async () => {
      assert.equal((await call('PATCH', `/api/families/${F}`, { show_children_in_law: false }, cMem)).status, 403);
    });

    await t.test('the owner turns it off: stored, returned, and one history row', async () => {
      const r = await call('PATCH', `/api/families/${F}`, { show_children_in_law: false }, cOwner);
      assert.equal(r.status, 200);
      assert.equal(r.json.family.show_children_in_law, false);
      const h = await pool.query("select old_value, new_value, by_user from family_history where family_id=$1 and field='show_children_in_law'", [F]);
      assert.equal(h.rows.length, 1);
      assert.equal(h.rows[0].old_value, 'true'); assert.equal(h.rows[0].new_value, 'false'); assert.equal(h.rows[0].by_user, OWNER);
    });

    await t.test('the same value again is not a change: no second history row', async () => {
      assert.equal((await call('PATCH', `/api/families/${F}`, { show_children_in_law: false }, cOwner)).status, 200);
      assert.equal((await pool.query("select 1 from family_history where family_id=$1 and field='show_children_in_law'", [F])).rowCount, 1);
    });

    await t.test('/v1 PATCH: the owner sets it (200, one history row); the body takes only this field', async () => {
      const r = await call('PATCH', `/v1/families/${F}/children-in-law`, { show_children_in_law: true, name: 'Đổi tên' }, cOwner);
      assert.equal(r.status, 200);
      assert.equal(r.json.family.show_children_in_law, true);
      const n = await pool.query("select name from families where id=$1", [F]);
      assert.equal(n.rows[0].name, 'Họ CIL', 'other fields in the body are ignored');
      const h = await pool.query("select old_value, new_value from family_history where family_id=$1 and field='show_children_in_law' order by id", [F]);
      assert.equal(h.rows.length, 2);
      assert.equal(h.rows[1].old_value, 'false'); assert.equal(h.rows[1].new_value, 'true');
    });

    await t.test('/v1 PATCH: a non-boolean is 400; a member is 403; no sign-in is 401', async () => {
      assert.equal((await call('PATCH', `/v1/families/${F}/children-in-law`, { show_children_in_law: 'yes' }, cOwner)).status, 400);
      assert.equal((await call('PATCH', `/v1/families/${F}/children-in-law`, { show_children_in_law: false }, cMem)).status, 403);
      assert.equal((await call('PATCH', `/v1/families/${F}/children-in-law`, { show_children_in_law: false })).status, 401);
      assert.equal((await pool.query('select show_children_in_law from families where id=$1', [F])).rows[0].show_children_in_law, true, 'refused writes change nothing');
    });
  } finally {
    srv.close();
    await pool.end().catch(() => {});
    await admin.query(`drop database if exists "${dbName}" with (force)`).catch(() => {});
    await admin.end().catch(() => {});
  }
});
