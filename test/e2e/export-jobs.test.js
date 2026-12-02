// Exports through background jobs (mocked API, 390 px phone): the package card (Tải về) and the GEDCOM row (Dữ liệu)
// start a job, poll it and download the result; a server without the job routes gets the direct download; a failed job
// shows the server's text in the toast.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/export-jobs.test.js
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
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public', has_emblem: false, my_role: 'owner' };
const PKG = writeZip([{ name: 'manifest.json', data: Buffer.from('{}') }]);
const GED = Buffer.from('0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 TRLR\n', 'utf8');
const FAIL = 'Xuất thất bại: dữ liệu không đầy đủ.';

let base; let srv;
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

// mode: 'job' (202 then done), 'sync' (job routes 404, direct download), 'fail' (job ends in error).
// Records the calls the page makes to the export routes in `calls`.
async function openPage(browser, hash, mode, calls) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, acceptDownloads: true, colorScheme: 'light' });
  const page = await ctx.newPage();
  const polls = {};
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname; const m = req.method();
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const file = (body, name, type) => route.fulfill({ status: 200, contentType: type, headers: { 'content-disposition': `attachment; filename="${name}"` }, body });
    if (p === '/api/me') return json({ editor: null, role: 'owner', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: true, roles: { duong: 'owner' } });
    if (p === '/api/families') return json({ items: [FAM] });
    // The package: job route, status, result, and the direct download.
    if (p === '/api/families/duong/package/jobs') {
      calls.push('package-jobs');
      if (mode === 'sync') return route.fulfill({ status: 404, contentType: 'text/html', body: 'Not found' });
      return json({ job_id: 'pkg1' }, 202);
    }
    if (p === '/api/families/duong/package') { calls.push('package-sync'); return file(PKG, 'duong.giapha.zip', 'application/zip'); }
    // GEDCOM: job route and direct download.
    if (p === '/api/gedcom/jobs') {
      calls.push('gedcom-jobs');
      if (mode === 'sync') return route.fulfill({ status: 404, contentType: 'text/html', body: 'Not found' });
      return json({ job_id: 'ged1' }, 202);
    }
    if (p === '/api/gedcom') { calls.push('gedcom-sync'); return file(GED, 'duong.ged', 'text/plain'); }
    // The job itself.
    if (p === '/api/jobs/pkg1' || p === '/api/jobs/ged1') {
      if (mode === 'fail') return json({ id: p.slice(6), kind: 'x', status: 'error', progress: 40, error: FAIL });
      // First poll: running; second and later: done. Counted per job, so the client must poll at least twice.
      const n = (polls[p] = (polls[p] || 0) + 1);
      calls.push('poll:' + n);
      return json({ id: p.slice(6), kind: 'x', status: n >= 2 ? 'done' : 'running', progress: 50 });
    }
    if (p === '/api/jobs/pkg1/result' || p === '/api/jobs/ged1/result') {
      calls.push('result');
      const isPkg = p.includes('pkg1');
      return isPkg ? file(PKG, 'duong.giapha.zip', 'application/zip') : file(GED, 'duong.ged', 'text/plain');
    }
    if (p.startsWith('/api/families/')) return json({ ...FAM });
    if (p === '/api/persons') return json({ items: [], next_since: 0 });
    return json({});
  });
  await page.goto(base + '/' + hash);
  await page.waitForTimeout(500);
  return { page, ctx, errors };
}

test('job: the package card starts a job, polls it, and downloads duong.giapha.zip', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const calls = [];
    const { page, ctx, errors } = await openPage(b, '#/duong/export', 'job', calls);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('#xpkg').click()]);
    assert.equal(dl.suggestedFilename(), 'duong.giapha.zip');
    assert.ok(calls.includes('package-jobs'), 'the job route was called');
    assert.ok(calls.includes('poll:2') && calls.includes('result'), 'polled twice, then the result');
    assert.ok(!calls.includes('package-sync'), 'the direct download was not used');
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});

test('fallback: a server without the job routes still downloads the package directly', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const calls = [];
    const { page, ctx, errors } = await openPage(b, '#/duong/export', 'sync', calls);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('#xpkg').click()]);
    assert.equal(dl.suggestedFilename(), 'duong.giapha.zip');
    assert.ok(calls.includes('package-jobs') && calls.includes('package-sync'), 'job route refused, then the direct download');
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});

test('failed job: the server text is shown and nothing is downloaded', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const calls = [];
    const { page, ctx, errors } = await openPage(b, '#/duong/export', 'fail', calls);
    let downloaded = false;
    page.on('download', () => { downloaded = true; });
    await page.locator('#xpkg').click();
    await page.locator('.toast').filter({ hasText: FAIL }).waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(300);
    assert.equal(downloaded, false, 'no file for a failed job');
    assert.deepStrictEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});

test('job: the GEDCOM row starts a job and downloads duong.ged', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const calls = [];
    const { page, ctx } = await openPage(b, '#/duong/cai-dat-dong-ho?tab=nang-cao', 'job', calls);
    await page.waitForSelector('#gx-export', { timeout: 10000 });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('#gx-export').click()]);
    assert.equal(dl.suggestedFilename(), 'duong.ged');
    assert.ok(calls.includes('gedcom-jobs') && !calls.includes('gedcom-sync'));
    await ctx.close();
  } finally { await b.close(); }
});

test('fallback: the GEDCOM row falls back to the direct download', { skip }, async () => {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const calls = [];
    const { page, ctx } = await openPage(b, '#/duong/cai-dat-dong-ho?tab=nang-cao', 'sync', calls);
    await page.waitForSelector('#gx-export', { timeout: 10000 });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('#gx-export').click()]);
    assert.equal(dl.suggestedFilename(), 'duong.ged');
    assert.ok(calls.includes('gedcom-jobs') && calls.includes('gedcom-sync'));
    await ctx.close();
  } finally { await b.close(); }
});
