// Family custom URL and permanent link. The rules always run: the form of a custom URL (length, characters, reserved names,
// uid-like names), the copy (đường dẫn, never địa chỉ), the short uid, and the change allowance (2 counted changes, 30 days
// apart, the first 7 days free). The DB part needs GP_TEST_DATABASE_URL (a scratch DB; the test creates and drops its own):
// resolve by uuid, short uid and an old custom URL; old URLs redirect forever and are never released to another family;
// the 3rd change and a change within 30 days get 409 with the Vietnamese message; the retyped name is required (400);
// a member gets 403; the audit rows; the free window does not count.
'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skipDb = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run the DB part';
const webMod = (name) => import(pathToFileURL(path.join(__dirname, '..', '..', 'web', 'js', name)).href);
const DAY = 86400000;

test('form: 3 to 40 characters, a-z 0-9 and dashes, lower case only', async () => {
  const SL = await webMod('slug-core.js');
  assert.equal(SL.checkSlugForm('ab').ok, false);
  assert.equal(SL.checkSlugForm('abc').ok, true);
  assert.equal(SL.checkSlugForm('a'.repeat(40)).ok, true);
  assert.equal(SL.checkSlugForm('a'.repeat(41)).ok, false);
  for (const bad of ['Duong', 'ho duong', 'ho_duong', 'ho.duong', 'họ-dương', 'a/b', '']) assert.equal(SL.checkSlugForm(bad).ok, false, bad);
  assert.equal(SL.checkSlugForm('ho-duong-phu-my').ok, true);
});

test('form: reserved names and uid-like names are refused, with the Vietnamese message', async () => {
  const SL = await webMod('slug-core.js');
  const V = await webMod('slug-vi.js');
  assert.match(SL.checkSlugForm('t').error, /ít nhất 3/, 'one letter is too short before it is checked as a name');
  for (const r of ['tat-ca', 'api', 'admin', 'help', 'www', 'lap-gia-pha', 'tai-khoan']) {
    const x = SL.checkSlugForm(r);
    assert.equal(x.ok, false, r);
    assert.equal(x.error, V.SLUG_COPY.errReserved);
  }
  assert.equal(SL.checkSlugForm('0123abcd1234').ok, false, 'a short uid');
  assert.equal(SL.checkSlugForm('0123abcd-1234-4321-8888-aabbccddeeff').ok, false, 'a full uid');
});

test('the copy: every user-facing message says đường dẫn, never địa chỉ', async () => {
  const V = await webMod('slug-vi.js');
  const texts = Object.values(V.SLUG_COPY).map((v) => (typeof v === 'function' ? v(3, 'x') : v));
  for (const t of texts) assert.equal(/địa chỉ/i.test(t), false, t);
  assert.equal(V.SLUG_COPY.label, 'Đường dẫn tùy chỉnh');
  assert.equal(V.SLUG_COPY.permanentSub, 'Không bao giờ đổi — dùng để in, mã QR');
  assert.equal(V.SLUG_COPY.errLimit, 'Đã đổi đường dẫn 2 lần — không đổi thêm được.');
  assert.equal(V.SLUG_COPY.errCooldown('05/01/2027'), 'Đổi lần tiếp theo sau 05/01/2027.');
});

test('short uid: the first 12 hex characters without dashes', async () => {
  const SL = await webMod('slug-core.js');
  assert.equal(SL.shortUid('0123abcd-1234-4321-8888-aabbccddeeff'), '0123abcd1234');
  assert.equal(SL.shortUid(''), '');
});

test('allowance: the first 7 days are free; then 2 counted changes, 30 days apart', async () => {
  const SL = await webMod('slug-core.js');
  const now = Date.parse('2027-03-01T00:00:00Z');
  const created = now - 30 * DAY;
  assert.deepEqual(SL.slugAllowance({ createdAt: now - 3 * DAY, changes: [], now }), { free: true, left: 2, nextAt: null, blocked: null });
  assert.equal(SL.slugAllowance({ createdAt: created, changes: [], now }).left, 2);
  const recent = { at: now - 10 * DAY };
  const wait = SL.slugAllowance({ createdAt: created, changes: [recent], now });
  assert.equal(wait.left, 1);
  assert.equal(wait.blocked, 'Đổi lần tiếp theo sau ' + SL.fmtVnDay(now - 10 * DAY + 30 * DAY) + '.');
  const ok = SL.slugAllowance({ createdAt: created, changes: [{ at: now - 40 * DAY }], now });
  assert.equal(ok.blocked, null);
  const done = SL.slugAllowance({ createdAt: created, changes: [{ at: now - 80 * DAY }, { at: now - 40 * DAY }], now });
  assert.equal(done.left, 0);
  assert.equal(done.blocked, 'Đã đổi đường dẫn 2 lần — không đổi thêm được.');
});

// ---- DB part: the server in this process on a scratch DB.
test('DB: old custom URLs redirect forever and are never released; the limit and the wait; the retype; the audit', { skip: skipDb }, async (t) => {
  const { Pool } = require('pg');
  const TAG = crypto.randomBytes(3).toString('hex');
  const dbName = `giapha_slug_${TAG}`;
  const u = new URL(URL_); const admin = new Pool({ connectionString: URL_, max: 1 });
  await admin.query(`create database "${dbName}"`);
  u.pathname = '/' + dbName; process.env.DATABASE_URL = u.href; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool } = require('../../server');
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const OWNER = `owner.${TAG}@example.test`; const MEM = `mem.${TAG}@example.test`;
  const A = `slug-a-${TAG}`; const B = `slug-b-${TAG}`; const C = `slug-c-${TAG}`;
  const START = `start-a-${TAG}`; const N1 = `moi-1-${TAG}`; const N2 = `moi-2-${TAG}`; const N3 = `moi-3-${TAG}`;
  try {
    // A is 30 days old, so its changes count. B is a plain family. C is new, so its changes are free.
    await pool.query("insert into families (id, slug, name, visibility, created_at) values ($1,$2,'Họ Thử','public', now() - interval '30 days')", [A, START]);
    await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Họ Thử hai','public')", [B]);
    await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Họ mới','public')", [C]);
    await pool.query("insert into members (email, name, role, status, family_id) values ($1,'owner','owner','active',$3), ($2,'mem','member','active',$3)", [OWNER, MEM, A]);
    await pool.query("insert into members (email, name, role, status, family_id) values ($1,'owner','owner','active',$2)", [OWNER, C]);
    await pool.query("insert into members (email, name, role, status, family_id) values ($1,'owner','owner','active',$2)", [OWNER, B]);
    const uid = String((await pool.query('select uid from families where id=$1', [A])).rows[0].uid);
    const short = uid.replace(/-/g, '').slice(0, 12);
    const call = async (method, p, body, cookie) => {
      const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
      return { status: r.status, json };
    };
    const session = async (email) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email }) })).headers.get('set-cookie').split(';')[0];
    const cOwner = await session(OWNER); const cMem = await session(MEM);
    const patch = (cookie, id, body) => call('PATCH', `/api/families/${id}`, body, cookie);
    const change = (id, slug) => patch(cOwner, id, { slug, slug_confirm: slug });

    await t.test('resolve by the uuid, the short uid and the id', async () => {
      assert.equal((await call('GET', `/api/families/${uid}`)).json.id, A);
      const s = await call('GET', `/api/families/${short}`);
      assert.equal(s.status, 200);
      assert.equal(s.json.id, A);
      assert.equal(s.json.short_uid, short);
    });

    await t.test('a member cannot change the custom URL (403)', async () => {
      assert.equal((await patch(cMem, A, { slug: N1, slug_confirm: N1 })).status, 403);
    });

    await t.test('refusals are 400: reserved, too short, taken, uid-like, and no retype', async () => {
      assert.match((await patch(cOwner, A, { slug: 'admin', slug_confirm: 'admin' })).json.error, /dành cho một mục/);
      assert.match((await patch(cOwner, A, { slug: 'ab', slug_confirm: 'ab' })).json.error, /ít nhất 3/);
      assert.match((await patch(cOwner, A, { slug: B, slug_confirm: B })).json.error, /đã có dòng họ khác/);
      assert.match((await patch(cOwner, A, { slug: uid, slug_confirm: uid })).json.error, /giống mã cố định/);
      const noRetype = await patch(cOwner, A, { slug: N1 });
      assert.equal(noRetype.status, 400); assert.match(noRetype.json.error, /Gõ lại/);
    });

    await t.test('the first change works; a second one within 30 days is 409 with the date', async () => {
      const r = await change(A, N1);
      assert.equal(r.status, 200);
      assert.equal(r.json.family.slug, N1);
      const again = await change(A, N2);
      assert.equal(again.status, 409);
      assert.match(again.json.error, /^Đổi lần tiếp theo sau \d{2}\/\d{2}\/\d{4}\.$/);
    });

    await t.test('after 30 days the second change works; a third is 409 (limit)', async () => {
      await pool.query("update family_history set at = now() - interval '31 days' where family_id=$1 and field='slug'", [A]);
      assert.equal((await change(A, N2)).status, 200);
      const third = await change(A, N3);
      assert.equal(third.status, 409);
      assert.equal(third.json.error, 'Đã đổi đường dẫn 2 lần — không đổi thêm được.');
    });

    await t.test('old custom URLs redirect forever (START, N1 and N2 all open the family, answering N2)', async () => {
      for (const old of [START, N1]) {
        const r = await call('GET', `/api/families/${old}`);
        assert.equal(r.status, 200, old);
        assert.equal(r.json.id, A);
        assert.equal(r.json.slug, N2, 'the answer names the current custom URL');
      }
    });

    await t.test('no other family can take any old custom URL, ever', async () => {
      for (const old of [START, N1]) assert.equal((await patch(cOwner, B, { slug: old, slug_confirm: old })).status, 400, old);
    });

    await t.test('the audit rows: counted changes are "slug"', async () => {
      const rows = (await pool.query("select old_value, new_value, by_user from family_history where family_id=$1 and field='slug' order by at", [A])).rows;
      assert.equal(rows.length, 2);
      assert.equal(rows[0].old_value, START); assert.equal(rows[0].new_value, N1); assert.equal(rows[0].by_user, OWNER);
    });

    await t.test('the slug-check endpoint: owner only; the allowance is sent; a taken name says so', async () => {
      assert.equal((await call('GET', `/api/families/${A}/slug-check?slug=${N3}`, undefined, cMem)).status, 403);
      const j = (await call('GET', `/api/families/${A}/slug-check?slug=${N3}`, undefined, cOwner)).json;
      assert.equal(j.ok, true, 'a free name is free; the limit is shown beside it');
      assert.equal(j.allowance.left, 0);
      assert.match(j.allowance.blocked, /2 lần/);
      assert.equal((await call('GET', `/api/families/${A}/slug-check?slug=${B}`, undefined, cOwner)).json.ok, false);
    });

    await t.test('changes in the first 7 days are free: they do not count and do not wait', async () => {
      assert.equal((await patch(cOwner, C, { slug: `${C}-x`, slug_confirm: `${C}-x` })).status, 200);
      assert.equal((await patch(cOwner, C, { slug: `${C}-y`, slug_confirm: `${C}-y` })).status, 200);
      assert.equal((await patch(cOwner, C, { slug: `${C}-z`, slug_confirm: `${C}-z` })).status, 200);
      assert.equal((await pool.query("select 1 from family_history where family_id=$1 and field='slug'", [C])).rowCount, 0);
      assert.equal((await pool.query("select count(*)::int n from family_history where family_id=$1 and field='slug_free'", [C])).rows[0].n, 3);
      assert.equal((await call('GET', `/api/families/${C}-x`)).json.id, C, 'the free old names still redirect');
    });

    // The teardown drops the database WITH (FORCE) while the pool's last connections are still closing: Postgres ends them
    // and the pool sees an error on an idle client. Made certain here: an idle connection is ended by the admin.
    await t.test('a connection Postgres ends while it is idle does not stop the server; the next request is answered', async () => {
      const { pid } = (await pool.query('select pg_backend_pid() as pid')).rows[0]; // that client is idle in the pool now
      const removed = new Promise((r) => pool.once('remove', r)); // no 'error' listener here: the server's own must take it
      await admin.query('select pg_terminate_backend($1)', [pid]);
      await removed;
      assert.equal((await call('GET', `/api/families/${A}`)).status, 200);
    });
  } finally {
    srv.close();
    await pool.end();
    await admin.query(`drop database if exists "${dbName}" with (force)`);
    await admin.end();
  }
});
