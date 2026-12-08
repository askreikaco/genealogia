// E2E: the data checks live in Góp ý › Hệ thống (#/<fam>/gop-y?tab=he-thong&loai=…). Mocked API, no database.
// Thêm has no Cần bổ sung / Kiểm tra dữ liệu / Cần bổ sung thông tin row; the Góp ý tabs carry Hệ thống last; each chip
// filters; the old addresses (#/<fam>/verify, #/<fam>/consistency, ?v=bo-sung) land on their chip; Bỏ qua moves a row
// to the hidden list and back; Sửa opens the form; a guest and a member see only their kinds.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/data-checks-hub.test.js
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

const NAMES = ['Dương Văn Tổ', 'Dương Thị Hai', 'Dương Văn Ba', 'Dương Quang Tư', 'Dương Thị Năm', 'Dương Văn Sáu', 'Dương Đức Bảy', 'Dương Thị Tám', 'Dương Văn Chín', 'Dương Thị Mười', 'Dương Văn Lân', 'Dương Thị Hoa', 'Dương Quốc Đống', 'Dương Thị Lan'];
const PERSONS = NAMES.map((name, i) => ({ id: 'P' + (i + 1), deleted: false, v: 1, data: { name, sex: i % 2 ? 'f' : 'm', gen: 1 + (i % 4), order: i + 1, verify: i >= 8 ? ['Cần ghi năm sinh', 'Thiếu tên', 'Thiếu thông tin'][i % 3] : '' } }));
const FAM = { id: 'duong', slug: 'duong', short_uid: '0123abcd1234', name: 'Họ Dương', han: '楊', visibility: 'public', place: 'Phú Mỹ', people: 14, generations: 4, living_visibility: 'private', allow_mirrors: true };
const ISSUES0 = [
  ...[1, 2, 3, 4].map((i) => ({ rule: 'born_after_father_death', severity: 'error', personIds: ['P' + i], detail: [`Sinh ${1950 + i} sau khi cha mất 1948`] })),
  ...[5, 6, 7].map((i) => ({ rule: 'possible_duplicate', severity: 'warn', personIds: ['P' + i, 'P' + (i + 6)], detail: ['cùng tên, cùng cha'] })),
  ...[8, 9].map((i) => ({ rule: 'missing_sex', severity: 'warn', personIds: ['P' + i], detail: ['Chưa có giới tính'] })),
  ...[10, 11, 12].map((i) => ({ rule: 'verify_note', severity: 'warn', personIds: ['P' + i], detail: ['Cần ghi năm sinh'] })),
];
const NEEDS = [
  { id: 'P9', name: 'Dương Văn Chín', sex: 'm', gen: 3, need: ['born'], est: null },
  { id: 'P10', name: 'Dương Thị Mười', sex: 'f', gen: 3, need: ['born', 'died'], est: null },
  { id: 'P11', name: 'Dương Văn Lân', sex: 'm', gen: 4, need: ['born'], est: null },
  { id: 'P12', name: 'Dương Thị Hoa', sex: 'f', gen: 4, need: ['died'], est: null },
  { id: 'P13', name: 'Dương Quốc Đống', sex: 'm', gen: 2, need: ['born'], est: null },
  { id: 'P14', name: 'Dương Thị Lan', sex: 'f', gen: 2, need: ['born', 'died'], est: null },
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

// role: the account's role in duong ('owner' | 'member' | 'guest'). The mock keeps the ignore state across calls.
async function open(browser, { role = 'owner', hash = '#/duong/more', width = 390 }) {
  const ctx = await newCtx(browser, { serviceWorkers: 'block', viewport: { width, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = []; const calls = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  const st = { issues: ISSUES0.map((i) => ({ ...i })), ignored: [] };
  const roles = role === 'guest' ? {} : { duong: role };
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') calls.push({ method: req.method(), path: p, body: req.postData() || '' });
    if (p === '/api/me') return json({ editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles });
    if (p === '/api/families') return json({ items: [{ ...FAM, my_role: roles.duong || null }] });
    if (p.startsWith('/api/families/')) return json({ ...FAM, my_role: roles.duong || null });
    if (p === '/api/persons') return json({ items: PERSONS, next_since: PERSONS.length });
    if (p === '/api/trees/duong/consistency') {
      calls.push({ method: 'GET', path: p });
      if (role !== 'owner') return json({ error: 'Không có quyền.' }, 403);
      return json({ issues: st.issues, ignored: st.ignored });
    }
    if (p === '/api/trees/duong/consistency/ignore') {
      const b = JSON.parse(req.postData() || '{}');
      const hit = (arr) => arr.findIndex((i) => i.rule === b.rule && i.personIds.join(',') === b.person_ids.join(','));
      if (req.method() === 'POST') { const k = hit(st.issues); if (k >= 0) st.ignored.push(...st.issues.splice(k, 1)); }
      else { const k = hit(st.ignored); if (k >= 0) st.issues.push(...st.ignored.splice(k, 1)); }
      return json({ ok: true });
    }
    if (p === '/api/trees/duong/needs') { calls.push({ method: 'GET', path: p }); if (role === 'guest') return json({ error: 'Chỉ thành viên trong họ xem được mục này.' }, 403); return json({ rows: NEEDS }); }
    if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
    if (p === '/api/me/prefs') return json({ prefs: { follows_families: ['duong'] } });
    return json({});
  });
  await page.goto(base + '/' + hash.replace(/^#?\/?/, '#/'));
  await page.waitForLoadState('domcontentloaded');
  return { ctx, page, errors, calls };
}
const launch = () => chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const hubRows = (page) => page.locator('#syslist .calm');
const chip = (page, label) => page.locator('#syslist .chips a.chip', { hasText: label });
const hashOf = (page) => page.evaluate(() => location.hash);

test('Thêm: no Cần bổ sung, Kiểm tra dữ liệu or Cần bổ sung thông tin row; Bản đồ, Thống kê and Tải về stay', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner', hash: '#/duong/more' });
    await s.page.waitForSelector('main .calm', { timeout: 15000 });
    const names = await s.page.locator('main .calm-n').allTextContents();
    for (const gone of ['Cần bổ sung', 'Kiểm tra dữ liệu', 'Cần bổ sung thông tin']) assert.ok(!names.some((n) => n.trim() === gone), `no row "${gone}"`);
    for (const kept of ['Bản đồ', 'Thống kê', 'Tải về']) assert.ok(names.some((n) => n.trim() === kept), `row "${kept}"`);
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('Góp ý: the Hệ thống tab comes last; the owner sees all chips; each chip filters; the count is shown', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner', hash: '#/duong/gop-y?tab=he-thong' });
    await s.page.waitForSelector('#syslist .calm', { timeout: 15000 });
    const tabs = (await s.page.locator('.gopy-tabs .ptab').allTextContents()).map((t) => t.trim().replace(/\s*\(\d+\)$/, ''));
    assert.deepStrictEqual(tabs, ['Cần duyệt', 'Của tôi', 'Hệ thống']);
    assert.deepStrictEqual((await s.page.locator('#syslist .chips a.chip').allTextContents()).map((t) => t.trim().replace(/\s*\d+$/, '')), ['Tất cả', 'Mâu thuẫn', 'Còn thiếu', 'Cần xác minh']);
    assert.equal(await hubRows(s.page).count(), 21, 'all kinds: 9 rule issues, 6 missing years, 6 verify notes');
    await chip(s.page, 'Mâu thuẫn').click();
    await s.page.waitForFunction(() => location.hash.includes('loai=mau-thuan'));
    await s.page.waitForFunction(() => document.querySelectorAll('#syslist .calm').length === 9);
    assert.equal(await hubRows(s.page).count(), 9);
    await chip(s.page, 'Còn thiếu').click();
    await s.page.waitForFunction(() => location.hash.includes('loai=con-thieu'));
    await s.page.waitForFunction(() => document.querySelectorAll('#syslist .calm').length === 6);
    await chip(s.page, 'Cần xác minh').click();
    await s.page.waitForFunction(() => location.hash.includes('loai=xac-minh'));
    await s.page.waitForFunction(() => document.querySelectorAll('#syslist .calm').length === 6);
    assert.equal(await s.page.locator('#syslist .chips a.chip.on').count(), 1);
    // search: the name or the detail text narrows every chip; the chip counts follow the rows
    await s.page.goto(base + '/#/duong/gop-y?tab=he-thong');
    await s.page.waitForSelector('#syslist #sq', { timeout: 15000 });
    await s.page.fill('#sq', 'Tổ');
    await s.page.waitForFunction(() => document.querySelectorAll('#sysrows .calm').length === 1, null, { timeout: 5000 });
    assert.equal(await s.page.locator('#sysrows .calm').count(), 1, 'the search keeps one row');
    assert.equal((await s.page.locator('#syschips a.chip').first().innerText()).replace(/\D/g, ''), '1', 'the chip count follows the search');
    await s.page.fill('#sq', 'Chưa có giới tính');
    await s.page.waitForFunction(() => document.querySelectorAll('#sysrows .calm').length === 2, null, { timeout: 5000 });
    assert.equal(await s.page.locator('#sysrows .calm').count(), 2, 'the detail text is searched too');
    await s.page.fill('#sq', '');
    await s.page.waitForFunction(() => document.querySelectorAll('#sysrows .calm').length === 21, null, { timeout: 5000 });
    const allCount = await s.page.locator('#sysrows .calm').count();
    await s.page.evaluate(() => { const x = document.querySelector('#sgenp'); x.value = '3'; x.dispatchEvent(new Event('change', { bubbles: true })); });
    await s.page.waitForFunction((n) => document.querySelectorAll('#sysrows .calm').length < n, allCount, { timeout: 5000 });
    assert.ok((await s.page.locator('#sysrows .calm').count()) < allCount, 'the generation filter narrows the rows');
    assert.equal(await s.page.locator('#sq').count(), 1, 'the search field is still there after a filter');
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('old addresses land on their chip: #/duong/verify, #/duong/consistency, #/duong/consistency?v=bo-sung, #/tat-ca/verify', { skip }, async () => {
  const b = await launch();
  try {
    const cases = [
      ['#/duong/verify', /gop-y\?tab=he-thong&loai=xac-minh$/, 'Cần xác minh'],
      ['#/duong/consistency', /gop-y\?tab=he-thong&loai=mau-thuan$/, 'Mâu thuẫn'],
      ['#/duong/consistency?v=bo-sung', /gop-y\?tab=he-thong&loai=con-thieu$/, 'Còn thiếu'],
      ['#/tat-ca/verify', /tat-ca\/gop-y\?tab=he-thong&loai=xac-minh$/, 'Cần xác minh'],
    ];
    for (const [hash, want, on] of cases) {
      const s = await open(b, { role: 'owner', hash });
      await s.page.waitForFunction((re) => new RegExp(re).test(location.hash), want.source, { timeout: 15000 });
      assert.match(await hashOf(s.page), want, hash);
      await s.page.waitForSelector('#syslist .chips a.chip.on');
      assert.match(await s.page.locator('#syslist .chips a.chip.on').innerText(), new RegExp(on), `${hash}: chip ${on} is on`);
      await s.ctx.close();
    }
  } finally { await b.close(); }
});

test('Bỏ qua hides an issue (POST) and brings it back (DELETE); Sửa opens the form for a missing year', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, { role: 'owner', hash: '#/duong/gop-y?tab=he-thong&loai=mau-thuan' });
    await s.page.waitForSelector('#syslist [data-sys="skip"]', { timeout: 15000 });
    const before = await hubRows(s.page).count();
    await s.page.locator('#syslist [data-sys="skip"]').first().click();
    await s.page.waitForFunction((n) => document.querySelectorAll('#syslist .calm').length === n - 1, before);
    const post = s.calls.find((c) => c.method === 'POST' && /consistency\/ignore/.test(c.path));
    assert.ok(post, 'a POST to the ignore endpoint');
    assert.match(post.path, /\/api\/trees\/duong\/consistency\/ignore$/);
    await s.page.locator('[data-sys="toggle"]').click();
    await s.page.waitForSelector('[data-sys="restore"]');
    await s.page.locator('[data-sys="restore"]').first().click();
    await s.page.waitForFunction((n) => document.querySelectorAll('#syslist .calm').length === n, before);
    assert.ok(s.calls.some((c) => c.method === 'DELETE' && /consistency\/ignore/.test(c.path)), 'a DELETE restores it');

    await s.page.goto(base + '/#/duong/gop-y?tab=he-thong&loai=con-thieu');
    await s.page.waitForSelector('#syslist [data-sys="fix"]', { timeout: 15000 });
    await s.page.locator('#syslist [data-sys="fix"]').first().click();
    await s.page.waitForSelector('#fpform', { timeout: 15000 });
    assert.equal(await s.page.locator('#fpform').count(), 1, 'the form opens for that person');
    assert.deepStrictEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('permissions: a guest sees only Cần xác minh (no consistency or needs call); a member sees Còn thiếu, not Mâu thuẫn', { skip }, async () => {
  const b = await launch();
  try {
    const g = await open(b, { role: 'guest', hash: '#/duong/gop-y?tab=he-thong' });
    await g.page.waitForSelector('#syslist .calm', { timeout: 15000 });
    const gChips = (await g.page.locator('#syslist .chips a.chip').allTextContents()).map((t) => t.trim().replace(/\s*\d+$/, ''));
    assert.deepStrictEqual(gChips, ['Tất cả', 'Cần xác minh']);
    assert.equal(g.calls.filter((c) => /consistency|needs/.test(c.path)).length, 0, 'no consistency or needs request for a guest');
    await g.ctx.close();

    const m = await open(b, { role: 'member', hash: '#/duong/gop-y?tab=he-thong' });
    await m.page.waitForSelector('#syslist .calm', { timeout: 15000 });
    const mChips = (await m.page.locator('#syslist .chips a.chip').allTextContents()).map((t) => t.trim().replace(/\s*\d+$/, ''));
    assert.deepStrictEqual(mChips, ['Tất cả', 'Còn thiếu', 'Cần xác minh']);
    assert.equal(m.calls.filter((c) => /consistency/.test(c.path)).length, 0, 'no review request for a member');
    await m.ctx.close();
  } finally { await b.close(); }
});
