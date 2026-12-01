// E2E: smart flow wave 1 (conv §36 "Smart flow, simple UI"). One primary per Thông tin tab that saves only the cards that changed
// (F01); the three Góp ý addresses are one route with two tabs (M2); the empty Duyệt list names its next step (F17); the toast
// action (F16); the add sheet's step label only with two steps (F13); the follow page's one help line (F20); the tree banner in
// one line with Tìm hiểu (F24); and a global guard: no visible "undefined" or "null" on the main pages (F25 and the rest).
// Mocked /api, no database. Export (F23) and the inactivity line (F25) are covered by minimal-ui, family-package and succession.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/smart-flow-wave1.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const newCtx = require('./_pledge');
let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;
const WEB = path.join(__dirname, '..', '..', 'web');
const SHOTS = process.env.GP_SHOT_DIR || '';

const FAM = () => ({ id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public', place: 'Phú Mỹ', people: 1, generations: 1, branch_gen: null, branch_order: null, short_name: null, origin_place: null, founder_person_id: null, living_visibility: 'private', allow_mirrors: true, origin_surname: 'Lý', origin_visibility: 'members' });
const PERSONS = [{ id: 'R', deleted: false, v: 1, data: { name: 'Dương Văn Tổ', sex: 'm', gen: 1, order: 1 } }];
const SUGGESTIONS = [{ id: 1, person_name: 'Dương Văn Tổ', changes: [{ field: 'born', old: null, new: '1900' }], by_name: 'Khách', status: 'pending', created_at: '2026-11-01T02:00:00Z' }];

let base; let srv;
test.before(async () => {
  if (skip) return;
  srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const pn = u.pathname === '/' ? '/index.html' : u.pathname; const f = path.join(WEB, pn);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv?.close(); });

// One page for a role ('owner' | 'member' | 'guest'). Every non-GET /api call is recorded in calls.
async function open(browser, { role = 'owner', hash = '#/duong/cai-dat-dong-ho', branch = false, suggestions = SUGGESTIONS }) {
  const ctx = await newCtx(browser, { serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = []; const calls = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  const fam = FAM(); const roles = role === 'guest' ? {} : { duong: role };
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') calls.push({ method: req.method(), path: p, body: JSON.parse(req.postData() || '{}') });
    if (p === '/api/me') return json(role === 'guest' ? { editor: null, role: null, status: null, person_id: null, email: null, name: null, google: false, roles: {} } : { editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles });
    if (p === '/api/families') return json({ items: [{ ...fam, my_role: roles.duong || null }] });
    if (p === '/api/families/duong') {
      if (req.method() === 'PATCH') { const b = JSON.parse(req.postData() || '{}'); Object.assign(fam, b); return json({ ok: true, family: { ...fam, my_role: roles.duong || null } }); }
      return json({ ...fam, my_role: roles.duong || null });
    }
    if (p.startsWith('/api/branch-trees/')) return json(branch ? { branch: { id: 'B1', name: 'Nhánh Dương Văn Tổ' }, root: { id: 'R', name: 'Dương Văn Tổ' }, home: null, can_manage: false } : { branch: null });
    if (p === '/api/members') return json({ items: [{ id: 1, role: 'owner', status: 'active', name: 'Chủ', email: 'o@test.local', family_id: 'duong' }], counts: { pending: 0 } });
    if (p === '/api/persons') { const since = Number(u.searchParams.get('since')); return json(since !== 0 ? { items: [], next_since: since } : { items: PERSONS, next_since: PERSONS.length }); }
    if (p.startsWith('/api/suggestions')) return json({ items: role === 'member' || role === 'guest' ? [] : suggestions, counts: { pending: suggestions.length } });
    if (p === '/api/me/prefs') return json({ prefs: { follows_families: ['duong'] } });
    return json({});
  });
  await page.goto(base + '/' + hash.replace(/^#?\/?/, '#/'));
  await page.waitForFunction(() => (document.querySelector('#main')?.innerText || '').trim().length > 0, null, { timeout: 20000 });
  return { ctx, page, errors, calls };
}
const launch = () => chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name), fullPage: true }); };

test('Thông tin: one Lưu for the tab, off until something changes, and a save sends only the changed cards', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner' });
    await s.page.waitForSelector('#fset-save', { state: 'attached', timeout: 20000 });
    const save = s.page.locator('#fset-save');
    assert.equal(await s.page.locator('#fset-bar .btn:not(.gh)').count(), 1, 'one primary in the sticky bar');
    assert.equal(await s.page.locator('#fset-info .fp-bar').count(), 1, 'the shared sticky action bar (.fp-bar)');
    assert.equal(await save.innerText(), 'Lưu');
    assert.equal(await s.page.locator('#fset-bar').isHidden(), true, 'hidden until a card changes');
    await s.page.fill('#fclan [name=origin_place]', 'Tân Lập');
    assert.equal(await s.page.locator('#fset-bar').isVisible(), true, 'shown once the Chi card changed');
    await save.click();
    await s.page.waitForFunction(() => /Đã lưu/.test(document.querySelector('.toast, .rds-toast')?.textContent || ''));
    const patches = s.calls.filter((c) => c.method === 'PATCH');
    assert.equal(patches.length, 1, 'only the changed card is saved');
    assert.ok('origin_place' in patches[0].body && !('name' in patches[0].body) && !('origin_surname' in patches[0].body), 'the Chi card alone');
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('Thông tin: Hủy drops the unsaved edits and hides the bar', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner' });
    await s.page.waitForSelector('#fset-save', { state: 'attached', timeout: 20000 });
    await s.page.fill('#finfo [name=name]', 'Tên tạm');
    assert.equal(await s.page.locator('#fset-bar').isVisible(), true);
    await s.page.click('#fset-cancel');
    await s.page.waitForSelector('#fset-bar', { state: 'attached' });
    assert.equal(await s.page.inputValue('#finfo [name=name]'), 'Họ Dương', 'the drawn value is back');
    assert.equal(await s.page.locator('#fset-bar').isHidden(), true);
    assert.equal(s.calls.filter((c) => c.method === 'PATCH').length, 0, 'nothing was saved');
    await s.ctx.close();
  } finally { await b.close(); }
});

test('Thông tin: two changed cards make two requests, each card its own, and one toast', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner' });
    await s.page.waitForSelector('#fset-save', { state: 'attached', timeout: 20000 });
    await s.page.fill('#finfo [name=name]', 'Họ Dương (mới)');
    await s.page.fill('#origin-form [name=origin_surname]', 'Lý Gia');
    await s.page.click('#fset-save');
    await s.page.waitForFunction(() => /Đã lưu/.test(document.querySelector('.toast, .rds-toast')?.textContent || ''));
    const patches = s.calls.filter((c) => c.method === 'PATCH');
    assert.equal(patches.length, 2);
    assert.ok('name' in patches[0].body && !('origin_surname' in patches[0].body), 'the Thông tin card first');
    assert.ok('origin_surname' in patches[1].body && !('name' in patches[1].body), 'the Họ gốc card second');
    await s.ctx.close();
  } finally { await b.close(); }
});

test('Góp ý: one route with two tabs; #mine and #review open their tab; a member gets Của tôi only', { skip }, async () => {
  const b = await launch();
  try {
    const owner = await open(b, { role: 'owner', hash: '#/duong/review' });
    await owner.page.waitForURL(/gop-y\?tab=review$/);
    assert.equal((await owner.page.locator('.gopy-tabs [role=tab]').nth(0).getAttribute('aria-selected')), 'true');
    await owner.page.goto(base + '/#/duong/mine');
    await owner.page.waitForURL(/gop-y\?tab=mine$/);
    assert.equal(await owner.page.locator('.gopy-tabs [role=tab][aria-selected=true]').innerText(), 'Của tôi');
    await owner.ctx.close();
    const mem = await open(b, { role: 'member', hash: '#/duong/review' });
    await mem.page.waitForURL(/gop-y\?tab=mine$/);
    assert.equal(await mem.page.locator('.gopy-tabs').count(), 0, 'no tabs for a member');
    await mem.ctx.close();
  } finally { await b.close(); }
});

test('Duyệt: an empty list names the next step (ghost button to the people list)', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner', hash: '#/duong/gop-y?tab=review', suggestions: [] });
    await s.page.waitForFunction(() => /Không có góp ý nào/.test(document.querySelector('#rlist')?.innerText || ''));
    await s.page.waitForFunction(() => [...document.querySelectorAll('#rlist a')].some((k) => k.textContent.trim() === 'Xem danh sách người'), null, { timeout: 20000 });
    const next = s.page.locator('#rlist a', { hasText: 'Xem danh sách người' });
    await s.page.waitForTimeout(300);
    assert.equal(await next.count(), 1);
    assert.match(await next.getAttribute('href'), /#\/t\/[^/]+\/list$/);
    assert.match(await next.getAttribute('class'), /rds-btn--ghost/);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('toast with an action: the action button runs its handler and the toast closes', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'guest', hash: '#/duong/list' });
    await s.page.evaluate(async () => {
      const ui = await import('/js/ui.js');
      window.__xem = 0;
      ui.toast('Đã gửi góp ý', { label: 'Xem', onClick: () => { window.__xem += 1; } });
    });
    const act = s.page.locator('.rds-toast__action', { hasText: 'Xem' });
    assert.equal(await act.count(), 1, 'one action button in the toast');
    await act.click();
    assert.equal(await s.page.evaluate(() => window.__xem), 1);
    assert.equal(await s.page.locator('.toast, .rds-toast').isHidden(), true);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('add sheet opened on its own has no "Bước 2/2" label', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner', hash: '#/duong/list' });
    const sub = await s.page.evaluate(async () => {
      const m = await import('/js/addflow.js');
      m.addBasic({ fam: 'duong', title: 'Thêm người', prefill: { name: 'Dương Văn Hai' } });
      return document.querySelector('dialog .rel-head .sub')?.textContent || '';
    });
    assert.equal(sub, 'Thông tin cơ bản', 'one step: no step label');
    assert.ok(!/Bước/.test(sub));
    await s.ctx.close();
  } finally { await b.close(); }
});

test('Theo dõi: one help line; the example is in the address placeholder', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner', hash: '#/duong/theo-doi' });
    assert.equal(await s.page.locator('#follow-addr-help').count(), 0, 'no second help paragraph');
    assert.match(await s.page.locator('#follow-form input[name=address]').getAttribute('placeholder'), /@duong@/);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('tree banner: one line, Tìm hiểu opens the rule', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'member', hash: '#/duong/tree', branch: true });
    await s.page.waitForSelector('.btree-bar', { timeout: 15000 });
    const text = await s.page.locator('.btree-bar p').innerText();
    assert.ok(!/Người và sự kiện ở cây gốc/.test(text), 'the long rule is not in the banner');
    await s.page.click('.btree-bar [data-btree-help]');
    await s.page.waitForSelector('dialog[open]');
    assert.match(await s.page.locator('dialog[open]').innerText(), /Người và sự kiện ở cây gốc/);
    await s.ctx.close();
  } finally { await b.close(); }
});

// The no-"undefined" guard: no visible text on the main pages reads "undefined" or "null" (as a word).
const GUARD_PAGES = ['#/duong/cai-dat-dong-ho', '#/duong/cai-dat-dong-ho?tab=rieng-tu', '#/duong/cai-dat-dong-ho?tab=nang-cao', '#/duong/gop-y?tab=review', '#/duong/gop-y?tab=mine', '#/duong/theo-doi', '#/duong/tree'];
test('no visible "undefined" or "null" text on the main pages', { skip }, async () => {
  const b = await launch();
  try {
    for (const hash of GUARD_PAGES) {
      const s = await open(b, { role: 'owner', hash });
      await s.page.waitForTimeout(400);
      const bad = await s.page.evaluate(() => {
        const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const el = n.parentElement; if (!el || el.closest('script,style,noscript,[hidden]') || !el.offsetParent) continue;
          if (/\b(undefined|null)\b/.test(n.textContent)) out.push(n.textContent.trim().slice(0, 80));
        }
        return out;
      });
      if (SHOTS) await shot(s.page, `guard-${hash.replace(/[^a-z0-9]+/gi, '_')}-390.png`);
      assert.deepStrictEqual(bad, [], `visible "undefined"/"null" on ${hash}`);
      await s.ctx.close();
    }
  } finally { await b.close(); }
});
