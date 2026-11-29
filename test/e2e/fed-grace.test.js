// E2E (mocked API, no database): a copy whose home has been silent for the grace period (federation F1c). The tree page shows
// the community-held banner with the claim entry under it; a copy's manager sees the home-return notice once, then it is read.
// Screenshots at 390 (light) with GP_SHOT_DIR: orphan-claim-390.png, returned-home-390.png.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/fed-grace.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { PERSONS, FAM: BASE_FAM } = require('./_hidden-mock');

const HOME = 'https://gia-pha.example.test';
const ORPHAN = { ...BASE_FAM, slug: 'duong-ban-sao', read_only: true, remote_home: HOME, allow_mirrors: false,
  orphaned_at: '2026-11-29T03:00:00Z', remote_down_since: '2026-08-31T03:00:00Z', remote_synced_at: '2026-08-31T03:00:00Z' };
const CLAIMABLE = { state: 'unowned', owners: 0, can_claim: true, block: null, notice: null, my_claim: null, contest: null, trial: null, days: 90 };
const HOME_BACK = 'Cây gốc đã hoạt động lại; thay đổi của bạn đã được gửi về dưới dạng góp ý.';

let srv; let baseUrl = '';
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; baseUrl = w.base; });
test.after(() => { srv?.close(); });

async function openAs(browser, hash, { fam, notices = [], writes = [] }) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') {
      writes.push(`${req.method()} ${p}`);
      if (p === '/api/notices/read') { notices.length = 0; return json({ ok: true }); }
      return json({ ok: true });
    }
    if (p === '/api/me') return json({ editor: null, role: 'guest', status: null, person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: {} });
    if (p === '/api/notices') return json({ items: notices });
    if (p === '/api/claims') return json(CLAIMABLE);
    if (p === '/api/families') return json([fam || ORPHAN]);
    if (p.startsWith('/api/families/')) return json(fam || ORPHAN);
    if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: PERSONS, next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  await page.goto(baseUrl + '/#' + hash);
  await page.waitForTimeout(400);
  return { page, ctx, errors };
}

test('an orphaned copy: the community-held banner with the claim entry under it', { skip }, async () => {
  const browser = await launch();
  try {
    const { page, ctx, errors } = await openAs(browser, `/${ORPHAN.slug}/tree`, { fam: ORPHAN });
    const bar = page.locator('[data-follow-orphan]');
    await bar.waitFor({ timeout: 8000 });
    const text = await bar.innerText();
    assert.match(text, /Nguồn ngừng hoạt động từ 31\/08\/2026 — cộng đồng Gia Phả đang tạm giữ bản sao này\. Ai có đủ bằng chứng có thể nhận quản lý\./);
    assert.equal(await page.locator('[data-follow-copy]').count(), 0, 'the copy banner is replaced');
    const claim = page.locator('[data-claim-open]');
    await claim.waitFor({ timeout: 8000 });
    assert.ok(await claim.isVisible(), 'the claim entry is shown');
    const order = await page.evaluate(() => { const b = document.querySelector('[data-follow-orphan]'); const c = document.querySelector('[data-claim-open]'); return !!(b && c && (b.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)); });
    assert.ok(order, 'the claim entry comes under the banner');
    assert.equal(await page.locator('[data-add], #tmore [data-add]').count(), 0, 'no add control: still a copy until a claim is granted');
    assert.deepEqual(errors, [], 'page errors');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'orphan-claim-390.png') }); }
    await ctx.close();
  } finally { await browser.close(); }
});

test('the home is back: a copy manager sees the notice once; reading it removes it', { skip }, async () => {
  const browser = await launch();
  try {
    const notices = [{ id: '41', body: HOME_BACK, at: '2026-11-30T02:00:00Z' }];
    const writes = [];
    const { page, ctx, errors } = await openAs(browser, `/${ORPHAN.slug}/tree`, { fam: { ...ORPHAN, orphaned_at: null, remote_down_since: '2026-11-30T02:00:00Z', remote_synced_at: '2026-11-30T02:00:00Z' }, notices, writes });
    const box = page.locator('[data-notices]');
    await box.waitFor({ timeout: 8000 });
    assert.match(await box.innerText(), /Cây gốc đã hoạt động lại; thay đổi của bạn đã được gửi về dưới dạng góp ý\./);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'returned-home-390.png') }); }
    await page.locator('[data-notices-read]').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-notices]').count(), 0, 'read: the notice is gone');
    assert.ok(writes.includes('POST /api/notices/read'), 'the read is sent');
    assert.deepEqual(errors, [], 'page errors');
    await ctx.close();
  } finally { await browser.close(); }
});
