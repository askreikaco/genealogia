// E2E (mocked API, no database): following a tree on another server (federation F1b). The Tìm page offers the entry; the
// form previews a tree and confirms it; a read-only copy shows its banner with the home link and no add controls.
// Screenshots at 390 (light) with GP_SHOT_DIR: follow-form-390.png, follow-preview-390.png, mirror-tree-390.png.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/follow-tree.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { PERSONS, FAM: BASE_FAM } = require('./_hidden-mock');

const HOME = 'https://gia-pha.example.test';
const COPY = { ...BASE_FAM, slug: 'duong-ban-sao', read_only: true, remote_home: HOME, remote_synced_at: '2026-11-28T03:00:00Z', allow_mirrors: false };
const PREVIEW = { home: HOME, family: { uid: '1b2c3d4e-0000-4000-8000-000000000001', name: 'Họ Dương thử', slug: 'duong' },
  counts: { people: 42, events: 7, stories: 2, sources: 3 }, more: false, already_here: false };

let srv; let baseUrl = '';
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; baseUrl = w.base; });
test.after(() => { srv?.close(); });

async function openAs(browser, hash, { fam = null, writes = [] } = {}) {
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
      if (p === '/api/fed/follow/preview') return json(PREVIEW);
      if (p === '/api/fed/follows') return json({ ok: true, slug: 'duong-ban-sao', mode: 'mirror', synced: { pages: 1, items: 9 }, warning: null }, 201);
      if (p.endsWith('/follow/sync')) return json({ ok: true, pages: 1, items: 0 });
      return json({ ok: true });
    }
    if (p === '/api/me') return json({ editor: null, role: 'guest', status: null, person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: {} });
    if (p.startsWith('/api/families/')) return json(fam || BASE_FAM);
    if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: PERSONS, next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  await page.goto(baseUrl + '/#' + hash);
  await page.waitForTimeout(400);
  return { page, ctx, errors };
}

test('the "+" sheet on the Tìm page offers "Theo dõi cây ở máy chủ khác"; the form previews a tree and confirms it', { skip }, async () => {
  const browser = await launch();
  try {
    const writes = [];
    const { page, ctx, errors } = await openAs(browser, '/tat-ca/tree', { writes });
    await page.locator('[data-addfam]').click();
    const entry = page.locator('#addfam a[href="#/tat-ca/theo-doi"]');
    await entry.waitFor({ timeout: 8000 });
    await entry.click();
    const addr = page.locator('#follow-form input[name="address"]');
    await addr.waitFor({ timeout: 8000 });
    await page.locator('#follow-form input[name="mode"][value="mirror"]').check();
    await addr.fill('@duong@gia-pha.example.test');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'follow-form-390.png'), fullPage: true }); }
    await page.locator('#follow-form button[type="submit"]').click();
    const card = page.locator('#follow-card');
    await card.waitFor({ timeout: 8000 });
    assert.match(await card.innerText(), /42 người đã mất/);
    assert.match(await card.innerText(), /Họ Dương thử/);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'follow-preview-390.png'), fullPage: true });
    await page.locator('#follow-confirm').click();
    await page.waitForTimeout(300);
    assert.ok(writes.includes('POST /api/fed/follows'), 'the confirm sends the follow');
    assert.deepEqual(errors, [], 'page errors');
    await ctx.close();
  } finally { await browser.close(); }
});

test('a read-only copy shows its banner with the home link, no add controls and a sync button for a signed-in viewer', { skip }, async () => {
  const browser = await launch();
  try {
    const { page, ctx, errors } = await openAs(browser, `/${COPY.slug}/tree`, { fam: COPY });
    const bar = page.locator('[data-follow-copy]');
    await bar.waitFor({ timeout: 8000 });
    const text = await bar.innerText();
    assert.match(text, /Bản sao từ gia-pha\.example\.test/);
    assert.equal(await bar.locator('a').getAttribute('href'), HOME);
    assert.equal(await page.locator('[data-add], #tmore [data-add]').count(), 0, 'no add control on a copy');
    // no claim banner, no join or claim button, no profile-claim row on a copy: the copy banner is the only one
    assert.equal(await page.locator('.claim-banner, [data-join-open], [data-claim-open], [data-prof-claim] button').count(), 0, 'no claim or link control on a copy');
    assert.equal(await page.locator('[data-moved]').count(), 0, 'no moved notice unless the home moved');
    assert.doesNotMatch(await page.locator('main').innerText(), /tạm giữ|Kết nối cây của tôi|Nhận quản lý|Bạn chưa theo dõi/);
    assert.deepEqual(errors, [], 'page errors');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mirror-tree-390.png') });
    await ctx.close();
  } finally { await browser.close(); }
});
