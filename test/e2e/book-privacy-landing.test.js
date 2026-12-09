// E2E (real server, scratch DB): the private tree's landing, as one flow. A guest sees one primary button (Đăng nhập, back
// to the same deep link) and no person name in the DOM or in any API response. A signed-in non-member sees the join step on
// the same page, sends a request (pending), and sees it pending on a revisit; Bỏ qua goes to the app home. A member goes
// straight to the tree. A member also switches on "Hiện liên hệ trong sách gia phả" on Tài khoản › Dòng họ của tôi.
// Needs GP_TEST_DATABASE_URL (scratch DB); each run uses its own schema (_isolated-db.js).
//   GP_TEST_DATABASE_URL=postgres://... NODE_PATH=<dir with playwright> node --test test/e2e/book-privacy-landing.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DB_URL = process.env.GP_TEST_DATABASE_URL || '';
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const SHOT = process.env.GP_SHOT_DIR || '';
let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const skip = !DB_URL ? 'set GP_TEST_DATABASE_URL (scratch DB) to run'
  : !chromium ? 'playwright not installed (NODE_PATH)' : false;

const TAG = crypto.randomBytes(3).toString('hex');
const SLUG = 'hole-' + TAG;
const FAMILY_NAME = 'Họ Lê'; // a realistic display name; the random part is only in the slug and id
const PERSON = 'Người Riêng Tư ' + TAG;
const MEMBER = `member-pl-${TAG}@test.local`;
const NEWCOMER = `newcomer-pl-${TAG}@test.local`;
const LEAVER = `leaver-pl-${TAG}@test.local`;
let base; let pool; let srv; let browser; let iso;
const { isolatedDb } = require('./_isolated-db');

test.before(async () => {
  if (skip) return;
  iso = isolatedDb(DB_URL, 'book_privacy_landing');
  await iso.create();
  process.env.DATABASE_URL = iso.url; process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET ||= crypto.randomBytes(32).toString('hex');
  const { app, pool: p } = require('../../server/server');
  pool = p;
  const dir = path.join(__dirname, '..', '..', 'server', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility, uid) values ($1, $1, $2, 'private', $3)", [SLUG, FAMILY_NAME, crypto.randomUUID()]);
  await pool.query("insert into persons (id, family_id, data, updated_by) values ($1, $2, $3, 'e2e')", ['P' + TAG, SLUG, { name: PERSON, sex: 'm', gen: 1, born: '1950' }]);
  await pool.query("insert into members (email, name, family_id, role, status) values ($1, 'Thành viên Lê', $2, 'member', 'active')", [MEMBER, SLUG]);
  srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
test.after(async () => {
  if (skip) return;
  await browser?.close(); srv?.close();
  await pool?.end().catch(() => {});
  await iso?.drop().catch(() => {});
});

async function session(email, name) {
  const r = await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name }) });
  const [pair] = r.headers.get('set-cookie').split(';');
  return { name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1) };
}
async function newPage(width, height, cookie) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (route) => route.abort());
  if (cookie) await ctx.addCookies([{ ...cookie, url: base }]);
  const page = await ctx.newPage();
  const bodies = []; const errors = [];
  page.on('response', async (res) => { if (res.url().includes('/api/')) { try { bodies.push(await res.text()); } catch {} } });
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, bodies, errors };
}
const shot = async (page, name) => { if (SHOT) await page.screenshot({ path: path.join(SHOT, name), fullPage: false }); };

test('a guest sees one primary button, Đăng nhập, back to the same deep link; no person name anywhere', { skip, timeout: 120000 }, async () => {
  for (const [w, h, tag] of [[390, 844, '390'], [1600, 900, '1600']]) {
    const { ctx, page, bodies, errors } = await newPage(w, h, null);
    await page.goto(`${base}/#/${SLUG}/tree`);
    await page.waitForSelector('.privacy-gate h1', { timeout: 20000 });
    assert.strictEqual((await page.textContent('.privacy-gate h1')).trim(), FAMILY_NAME, 'the family name only');
    assert.ok((await page.textContent('.pg-tag')).includes('Riêng tư'), 'the Riêng tư tag');
    assert.ok((await page.textContent('.pg-state')).includes('Gia phả này chỉ thành viên dòng họ xem được.'), 'the notice line');
    const buttons = await page.$$eval('.pg-actions a, .pg-actions button', (els) => els.map((e) => ({ text: e.textContent.trim(), cls: e.className, href: e.getAttribute('href') || '' })));
    assert.strictEqual(buttons.length, 1, 'exactly one button: ' + JSON.stringify(buttons));
    assert.strictEqual(buttons[0].text, 'Đăng nhập');
    assert.ok(buttons[0].cls.split(' ').includes('btn') && !buttons[0].cls.split(' ').includes('ter'), 'it is the primary');
    assert.ok(decodeURIComponent(buttons[0].href).includes(SLUG + '/tree'), 'Đăng nhập returns to the deep link: ' + buttons[0].href);
    const g = await page.evaluate(() => { const b = document.querySelector('.pg-actions .btn').getBoundingClientRect(); return { h: b.height, w: b.width, cw: document.querySelector('.pg-actions').clientWidth }; });
    assert.ok(g.h >= 48, 'Large button, 48px or taller: ' + g.h);
    if (w < 600) assert.ok(g.w >= g.cw - 2, 'phone: full width of the content column ' + JSON.stringify(g));
    else assert.ok(g.w <= 440 + 1, 'desktop: capped width ' + JSON.stringify(g));
    const html = await page.content();
    assert.ok(!html.includes(PERSON), 'no person name in the DOM');
    assert.ok(!bodies.some((b) => b.includes(PERSON)), 'no person name in any API response');
    assert.deepStrictEqual(errors, []);
    await shot(page, `landing-${tag}.png`);
    await ctx.close();
  }
});

test('a signed-in non-member sees the join step on the same page, sends a request, and sees it pending on a revisit', { skip, timeout: 120000 }, async () => {
  const c = await session(NEWCOMER, 'Người Mới ' + TAG);
  const { ctx, page, errors } = await newPage(390, 844, c);
  await page.goto(`${base}/#/${SLUG}/tree`);
  await page.waitForSelector('#pg-join', { timeout: 20000 });
  assert.ok((await page.textContent('.pg-join')).includes(`Bạn chưa là thành viên ${FAMILY_NAME}. Gửi yêu cầu tham gia?`), 'the join question');
  const primaries = await page.$$eval('.pg-join .pg-actions .btn:not(.gh):not(.ter)', (els) => els.map((e) => e.textContent.trim()));
  assert.deepStrictEqual(primaries, ['Gửi yêu cầu'], 'one primary button');
  const js = await page.evaluate(() => { const p = document.querySelector('.pg-join button[type="submit"]').getBoundingClientRect(); const q = document.querySelector('.pg-join a.btn.gh').getBoundingClientRect(); return { ghost: document.querySelector('.pg-join a.btn.gh').textContent.trim(), ph: p.height, qh: q.height, pw: p.width, qw: q.width, stacked: q.top >= p.bottom - 1, cw: document.querySelector('.pg-join .pg-actions').clientWidth }; });
  assert.strictEqual(js.ghost, 'Bỏ qua', 'Bỏ qua is the ghost button');
  assert.ok(js.ph >= 48 && js.qh >= 48, 'both 48px or taller: ' + JSON.stringify(js));
  assert.ok(js.stacked && js.pw >= js.cw - 2 && js.qw >= js.cw - 2, 'phone: stacked, both full width, primary on top: ' + JSON.stringify(js));
  assert.ok(await page.$('.pg-join textarea[name="note"][maxlength="200"]'), 'the optional message field, 200 characters');
  await shot(page, 'join-step-390.png');
  await page.fill('.pg-join textarea[name="note"]', 'Tôi là cháu đời thứ tư, xin được tham gia.');
  await page.click('.pg-join button[type="submit"]');
  await page.waitForSelector('text=Đã gửi, chờ ban quản trị duyệt', { timeout: 20000 });
  const { rows } = await pool.query('select status, person_id, join_note from members where family_id = $1 and email = $2', [SLUG, NEWCOMER]);
  assert.strictEqual(rows[0]?.status, 'pending', 'the request is pending');
  assert.strictEqual(rows[0]?.person_id, null, 'no person is linked from a private join');
  assert.ok(rows[0]?.join_note.startsWith('Tôi là cháu'), 'the message is kept for the admins');
  // a revisit: the pending state is kept
  await page.goto(`${base}/#/${SLUG}/tree`);
  await page.waitForSelector('text=Đã gửi, chờ ban quản trị duyệt', { timeout: 20000 });
  await shot(page, 'join-pending-390.png');
  assert.deepStrictEqual(errors, []);
  await ctx.close();
});

test('Bỏ qua on the join step goes to the app home', { skip, timeout: 120000 }, async () => {
  const c = await session(LEAVER, 'Người Bỏ Qua ' + TAG);
  const { ctx, page } = await newPage(1600, 900, c);
  await page.goto(`${base}/#/${SLUG}/tree`);
  await page.waitForSelector('#pg-join', { timeout: 20000 });
  await shot(page, 'join-step-1600.png');
  const dk = await page.evaluate(() => { const p = document.querySelector('.pg-join button[type="submit"]').getBoundingClientRect(); const q = document.querySelector('.pg-join a.btn.gh').getBoundingClientRect(); return { pw: p.width, qw: q.width, gap: q.top - p.bottom, ph: p.height, qh: q.height }; });
  // at 1600 the landing column is about 370px (the side navigation takes the rest), so the two buttons stack at the column width with a 16px gap
  assert.ok(Math.abs(dk.pw - dk.qw) < 1 && Math.abs(dk.gap - 16) < 1 && dk.ph >= 48 && dk.qh >= 48, 'desktop: equal width, 16px apart, 48px: ' + JSON.stringify(dk));
  await page.click('.pg-join a:has-text("Bỏ qua")');
  await page.waitForTimeout(800);
  assert.ok(!page.url().includes(SLUG), 'left the family landing: ' + page.url());
  await ctx.close();
});

test('a member goes straight to the tree (no privacy screen, no join step)', { skip, timeout: 120000 }, async () => {
  const c = await session(MEMBER, 'Thành viên Lê');
  const { ctx, page } = await newPage(390, 844, c);
  await page.goto(`${base}/#/${SLUG}/tree`);
  await page.waitForTimeout(3000);
  assert.strictEqual(await page.$('.privacy-gate'), null, 'no privacy screen for a member');
  assert.strictEqual(await page.$('#pg-join'), null, 'no join step for a member');
  await ctx.close();
});

test('a member switches on the book contact in Tài khoản › Dòng họ của tôi, and the server keeps it', { skip, timeout: 120000 }, async () => {
  const c = await session(MEMBER, 'Thành viên Lê');
  const { ctx, page, errors } = await newPage(390, 844, c);
  await page.goto(`${base}/#tai-khoan/dong-ho`);
  await page.waitForSelector(`[data-bookcontact="${SLUG}"]`, { timeout: 20000 });
  await page.waitForTimeout(300);
  assert.strictEqual(await page.isChecked(`[data-bookcontact="${SLUG}"]`), false, 'off by default');
  await page.check(`[data-bookcontact="${SLUG}"]`);
  await page.waitForTimeout(500);
  const { rows } = await pool.query('select show_contact_in_book from members where family_id = $1 and email = $2', [SLUG, MEMBER]);
  assert.strictEqual(rows[0].show_contact_in_book, true);
  await shot(page, 'account-contact-390.png');
  assert.deepStrictEqual(errors, []);
  await ctx.close();
});

test('the join step keeps the typed note when the family name arrives after the step is shown', { skip, timeout: 120000 }, async () => {
  // the gate fetch is held open until the note is typed, so the step is on screen with the slug as its name when it returns
  const c = await session(`late-name-pl-${TAG}@test.local`, 'Người Muộn ' + TAG);
  const { ctx, page, errors } = await newPage(390, 844, c);
  let release; const held = new Promise((r) => { release = r; });
  await page.route(/\/api\/families\/[^/]+\/gate(\?|$)/, async (route) => { await held; await route.continue(); });
  await page.goto(`${base}/#/${SLUG}/tree`);
  await page.waitForSelector('#pg-join', { timeout: 20000 });
  await page.fill('.pg-join textarea[name="note"]', 'Ghi chú gõ trước khi tên họ hiện ra.');
  release();
  await page.waitForFunction((n) => document.querySelector('.privacy-gate h1')?.textContent.trim() === n, FAMILY_NAME, { timeout: 20000 });
  await page.waitForTimeout(300);
  assert.strictEqual(await page.inputValue('.pg-join textarea[name="note"]'), 'Ghi chú gõ trước khi tên họ hiện ra.', 'the typed note survives the name change');
  await page.click('.pg-join button[type="submit"]');
  await page.waitForSelector('text=Đã gửi, chờ ban quản trị duyệt', { timeout: 20000 });
  const { rows } = await pool.query('select status, join_note from members where family_id = $1 and email = $2', [SLUG, `late-name-pl-${TAG}@test.local`]);
  assert.strictEqual(rows[0]?.status, 'pending', 'the request is pending');
  assert.strictEqual(rows[0]?.join_note, 'Ghi chú gõ trước khi tên họ hiện ra.', 'join_note is saved with the typed note');
  assert.deepStrictEqual(errors, []);
  await ctx.close();
});
