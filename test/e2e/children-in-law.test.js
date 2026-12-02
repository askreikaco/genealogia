const newCtx = require('./_pledge');
// E2E: the spouses of a person's children under Con (family setting show_children_in_law, default on). Display only: no
// parent-child row is written for an in-law. Needs a database (GP_TEST_DATABASE_URL, a scratch DB); own schema e2e_children_in_law:
//   GP_TEST_DATABASE_URL=postgres://.../<scratch> NODE_PATH=<dir with playwright> node --test ../test/e2e/children-in-law.test.js
// Covers: a son's wife (Con dâu) and a daughter's husband (Con rể) right after their child, a deceased spouse shown, the
// ex-spouse (ly_hon) not shown, the header count (children · in-laws), the same row style, a guest sees the living in-law masked
// like any row, the setting off hides them, the setting in the family settings tab, no parent-child row is written.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');

const DB_URL = process.env.GP_TEST_DATABASE_URL || '';
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const skip = !DB_URL ? 'set GP_TEST_DATABASE_URL (scratch DB) to run'
  : !/scratch|e2e|giapha_ci/.test(DB_URL) ? 'GP_TEST_DATABASE_URL must name a scratch database (contains "scratch", "e2e" or giapha_ci)'
  : !chromium ? 'playwright not installed (NODE_PATH)' : false;

const OWNER = 'owner-cil-e2e@test.local';
const SHOT = process.env.GP_SHOT_DIR || '';
const F = 'duong';
const P = { F1: 'Dương Văn Cha', S1: 'Dương Văn Con', W1: 'Trần Thị Dâu', D1: 'Dương Thị Gái', H1: 'Lê Văn Rể', S2: 'Dương Văn Út', W2: 'Nguyễn Thị Mất', X1: 'Phạm Văn Cũ' };
let base, pool, srv, browser, iso;
const { isolatedDb } = require('./_isolated-db');

test.before(async () => {
  if (skip) return;
  const fs = require('fs'); const path = require('path');
  iso = isolatedDb(DB_URL, 'children_in_law');
  await iso.create();
  process.env.DATABASE_URL = iso.url; process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET ||= crypto.randomBytes(32).toString('hex');
  const { app, pool: p } = require('../../server/server');
  pool = p;
  const dir = path.join(__dirname, '..', '..', 'server', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Họ Dương e2e','public') on conflict do nothing", [F]);
  await pool.query("insert into members (email, name, family_id, role, status) values ($1,'Chủ họ e2e',$2,'owner','active') on conflict (family_id, email) do nothing", [OWNER, F]);
  const person = (id, name, sex, born, extra = {}) => pool.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4)', [id, F, { name, sex, born, ...extra }, 'e2e']);
  await person('F1', P.F1, 'm', 1950, { died: 1990, dead: true }); // deceased, so a guest can open the profile (a living person is masked for a guest)
  await person('S1', P.S1, 'm', 1975);
  await person('W1', P.W1, 'f', 1977);
  await person('D1', P.D1, 'f', 1978);
  await person('H1', P.H1, 'm', 1976);
  await person('S2', P.S2, 'm', 1980);
  await person('W2', P.W2, 'f', 1982, { died: 2010, dead: true });
  await person('X1', P.X1, 'm', 1974);
  const child = (c, order) => pool.query("insert into parent_child (family_id, parent_id, child_id, kind, birth_order, created_by) values ($1,'F1',$2,'ruot',$3,'e2e')", [F, c, order]);
  await child('S1', 1); await child('D1', 2); await child('S2', 3);
  await pool.query("insert into couple (family_id, a_id, b_id, kind, order_a, order_b, start_year) values ($1,'S1','W1','cuoi',1,1,2000)", [F]);
  await pool.query("insert into couple (family_id, a_id, b_id, kind, order_a, order_b, start_year) values ($1,'D1','H1','cuoi',1,1,2001)", [F]);
  await pool.query("insert into couple (family_id, a_id, b_id, kind, order_a, order_b, start_year, end_year) values ($1,'D1','X1','ly_hon',2,1,1996,1999)", [F]);
  await pool.query("insert into couple (family_id, a_id, b_id, kind, order_a, order_b, start_year) values ($1,'S2','W2','cuoi',1,1,2005)", [F]);
  await pool.query("insert into relation_migrations (family_id, migrated_at, migrated_by, counts) values ($1, now(), 'e2e', '{}') on conflict do nothing", [F]);
  srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
test.after(async () => {
  if (skip) return;
  await browser?.close();
  srv?.close();
  await pool?.end().catch(() => {});
  await iso?.drop().catch(() => {});
});

async function ownerCookie() {
  const r = await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: OWNER, name: 'Chủ họ e2e' }) });
  return r.headers.get('set-cookie').split(';')[0];
}
async function pageFor(cookie, width = 390, scheme = 'light') {
  const ctx = await newCtx(browser, { viewport: { width, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme });
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\//, (route) => route.abort());
  if (cookie) {
    const [name, ...v] = cookie.split('=');
    await ctx.addCookies([{ name, value: v.join('='), url: base }]);
  }
  return { ctx, page: await ctx.newPage() };
}
async function openRel(page, id) {
  await page.goto(base + '/#person/' + id);
  await page.waitForSelector('section.relsec', { timeout: 10000 });
  await page.waitForTimeout(300);
}
const relText = (page) => page.locator('section.relsec').innerText();
const setShowIL = (cookie, on) => fetch(base + `/api/families/${F}`, { method: 'PATCH', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ show_children_in_law: on }) });

test('owner: each child is followed by the child\'s spouse, labelled Con dâu / Con rể, in the same row style', { skip }, async () => {
  const cookie = await ownerCookie();
  const { ctx, page } = await pageFor(cookie);
  try {
    await openRel(page, 'F1');
    const t = await relText(page);
    const at = (s) => { const i = t.indexOf(s); assert.ok(i >= 0, `missing: ${s}`); return i; };
    assert.ok(at(P.S1) < at(P.W1) && at(P.W1) < at(P.D1), 'son, then his wife, then the daughter');
    assert.ok(at(P.D1) < at(P.H1) && at(P.H1) < at(P.S2), 'daughter, then her husband, then the next son');
    assert.ok(at(P.S2) < at(P.W2), 'a deceased spouse is shown too');
    assert.ok(t.includes('Con dâu') && t.includes('Con rể'), 'the labels');
    assert.ok(!t.includes(P.X1), 'the ex-spouse is not shown');
    assert.ok(!/ngoại tộc/i.test(t), 'no out-of-family marker');
    assert.ok(t.includes('Dâu/rể · 3 người'), 'in-laws counted after the children');
    const cls = async (name) => page.locator('section.relsec a', { hasText: name }).first().getAttribute('class');
    assert.equal(await cls(P.W1), await cls(P.D1), 'same row style as a child');
    assert.equal(await cls(P.H1), await cls(P.S1), 'same row style as a child');
  } finally { await ctx.close(); }
});

test('the family setting: off hides the in-laws; the settings tab shows it on and saves it; no link is written', { skip }, async () => {
  const cookie = await ownerCookie();
  const { ctx, page } = await pageFor(cookie, 1280);
  try {
    assert.equal((await setShowIL(cookie, false)).status, 200);
    await openRel(page, 'F1');
    const off = await relText(page);
    for (const n of [P.W1, P.H1, P.W2]) assert.ok(!off.includes(n), `hidden when off: ${n}`);
    assert.ok(off.includes(P.S1) && off.includes(P.D1) && off.includes(P.S2), 'the children stay');
    assert.ok(!off.includes('Dâu/rể'), 'the header counts only the children');
    await page.goto(base + `/#/${F}/cai-dat-dong-ho?tab=rieng-tu`);
    const box = page.locator('input[name=showil]');
    await box.waitFor({ timeout: 10000 });
    assert.equal(await box.isChecked(), false, 'the setting shows off');
    await box.click();
    await page.waitForTimeout(800);
    const row = await pool.query('select show_children_in_law from families where id=$1', [F]);
    assert.equal(row.rows[0].show_children_in_law, true, 'saved on from the settings tab');
    const hist = await pool.query("select count(*)::int n from family_history where family_id=$1 and field='show_children_in_law'", [F]);
    assert.ok(hist.rows[0].n >= 2, 'each change is in the family history');
    await openRel(page, 'F1');
    assert.ok((await relText(page)).includes(P.W1), 'back on: the son\'s wife is listed again');
    const links = await pool.query("select count(*)::int n from parent_child where child_id in ('W1','H1','W2')");
    assert.equal(links.rows[0].n, 0, 'an in-law never gets a parent-child row (the tree and the generations do not change)');
  } finally { await ctx.close(); }
});

test('a guest sees the living in-law masked like any other row, and the setting is not shown to them', { skip }, async () => {
  const { ctx, page } = await pageFor(null);
  try {
    await page.goto(base + '/#person/F1');
    await page.waitForSelector('#main', { timeout: 10000 });
    await page.waitForTimeout(800);
    const t = await page.locator('#main').innerText();
    assert.ok(!t.includes(P.W1) && !t.includes(P.H1), 'a living in-law has no name for a guest');
    assert.ok(t.includes('Con dâu') && t.includes('Con rể'), 'the row and its label are still there');
    assert.equal(await page.locator('button[data-rel-more]').count(), 0, 'a guest has no row menu');
  } finally { await ctx.close(); }
});

test('mobile width: the Quan hệ section has no horizontal scroll with the in-laws', { skip }, async () => {
  const cookie = await ownerCookie();
  await setShowIL(cookie, true);
  const { ctx, page } = await pageFor(cookie, 390);
  try {
    await openRel(page, 'F1');
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(over, false);
  } finally { await ctx.close(); }
});

test('design shots (only with GP_SHOT_DIR): the Quan hệ section, setting on and off, 390 and 1280, light and dark', { skip: skip || !SHOT }, async () => {
  const fs = require('fs'); const path = require('path');
  fs.mkdirSync(SHOT, { recursive: true });
  const cookie = await ownerCookie();
  for (const on of [true, false]) {
    assert.equal((await setShowIL(cookie, on)).status, 200);
    for (const [width, scheme] of [[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]) {
      const { ctx, page } = await pageFor(cookie, width, scheme);
      try {
        await openRel(page, 'F1');
        await page.locator('section.relsec').screenshot({ path: path.join(SHOT, `cil-${on ? 'on' : 'off'}-${width}-${scheme}.png`) });
      } finally { await ctx.close(); }
    }
  }
  // the family settings tab, the setting on (1280 light): the checkbox with its helper text
  await setShowIL(cookie, true);
  const { ctx, page } = await pageFor(cookie, 1280, 'light');
  try {
    await page.goto(base + `/#/${F}/cai-dat-dong-ho?tab=rieng-tu`);
    await page.locator('input[name=showil]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    await page.locator('#fset-panel').screenshot({ path: path.join(SHOT, 'cil-settings-tab-1280-light.png') });
  } finally { await ctx.close(); }
});
