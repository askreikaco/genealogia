// E2E (mocked API, no database): góp ý from a read-only copy to its home (federation F2). A copy whose home serves an inbox
// shows "+ Góp ý" in its banner; the form opens in suggestion mode; the send shows the sent toast and the device's status
// list. A copy whose home has no inbox shows no "+". The home's queue row says "từ <host>".
// Screenshots at 390 (light) with GP_SHOT_DIR: plus-form-390.png, plus-sent-390.png, home-queue-390.png.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/fed-inbox.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { PERSONS, FAM: BASE_FAM } = require('./_hidden-mock');

const HOME = 'https://gia-pha.example.test';
// a copy's id is its slug (fed-follow creates it so); its permanent short uid is what its links carry
const COPY = { ...BASE_FAM, id: 'duong-ban-sao', slug: 'duong-ban-sao', short_uid: 'c0p1e5ab1234', read_only: true, remote_home: HOME, remote_synced_at: '2026-11-28T03:00:00Z', allow_mirrors: false, remote_inbox: true };
const COPY_NO_INBOX = { ...COPY, remote_inbox: false };
const ORIGIN = '6f1c2d3e-0000-4000-8000-0000000000f2';
const SENT = 'Đã gửi góp ý về cây gốc. Thành viên dòng họ ở đó sẽ xem và duyệt.';

let srv; let baseUrl = '';
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; baseUrl = w.base; });
test.after(() => { srv?.close(); });

async function openAs(browser, hash, { fam = COPY, editor = false, writes = [], bodies = [], queue = [] } = {}) {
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
      if (p === '/api/fed/suggest') { bodies.push(JSON.parse(req.postData() || '{}')); return json({ ok: true, sent: true, fed: true, origin_id: ORIGIN, receipt: 'r'.repeat(32) }); }
      if (p === '/api/fed/outbox/mine') return json({ items: [{ origin_id: ORIGIN, kind: 'field', summary: 'Sửa: Dương Văn Một', status: 'sent', host: 'gia-pha.example.test', slug: COPY.slug, sent_at: '2026-11-28T03:10:00Z' }] });
      return json({ ok: true });
    }
    if (p === '/api/me') return json(editor
      ? { editor: 'Tester', role: 'admin', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: { duong: 'admin' } }
      : { editor: null, role: 'guest', status: null, person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: {} });
    if (p.startsWith('/api/families/')) return json(fam);
    if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: PERSONS, next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p === '/api/suggestions') return json({ items: queue, counts: { pending: queue.length, approved: 0, rejected: 0, withdrawn: 0 } });
    return json({});
  });
  await page.goto(baseUrl + '/#' + hash);
  await page.waitForTimeout(400);
  return { page, ctx, errors };
}

test('a copy with an inbox shows "+ Góp ý"; the form opens in suggestion mode; the send shows the sent toast', { skip }, async () => {
  const browser = await launch();
  try {
    const writes = []; const bodies = [];
    const { page, ctx, errors } = await openAs(browser, `/${COPY.slug}/tree`, { writes, bodies });
    const plus = page.locator('[data-fed-plus]');
    await plus.waitFor({ timeout: 8000 });
    assert.equal(await plus.getAttribute('href'), `#/t/${COPY.short_uid}/them`);
    assert.equal(await page.locator('[data-add], #tmore [data-add]').count(), 0, 'no add control on a copy, only the + of góp ý');
    await plus.click();
    const name = page.locator('#fpform input[name="name"]');
    await name.waitFor({ timeout: 8000 });
    await name.fill('Dương Văn Ba');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'plus-form-390.png'), fullPage: true }); }
    await page.locator('#fpsave').click();
    const toast = page.locator('.toast, [role="status"]').filter({ hasText: SENT });
    await toast.first().waitFor({ timeout: 8000 });
    assert.ok(writes.includes('POST /api/fed/suggest'), 'the send goes to the copy route, not the home');
    assert.ok(!writes.includes('POST /api/suggest'), 'and not to the local suggestion route');
    assert.equal(bodies[0].family, COPY.id);
    assert.equal(bodies[0].changes.name, 'Dương Văn Ba');
    assert.deepEqual(errors, [], 'page errors');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'plus-sent-390.png'), fullPage: true });
    await ctx.close();
  } finally { await browser.close(); }
});

test('a copy whose home has no inbox shows no "+"', { skip }, async () => {
  const browser = await launch();
  try {
    const { page, ctx, errors } = await openAs(browser, `/${COPY.slug}/tree`, { fam: COPY_NO_INBOX });
    await page.locator('[data-follow-copy]').waitFor({ timeout: 8000 });
    assert.equal(await page.locator('[data-fed-plus]').count(), 0);
    assert.deepEqual(errors, [], 'page errors');
    await ctx.close();
  } finally { await browser.close(); }
});

test('the home queue row from another server says "từ <host>"', { skip }, async () => {
  const browser = await launch();
  try {
    const queue = [{ id: 901, status: 'pending', person_id: 'P100', is_new: false, person_name: 'Dương Văn Một', by_name: 'Khách bên B', note: 'Theo sổ cũ.',
      changes: [{ field: 'job', base: null, current: null, proposed: 'Thợ may', status: 'clean', edited: false, unknown_base: false, old: null, new: 'Thợ may' }],
      from_host: 'gia-pha-ban-sao.example.test', created_at: '2026-11-28T03:12:00Z' }];
    const { page, ctx, errors } = await openAs(browser, `/${BASE_FAM.slug || 'duong'}/review`, { fam: BASE_FAM, editor: true, queue });
    const row = page.locator('.rv-meta').filter({ hasText: 'từ gia-pha-ban-sao.example.test' });
    await row.first().waitFor({ timeout: 8000 });
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'home-queue-390.png'), fullPage: true });
    assert.deepEqual(errors, [], 'page errors');
    await ctx.close();
  } finally { await browser.close(); }
});
