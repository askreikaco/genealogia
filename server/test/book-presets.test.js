// Tùy chỉnh sách on the server: the precedence of the config (registry < family default < the viewer's preset), the guest
// preset on ?pc=, the preset PUT (signed-in only, the same schema and 32 KB cap), the family default (editor or above only),
// the check endpoint used by import (round trip, unknown keys and ids kept, newer version best-effort with a warning).
// The unit part runs everywhere; the route part needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... (skipped otherwise).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const BX = require('../book-extras');

const ids = ['cover', 'lead', 'toc', 'chart', 'verify', 'refs'];

test('precedence: the viewer preset wins per key, the family default fills the rest, options merge per section', () => {
  const fam = { title: 'Họ A', qr: false, sections: { chart: { on: false }, refs: { order: 50, on: true } }, filters: { gen: 2 } };
  const user = { title: 'Họ B', sections: { chart: { on: true }, verify: { on: false } }, filters: { status: 'dead' } };
  const eff = BX.effectiveConfig(fam, user);
  assert.strictEqual(eff.title, 'Họ B', 'the preset title wins');
  assert.strictEqual(eff.qr, false, 'the family default fills a key the preset does not set');
  assert.deepStrictEqual(eff.sections.chart, { on: true }, 'the preset section wins');
  assert.deepStrictEqual(eff.sections.refs, { order: 50, on: true }, 'the family default section stays');
  assert.deepStrictEqual(eff.filters, { gen: 2, status: 'dead' }, 'filters merge per key');
  assert.deepStrictEqual(BX.effectiveConfig(fam, null).sections.chart, { on: false }, 'no preset: the family default');
});

test('a guest preset on ?pc= is decoded and validated; garbage or a wrong type gives none', () => {
  const cfg = { schema: 'giapha.book-config', version: 1, sections: { toc: { on: false } }, title: 'Thử' };
  const pc = Buffer.from(JSON.stringify(cfg), 'utf8').toString('base64url');
  assert.deepStrictEqual(BX.presetFromParam(pc, ids, {}).sections, { toc: { on: false } });
  assert.strictEqual(BX.presetFromParam('%%%', ids, {}), null);
  const bad = Buffer.from(JSON.stringify({ sections: { toc: { on: 'yes' } } }), 'utf8').toString('base64url');
  assert.strictEqual(BX.presetFromParam(bad, ids, {}), null);
  assert.strictEqual(BX.presetFromParam('a'.repeat(BX.PC_MAX + 1), ids, {}), null, 'too long: none');
});

test('import check: an unknown section id and an unknown key survive; a newer version is read best-effort with a warning', () => {
  const r = BX.parseBookConfig({ schema: 'giapha.book-config', version: 1, sections: { 'mo-moi': { on: true } }, extra: { a: 1 } }, ids, {});
  assert.deepStrictEqual(r.value.sections, { 'mo-moi': { on: true } });
  assert.deepStrictEqual(r.value.extra, { a: 1 });
  assert.ok(r.warnings.some((w) => w.startsWith('unknown_sections:')));
  const newer = BX.parseBookConfig({ schema: 'giapha.book-config', version: 9, title: 'Mới', sections: { toc: { on: false } }, neu: 1 }, ids, {});
  assert.ok(!newer.error, 'not rejected');
  assert.ok(newer.warnings.includes('newer_version'));
  assert.strictEqual(newer.value.title, 'Mới');
  assert.strictEqual(newer.value.neu, 1, 'unknown keys kept');
  const wrong = BX.parseBookConfig({ sections: { toc: { on: 'có' } } }, ids, {});
  assert.ok(wrong.error, 'a wrong type on a known field is refused');
  assert.ok(BX.parseBookConfig({ schema: 'giapha.khac' }, ids, {}).error, 'another file kind is refused');
  assert.ok(BX.parseBookConfig({ title: 'x'.repeat(40000) }, ids, {}).error, '32 KB cap');
});

// ---- routes (scratch DB) ----
const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = 'test-bkp-' + TAG;
const MEMBER = `member.bkp.${TAG}@example.test`;
const EDITOR = `editor.bkp.${TAG}@example.test`;
let base; let pool; let close; let cookie = ''; let cookieMember = ''; let cookieEditor = '';

async function call(p, opts = {}, c = cookie) {
  const r = await fetch(base + p, { ...opts, headers: { ...(opts.headers || {}), ...(c ? { cookie: c } : {}) } });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
const J = (body, method = 'PUT') => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility) values ($1, $1, 'Họ Preset', 'public')", [FAM]);
  await pool.query("insert into members (family_id, email, name, role, status) values ($1, $2, 'Thành Viên', 'member', 'active'), ($1, $3, 'Biên Tập', 'editor', 'active')", [FAM, MEMBER, EDITOR]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  const sess = async (email, name) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name }) })).headers.get('set-cookie')?.split(';')[0] || '';
  cookieMember = await sess(MEMBER, 'Thành Viên');
  cookieEditor = await sess(EDITOR, 'Biên Tập');
  cookie = cookieMember;
});

test.after(async () => {
  if (skip) return;
  await pool.query('delete from book_presets where family_id = $1', [FAM]);
  await pool.query('delete from members where family_id = $1', [FAM]);
  await pool.query('delete from families where id = $1', [FAM]);
  await close(); await pool.end();
});

test('a guest cannot save a preset on the server (the device keeps it)', { skip }, async () => {
  const r = await call(`/api/families/${FAM}/book/preset`, J({ title: 'x' }), '');
  assert.strictEqual(r.status, 401);
});

test('a signed-in member saves a preset; GET returns it and the effective config', { skip }, async () => {
  const r = await call(`/api/families/${FAM}/book/preset`, J({ title: 'Của tôi', sections: { toc: { on: false } } }));
  assert.strictEqual(r.status, 200, r.text);
  const g = await call(`/api/families/${FAM}/book/preset`);
  assert.strictEqual(g.json.signed, true);
  assert.strictEqual(g.json.preset.title, 'Của tôi');
  assert.strictEqual(g.json.effective.sections.toc.on, false);
  assert.strictEqual(g.json.canDefault, false);
});

test('the preset PUT refuses a wrong type and a body over 32 KB', { skip }, async () => {
  assert.strictEqual((await call(`/api/families/${FAM}/book/preset`, J({ sections: { toc: { on: 'x' } } }))).status, 400);
  assert.strictEqual((await call(`/api/families/${FAM}/book/preset`, J({ title: 'x'.repeat(40 * 1024) }))).status, 400);
});

test('the preset is per account: the editor sees no preset of the member', { skip }, async () => {
  const g = await call(`/api/families/${FAM}/book/preset`, {}, cookieEditor);
  assert.strictEqual(g.json.preset, null);
});

test('a member cannot set the family default (403); an editor can', { skip }, async () => {
  const m = await call(`/api/families/${FAM}/book-config`, J({ title: 'Họ mới' }, 'PATCH'), cookieMember);
  assert.strictEqual(m.status, 403);
  const e = await call(`/api/families/${FAM}/book-config`, J({ title: 'Họ mới' }, 'PATCH'), cookieEditor);
  assert.strictEqual(e.status, 200, e.text);
  const g = await call(`/api/families/${FAM}/book/preset`, {}, cookieEditor);
  assert.strictEqual(g.json.family_default.title, 'Họ mới');
  assert.strictEqual(g.json.canDefault, true);
});

test('the viewer preset overrides the family default; a reset ({}) returns to it', { skip }, async () => {
  assert.strictEqual((await call(`/api/families/${FAM}/book/preset`, J({}))).status, 200);
  const g = await call(`/api/families/${FAM}/book/preset`);
  assert.strictEqual(g.json.effective.title, 'Họ mới', 'family default again');
});

test('export then import: the check returns the same config; a newer file warns; a bad file is refused', { skip }, async () => {
  const exp = { schema: 'giapha.book-config', version: 1, title: 'Xuất', sections: { refs: { on: false } }, 'khoa-la': { keep: true } };
  const c1 = await call(`/api/book/config/check`, J(exp, 'POST'));
  assert.strictEqual(c1.status, 200);
  assert.deepStrictEqual(c1.json.config.sections, exp.sections);
  assert.strictEqual(c1.json.config['khoa-la'].keep, true, 'unknown key kept');
  const again = await call(`/api/book/config/check`, J(c1.json.config, 'POST'));
  assert.deepStrictEqual(again.json.config, c1.json.config, 'round trip equal');
  const newer = await call(`/api/book/config/check`, J({ schema: 'giapha.book-config', version: 7, title: 'Mới' }, 'POST'));
  assert.strictEqual(newer.status, 200);
  assert.ok(newer.json.warnings.includes('newer_version'));
  assert.strictEqual((await call(`/api/book/config/check`, J({ title: 5 }, 'POST'))).status, 400);
});
