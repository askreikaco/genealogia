// E2E: Cài đặt dòng họ is one page with four tabs (Thông tin · Quyền riêng tư · Thành viên · Nâng cao), the open tab in the
// address (?tab=…). Admin: every tab renders its own cards, ?tab= opens the right one, a visibility change saves through the same
// PATCH as before, members list counts by role. Member: read-only content and no danger action in Nâng cao. 390 px: the tab row
// scrolls, the page does not. Mocked /api, no database.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/family-settings-tabs.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const newCtx = require('./_pledge'); // the Honor Code pledge is agreed on the device, as in the app
let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;
const WEB = path.join(__dirname, '..', '..', 'web');
const SHOTS = process.env.GP_SHOT_DIR || '';
const TABS = ['Thông tin', 'Quyền riêng tư', 'Thành viên', 'Nâng cao'];

const fams = () => ({
  duong: { id: 'duong', slug: 'duong', short_uid: '0123abcd1234', name: 'Họ Dương', han: '楊', visibility: 'public', place: 'Phú Mỹ', people: 1, generations: 1, branch_gen: null, branch_order: null, short_name: null, origin_place: null, founder_person_id: null, living_visibility: 'private', allow_mirrors: true },
});
const PERSONS = [{ id: 'R', deleted: false, v: 1, data: { name: 'Dương Văn Tổ', sex: 'm', gen: 1, order: 1 } }];
const MEMBERS = [
  { id: 1, role: 'owner', status: 'active', name: 'Chủ', email: 'o@test.local' },
  { id: 2, role: 'admin', status: 'active', name: 'Quản', email: 'a@test.local' },
  { id: 3, role: 'member', status: 'active', name: 'Thành', email: 'm@test.local' },
  { id: 4, role: 'member', status: 'pending', name: 'Chờ', email: 'p@test.local' },
];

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

// One page of the settings for a role ('owner' | 'admin' | 'member'). Records every /api write in calls.
async function open(browser, { role = 'owner', hash = '#/duong/cai-dat-dong-ho', width = 390, height = 844 }) {
  const ctx = await newCtx(browser, { serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = []; const calls = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  const FAMS = fams(); const roles = { duong: role };
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') calls.push({ method: req.method(), path: p + u.search, body: req.postData() || '' });
    if (p === '/api/me') return json({ editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles });
    if (p === '/api/families') return json({ items: Object.values(FAMS).map((f) => ({ ...f, my_role: roles[f.id] || null })) });
    if (p.startsWith('/api/families/')) {
      const f = FAMS[decodeURIComponent(p.split('/')[3])];
      if (!f) return json({ error: 'Không tìm thấy dòng họ.' }, 404);
      if (req.method() === 'PATCH') {
        const b = JSON.parse(req.postData() || '{}');
        for (const k of Object.keys(b)) f[k] = b[k];
        return json({ ok: true, family: { ...f, my_role: roles[f.id] || null } });
      }
      return json({ ...f, my_role: roles[f.id] || null });
    }
    if (p === '/api/members') {
      if (role !== 'owner' && role !== 'admin') return json({ error: 'Không có quyền.' }, 403);
      return json({ items: MEMBERS.map((m) => ({ ...m, family_id: 'duong' })), counts: { pending: 1 } });
    }
    if (p === '/api/persons') {
      const since = Number(u.searchParams.get('since'));
      if (since !== 0) return json({ items: [], next_since: since });
      return json({ items: PERSONS, next_since: PERSONS.length });
    }
    if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
    if (p === '/api/me/prefs') return json({ prefs: { follows_families: Object.keys(FAMS) } });
    return json({});
  });
  await page.goto(base + '/' + hash.replace(/^#?\/?/, '#/'));
  await page.waitForSelector('.ptabs', { timeout: 20000 });
  return { ctx, page, errors, FAMS, calls };
}
const launch = () => chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const activeTab = (page) => page.locator('.ptabs .ptab.on').textContent();

test('admin: four tabs in order; Thông tin is the default; ?tab= opens the right one; a tab click moves the address', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner' });
    assert.deepEqual((await s.page.locator('.ptabs .ptab').allTextContents()).map((t) => t.trim()), TABS);
    assert.equal((await activeTab(s.page)).trim(), 'Thông tin');
    assert.equal(await s.page.locator('#fclan').count(), 1, 'the clan form is on Thông tin');
    assert.equal(await s.page.locator('input[name=vis]').count(), 0, 'Ai thấy is not on Thông tin');

    await s.page.locator('.ptab', { hasText: 'Quyền riêng tư' }).click();
    await s.page.waitForFunction(() => location.hash.includes('tab=rieng-tu'));
    await s.page.waitForFunction(() => document.querySelector('.ptabs .ptab.on')?.textContent.trim() === 'Quyền riêng tư');
    assert.equal((await activeTab(s.page)).trim(), 'Quyền riêng tư');
    assert.equal(await s.page.locator('input[name=vis]').count(), 3);
    assert.equal(await s.page.locator('#fclan').count(), 0, 'the clan form is not on Quyền riêng tư');

    await s.page.locator('.ptab', { hasText: 'Thành viên' }).click();
    await s.page.waitForFunction(() => location.hash.includes('tab=thanh-vien'));
    await s.page.waitForFunction(() => /Đang hoạt động/.test(document.querySelector('#fset-mem')?.textContent || ''));
    assert.equal(await s.page.locator('#ptrule').count(), 1, 'the posters rule is on Thành viên');

    await s.page.goto(base + '/#/duong/cai-dat-dong-ho?tab=nang-cao');
    await s.page.waitForSelector('#setdef');
    await s.page.waitForFunction(() => document.querySelector('.ptabs .ptab.on')?.textContent.trim() === 'Nâng cao');
    assert.equal((await activeTab(s.page)).trim(), 'Nâng cao');
    assert.equal(await s.page.locator('#gx-import').count(), 1, 'GEDCOM import is on Nâng cao');
    assert.equal(await s.page.locator('input[name=vis]').count(), 0);

    await s.page.goto(base + '/#/duong/cai-dat-dong-ho?tab=khong-co');
    await s.page.waitForSelector('#fclan');
    assert.equal((await activeTab(s.page)).trim(), 'Thông tin', 'an unknown tab falls back to Thông tin');
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('admin: a visibility change on Quyền riêng tư saves through the same PATCH /api/families/duong as before', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner', hash: '#/duong/cai-dat-dong-ho?tab=rieng-tu' });
    await s.page.waitForSelector('input[name=vis][value=link]');
    await s.page.check('input[name=vis][value=link]');
    await s.page.waitForFunction(() => /Đã lưu quyền xem/.test(document.body.innerText));
    const put = s.calls.filter((c) => c.method === 'PATCH');
    assert.equal(put.length, 1);
    assert.equal(put[0].path, '/api/families/duong');
    assert.deepEqual(JSON.parse(put[0].body), { visibility: 'link' });
    assert.equal(s.FAMS.duong.visibility, 'link');
    assert.equal(await s.page.locator('.ptab.on').textContent().then((t) => t.trim()), 'Quyền riêng tư', 'the page stays on its tab after the save');
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('admin: the members tab counts active members by role; pending is shown apart', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'admin', hash: '#/duong/cai-dat-dong-ho?tab=thanh-vien' });
    // the text is read in the same step as the predicate that finds the counts, so a later re-render cannot change it
    const t = await (await s.page.waitForFunction(() => {
      const x = document.querySelector('#fset-mem')?.innerText || '';
      return /Đang hoạt động/.test(x) && !/Đang đếm/.test(x) ? x : false;
    })).jsonValue();
    assert.match(t, /Đang hoạt động\s*3/);
    assert.match(t, /Chờ duyệt\s*1/);
    assert.match(t, /Chủ họ\s*1/);
    assert.match(t, /Người quản lý\s*1/);
    assert.match(t, /Thành viên\s*1/);
    assert.equal(await s.page.locator('a.calm[href="#/t/0123abcd1234/members"]').count(), 1, 'one link to Thành viên & quản trị');
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('member: read-only content on every tab; Nâng cao has no danger action and no admin card', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'member', hash: '#/duong/cai-dat-dong-ho?tab=nang-cao' });
    await s.page.waitForSelector('#setdef');
    assert.equal(await s.page.locator('#fset-panel [data-danger]').count(), 0, 'no danger button on Nâng cao');
    assert.equal(await s.page.locator('#fset-panel .dzone').count(), 0, 'no danger zone on Nâng cao');
    assert.equal(await s.page.locator('#gx-import').count(), 0);
    assert.equal(await s.page.locator('#gx-export').count(), 1, 'a member may still export');
    assert.equal(await s.page.locator('#dom-check').count(), 0, 'no domain check button');

    await s.page.goto(base + '/#/duong/cai-dat-dong-ho?tab=rieng-tu');
    await s.page.waitForSelector('input[name=vis]');
    const disabled = await s.page.locator('input[name=vis]').evaluateAll((els) => els.every((e) => e.disabled));
    assert.equal(disabled, true, 'Ai thấy is read-only');
    assert.equal(await s.page.locator('#mirror-allow').count(), 0, 'no mirror setting for a member');
    assert.equal(await s.page.locator('input[name=lvfam]:not(:disabled)').count(), 0, 'living card read-only');

    await s.page.goto(base + '/#/duong/cai-dat-dong-ho?tab=thanh-vien');
    await s.page.waitForFunction(() => /Chỉ Chủ họ và Người quản lý xem được danh sách/.test(document.querySelector('#fset-panel')?.innerText || ''));
    assert.equal(await s.page.locator('a.calm[href="#/t/0123abcd1234/members"]').count(), 0);
    assert.equal(await s.page.locator('#leave').count(), 1, 'a member may leave, on Thành viên');
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('390 px: the tab row scrolls sideways, every tab is reachable and no tab page overflows', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner', hash: '#/duong/cai-dat-dong-ho' });
    await s.page.waitForSelector('.ptabs');
    for (const hash of ['', '?tab=rieng-tu', '?tab=thanh-vien', '?tab=nang-cao']) {
      await s.page.goto(base + '/#/duong/cai-dat-dong-ho' + hash);
      await s.page.waitForSelector('.ptabs .ptab.on');
      const r = await s.page.evaluate(() => {
        const nav = document.querySelector('.ptabs'); const cs = getComputedStyle(nav);
        const last = nav.querySelector('.ptab:last-child').getBoundingClientRect();
        nav.scrollLeft = nav.scrollWidth;
        const lastAfter = nav.querySelector('.ptab:last-child').getBoundingClientRect();
        return { overflowX: cs.overflowX, navOverflows: nav.scrollWidth > nav.clientWidth, docW: document.documentElement.scrollWidth, vw: window.innerWidth, lastRight: lastAfter.right, lastLeftBefore: last.left };
      });
      assert.ok(['auto', 'scroll'].includes(r.overflowX), `tab row scrolls (${hash || 'default'})`);
      assert.ok(r.docW <= r.vw, `no horizontal page scroll (${hash || 'default'}): ${r.docW} > ${r.vw}`);
      assert.ok(r.lastRight <= 390, `Nâng cao reachable by scrolling (${hash || 'default'})`);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await s.page.screenshot({ path: path.join(SHOTS, `tabs-390${hash.replace(/[?=]/g, '-') || '-thong-tin'}.png`) }); }
    }
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});
