// Integration tests for the book extras on the routes: the tree QR (SVG; a private tree is 403 for a guest), the
// privacy landing's gate (name and visibility only), the book config PATCH (a member is refused), and the contact opt-in.
// Needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... (skipped otherwise). Same harness as book-api.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const PRIV = 'test-bkx-' + TAG;
const PUB = 'test-bkxpub-' + TAG;
const MEMBER = `member.bkx.${TAG}@example.test`;
let base; let pool; let close; let cookie = '';
const created = { persons: [], families: [PRIV, PUB], members: [MEMBER] };

async function call(p, opts = {}) {
  const r = await fetch(base + p, { ...opts, headers: { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) } });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility) values ($1, $1, 'Họ Lê', 'private')", [PRIV]);
  await pool.query("insert into families (id, slug, name, visibility) values ($1, $1, 'Dòng họ mở thử', 'public')", [PUB]);
  await pool.query("insert into members (family_id, email, name, role, status) values ($1, $2, 'Thành Viên Thử', 'member', 'active')", [PRIV, MEMBER]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  const s = await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: MEMBER, name: 'Thành Viên Thử' }) });
  cookie = (s.headers.get('set-cookie') || '').split(';')[0];
});

test.after(async () => {
  if (skip) return;
  await pool.query('delete from members where email = $1', [MEMBER]);
  await pool.query('delete from families where id = any($1)', [created.families]);
  await close(); await pool.end();
});

test('the QR of a public tree is an SVG for anyone', { skip }, async () => {
  const saved = cookie; cookie = '';
  const r = await call(`/api/families/${PUB}/qr.svg`);
  cookie = saved;
  assert.strictEqual(r.status, 200);
  assert.match(r.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(r.text, /^<svg/);
});

test('the QR of a private tree is 403 for a guest, and an SVG for a member', { skip }, async () => {
  const saved = cookie; cookie = '';
  const guest = await call(`/api/families/${PRIV}/qr.svg`);
  cookie = saved;
  assert.strictEqual(guest.status, 403);
  const member = await call(`/api/families/${PRIV}/qr.svg`);
  assert.strictEqual(member.status, 200);
  assert.match(member.text, /^<svg/);
});

test('the privacy landing gate of a private tree returns the name and visibility only, to a guest', { skip }, async () => {
  const saved = cookie; cookie = '';
  const r = await call(`/api/families/${PRIV}/gate`);
  cookie = saved;
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(Object.keys(r.json).sort(), ['join', 'name', 'private', 'slug']);
  assert.strictEqual(r.json.private, true);
});

test('a member cannot change the book config (editor or above only)', { skip }, async () => {
  const r = await call(`/api/families/${PRIV}/book-config`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Mới' }) });
  assert.strictEqual(r.status, 403);
});

test('the contact opt-in: default off for a member, and a member can switch it on for this family', { skip }, async () => {
  const off = await call(`/api/families/${PRIV}/book-contact`);
  assert.strictEqual(off.status, 200);
  assert.strictEqual(off.json.show, false);
  const on = await call(`/api/families/${PRIV}/book-contact`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ show: true }) });
  assert.strictEqual(on.status, 200);
  const again = await call(`/api/families/${PRIV}/book-contact`);
  assert.strictEqual(again.json.show, true);
});

test('a guest cannot set the contact opt-in', { skip }, async () => {
  const saved = cookie; cookie = '';
  const r = await call(`/api/families/${PRIV}/book-contact`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ show: true }) });
  cookie = saved;
  assert.ok(r.status === 401 || r.status === 403, 'refused for a guest: ' + r.status);
});
