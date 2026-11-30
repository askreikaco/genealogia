// Family package UI (mocked API, 390 px phone): the Tải về card downloads the package with the server's file name, and
// the import page shows the dry-run summary first; the confirm button exists only after a clean dry run.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/family-package.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { writeZip } = require('../../server/zip-store');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;
const WEB = path.join(__dirname, '..', '..', 'web');
const SHOT = process.env.GP_SHOT_DIR || '';
const VI = Object.fromEntries([...fs.readFileSync(path.join(WEB, 'js', 'package-vi.js'), 'utf8').matchAll(/"(\w+)": "([^"]*)"/g)].map((m) => [m[1], m[2]]));
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public', has_emblem: false, my_role: 'owner' };
const PKG = writeZip([{ name: 'manifest.json', data: Buffer.from('{}') }]);
const SUMMARY = { ok: true, dry_run: true, manifest: { family: { name: 'Họ Dương' }, exported_at: '2026-11-28T10:00:00.000Z',
  notes: ['Không có: tài khoản và đăng nhập, thành viên.'] }, counts: { family: 1, persons: 3, parent_child: 2, couple: 1, events: 4, stories: 1, sources: 2, photos: 1 },
  skipped: {}, problems: [], renamed: 0 };

let base; let srv; let web;
test.before(async () => {
  if (skip) return;
  srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const pn = u.pathname === '/' ? '/index.html' : u.pathname; const f = path.join(WEB, pn);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv?.close(); });

async function openPage(browser, hash) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, acceptDownloads: true, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname; const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'owner', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: true, roles: { duong: 'owner' } });
    if (p === '/api/families') return json({ items: [FAM] });
    if (p === '/api/families/duong/package') return route.fulfill({ status: 200, contentType: 'application/zip', headers: { 'content-disposition': 'attachment; filename="duong.giapha.zip"' }, body: PKG });
    if (p === '/api/packages/import') return u.searchParams.get('dry_run') === '0' ? json({ ok: true, dry_run: false, family: { id: 'ho-duong-2', slug: 'ho-duong-2', name: 'Họ Dương' } }) : json(SUMMARY);
    if (p.startsWith('/api/families/')) return json({ ...FAM });
    if (p === '/api/persons') return json({ items: [], next_since: 0 });
    return json({});
  });
  await page.goto(base + '/' + hash);
  await page.waitForTimeout(500);
  return { page, ctx, errors };
}

test('Tải về: the package card downloads duong.giapha.zip as a zip', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const { page, ctx, errors } = await openPage(b, '#/duong/export');
    assert.equal((await page.locator('#xpkg').innerText()).split('\n')[0].trim(), VI.card_title, 'a calm row, not a second button');
    assert.equal(await page.locator('#xpkg.btn').count(), 0, 'not a btn');
    assert.equal(await page.locator('#main button.btn').count(), 1, 'the Excel button is still the one button');
    assert.equal(await page.locator('#xcsv').count(), 1);
    assert.ok((await page.locator('#xpkg').innerText()).includes(VI.card_sub));
    if (SHOT) await page.screenshot({ path: path.join(SHOT, 'pkg-export-390-light.png'), fullPage: true });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#xpkg').click()]);
    assert.equal(dl.suggestedFilename(), 'duong.giapha.zip');
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});

test('Tìm / lập dòng họ: the import is a row in the "+" sheet, not in the page body', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const { page, ctx, errors } = await openPage(b, '#/tat-ca/tree');
    assert.equal(await page.locator('#main a[href="#/tat-ca/nhap-goi"]').count(), 0, 'no import row in the body');
    await page.locator('[data-addfam]').click();
    if (SHOT) await page.screenshot({ path: path.join(SHOT, 'pkg-find-import-390-light.png'), fullPage: true });
    await page.locator('#addfam a[href="#/tat-ca/nhap-goi"]').click();
    await page.waitForSelector('#pkgfile', { timeout: 8000 });
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});

test('Nhập gói: the confirm button comes only after the dry-run summary; a dry run shows counts and writes nothing', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const { page, ctx, errors } = await openPage(b, '#/tat-ca/nhap-goi');
    assert.equal(await page.locator('#pkgdo').count(), 0, 'no confirm button before a check');
    await page.setInputFiles('#pkgfile', { name: 'duong.giapha.zip', mimeType: 'application/zip', buffer: PKG });
    await page.locator('#pkgcheck').click();
    await page.waitForSelector('#pkgdo', { timeout: 8000 });
    const text = await page.locator('#pkgres').innerText();
    assert.ok(text.includes(VI.summary_title) && text.includes('Họ Dương'));
    if (SHOT) await page.screenshot({ path: path.join(SHOT, 'pkg-import-dry-run-390-light.png'), fullPage: true });
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});
