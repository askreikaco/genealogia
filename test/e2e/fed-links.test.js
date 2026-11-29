// E2E (mocked API, no database): "same person" with a person on another server (federation F3). The profile's ⋯ menu opens
// "Cùng một người với người ở máy chủ khác"; the pasted profile address is previewed as the other server publishes it; the send
// shows the sent toast. A link accepted by the other server shows on the profile as "Cùng một người với <name> (<host>)".
// Screenshots at 390 (light) with GP_SHOT_DIR: fed-links-propose-390.png, fed-links-profile-390.png.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/fed-links.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');

const HOST = 'gia-pha.example.test';
const OTHER_UID = '6a1b2c3d-0000-4000-8000-0000000000f3';
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', visibility: 'public', allow_mirrors: true };
const P = (id, data) => ({ id, deleted: false, v: 1, data: { gen: 1, ...data } });
const PERSONS = [
  P('PM', { name: 'Dương Văn Một', sex: 'm', gen: 1, born: '1890', died: '1960' }),
  P('PH', { name: 'Dương Văn Hai', sex: 'm', gen: 2, born: '1915', died: '1971', parent: 'PM', order: 1 }),
];
const ACCEPTED = { id: 9, status: 'accepted', remote: true, incoming: false, person: 'PH', other_uri: `https://${HOST}/p/${OTHER_UID}`,
  other_name: 'Dương Văn Hai', other_host: HOST, other_label: HOST, other_years: '', other_family: null, other_person: null,
  stage: 'decided', objections: 0, my_objection: false, objectable: false, can_decide: false, hidden: false, reason: null, proposed_by: null, notice_until: null };

let srv; let baseUrl = '';
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; baseUrl = w.base; });
test.after(() => { srv?.close(); });

async function openAs(browser, hash, { links = [], writes = [], bodies = [] } = {}) {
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
      if (p === '/api/fed/links/preview') { bodies.push(JSON.parse(req.postData() || '{}')); return json({ ok: true, preview: { uri: `https://${HOST}/p/${OTHER_UID}`, host: HOST, name: 'Dương Văn Hai', years: '1915–1971', family: 'Họ Hai' } }); }
      if (p === '/api/fed/links') { bodies.push(JSON.parse(req.postData() || '{}')); return json({ ok: true, id: 12, status: 'pending', host: HOST, sent: true }, 201); }
      return json({ ok: true });
    }
    if (p === '/api/me') return json({ editor: 'Tester', role: 'admin', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: { 'duong': 'admin' } });
    if (p.startsWith('/api/families/')) return json(FAM);
    if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: PERSONS, next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p === '/api/links') return json({ items: links });
    if (p === '/api/suggestions') return json({ items: [], counts: { pending: 0, approved: 0, rejected: 0, withdrawn: 0 } });
    return json({});
  });
  await page.goto(baseUrl + '/#' + hash);
  await page.waitForTimeout(400);
  return { page, ctx, errors };
}

test('the ⋯ menu proposes a link; the pasted address is previewed from the other server; the send shows the toast', { skip }, async () => {
  const browser = await launch();
  try {
    const writes = []; const bodies = [];
    const { page, ctx, errors } = await openAs(browser, 'person/PH', { writes, bodies });
    await page.locator('[data-menu]').first().click();
    await page.locator('.rds-menu [data-act="xfed"]').click();
    const dlg = page.locator('dialog.xlink-sheet[open]');
    await dlg.waitFor({ timeout: 8000 });
    await page.fill('dialog.xlink-sheet input[name=url]', `https://${HOST}/p/${OTHER_UID}`);
    const card = page.locator('dialog.xlink-sheet .fl-card');
    await card.waitFor({ timeout: 8000 });
    const text = await card.innerText();
    assert.match(text, /Dương Văn Hai/, 'the preview shows the other server\'s person');
    assert.match(text, new RegExp(HOST.replace(/\./g, '\\.')), 'and the host');
    assert.equal(await page.locator('dialog.xlink-sheet [data-save]').isDisabled(), false, 'send is enabled after the preview');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'fed-links-propose-390.png'), fullPage: true }); }
    await page.click('dialog.xlink-sheet [data-save]');
    await page.locator('.toast, [role="status"]').filter({ hasText: `Đã gửi đề nghị liên kết tới ${HOST}` }).first().waitFor({ timeout: 8000 });
    assert.ok(writes.includes('POST /api/fed/links/preview'), 'the preview goes to the server');
    assert.ok(writes.includes('POST /api/fed/links'), 'and the proposal too');
    assert.equal(bodies[0].family, 'duong');
    assert.equal(bodies[0].person, 'PH');
    assert.deepEqual(errors, [], 'page errors');
    await ctx.close();
  } finally { await browser.close(); }
});

test('an accepted link from another server shows on the profile as "Cùng một người với <name> (<host>)"', { skip }, async () => {
  const browser = await launch();
  try {
    const { page, ctx, errors } = await openAs(browser, 'person/PH', { links: [ACCEPTED] });
    const line = page.locator('a.xlink').filter({ hasText: 'Cùng một người với' });
    await line.first().waitFor({ timeout: 8000 });
    assert.match(await line.first().innerText(), /Cùng một người với Dương Văn Hai \(gia-pha\.example\.test\)/);
    assert.equal(await line.first().getAttribute('href'), `https://${HOST}/p/${OTHER_UID}`, 'the line goes to the profile over there');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'fed-links-profile-390.png'), fullPage: true });
    assert.deepEqual(errors, [], 'page errors');
    await ctx.close();
  } finally { await browser.close(); }
});
