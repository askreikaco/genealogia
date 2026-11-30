// App 2b: a family on its own domain, in Cài đặt dòng họ. Mocked /api, no database. A manager sets the domain and sees the exact
// TXT record to add (the token is shown to managers only); "Kiểm tra" asks the server and shows the answer; a member sees neither.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/family-domain.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');

const TOKEN = '5f0c2a9e7b1d4c3a8e6f0b2d9a4c7e1f';
const fams = (domain, verifiedAt) => ({
  duong: { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public', place: 'Phú Mỹ', people: 6, generations: 4,
    branch_gen: null, branch_order: null, short_name: null, origin_place: null, founder_person_id: null, living_visibility: 'private',
    custom_domain: domain, domain_token: domain ? TOKEN : undefined, domain_verified_at: verifiedAt || null },
});

let base; let web;
test.before(async () => { if (skip) return; web = await startWeb(); base = web.base; });
test.after(() => { web?.srv?.close(); });

async function open(browser, { role, domain = null, verifiedAt = null, FAMS = null, log }) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  const state = { FAMS: FAMS || fams(domain, verifiedAt) };
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const roles = { duong: role };
    if (p === '/api/me') return json({ editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles });
    if (p === '/api/families') return json({ items: Object.values(state.FAMS).map((f) => ({ ...f, my_role: roles[f.id] || null })) });
    if (p.startsWith('/api/families/')) {
      const parts = p.split('/'); const f = state.FAMS[decodeURIComponent(parts[3])];
      if (!f) return json({ error: 'Không tìm thấy dòng họ.' }, 404);
      const view = (x) => { const v = { ...x, my_role: roles[x.id] || null }; if (!['owner', 'admin'].includes(v.my_role)) delete v.domain_token; return v; };
      if (req.method() === 'PATCH') {
        const b = JSON.parse(req.postData() || '{}'); log.patches.push(b);
        if ('custom_domain' in b) {
          // the server's rule in short: lowercase, no scheme, no path
          const d = String(b.custom_domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '') || null;
          if (d !== (f.custom_domain || null)) { f.custom_domain = d; f.domain_token = d ? TOKEN : undefined; f.domain_verified_at = null; }
        }
        return json({ ok: true, family: view(f) });
      }
      if (req.method() === 'POST' && parts[4] === 'domain') {
        const mode = state.verifyMode || 'ok';
        const verified = mode === 'ok';
        f.domain_verified_at = verified ? '2026-11-29T03:00:00.000Z' : null;
        log.verifies.push(mode);
        return json({ ok: true, verified, reason: verified ? 'ok' : 'mismatch', family: view(f) });
      }
      return json(view(f));
    }
    if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
    if (p === '/api/me/prefs') return json({ prefs: { follows_families: Object.keys(state.FAMS) } });
    return json({});
  });
  await page.goto(base + '/#/duong/cai-dat-dong-ho?tab=nang-cao');
  await page.waitForSelector('#fdom', { timeout: 20000 });
  return { ctx, page, errors, state };
}
const launchB = () => launch();

test('manager: the form, the exact TXT record (name and value) and the guidance show; the card fits 390 wide', { skip }, async () => {
  const b = await launchB();
  try {
    const log = { patches: [], verifies: [] };
    const s = await open(b, { role: 'owner', log });
    assert.equal(await s.page.isVisible('#fdom input[name=domain]'), true);
    await s.page.fill('#fdom input[name=domain]', 'https://GiaPhaDoan.vn/');
    await s.page.click('#fdom button:not([type=button])');
    await s.page.waitForSelector('#dom-check');
    assert.deepEqual(log.patches.at(-1), { custom_domain: 'https://GiaPhaDoan.vn/' });
    const rec = await s.page.textContent('.dom-rec');
    assert.match(rec, /_giapha\.giaphadoan\.vn/, 'the record name is the domain, as the server stored it');
    assert.match(rec, /giapha-verify=5f0c2a9e7b1d4c3a8e6f0b2d9a4c7e1f/, 'the record value carries the token');
    assert.match(rec, /trỏ tên miền về máy chủ đang chạy Gia Phả/i);
    assert.match(rec, /Gia Phả không hứa sẽ tự cấp HTTPS/);
    assert.match(await s.page.textContent('#dom-status'), /Chưa xác minh/);
    const overflow = await s.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, 'no horizontal page scroll at 390');
    await s.page.waitForTimeout(3500); // the save toast leaves the card before the picture
    if (SHOTS) await s.page.locator('#fdom').screenshot({ path: path.join(SHOTS, 'domain-settings-390-light.png') });
    assert.deepEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('manager: Kiểm tra asks the server; a wrong record says so and the status stays unverified', { skip }, async () => {
  const b = await launchB();
  try {
    const log = { patches: [], verifies: [] };
    const s = await open(b, { role: 'admin', domain: 'giaphadoan.vn', log });
    s.state.verifyMode = 'bad';
    await s.page.click('#dom-check');
    await s.page.waitForFunction(() => /Chưa thấy bản ghi khớp/.test(document.body.innerText));
    assert.deepEqual(log.verifies, ['bad']);
    assert.match(await s.page.textContent('#dom-status'), /Chưa xác minh/);
    s.state.verifyMode = 'ok';
    await s.page.click('#dom-check');
    await s.page.waitForFunction(() => /Đã thấy bản ghi/.test(document.body.innerText));
    await s.page.waitForFunction(() => /Đã xác minh lúc/.test(document.querySelector('#dom-status')?.textContent || ''));
    assert.deepEqual(log.verifies, ['bad', 'ok']);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('member: no form, no token, no record; the domain and its state show as text', { skip }, async () => {
  const b = await launchB();
  try {
    const log = { patches: [], verifies: [] };
    const s = await open(b, { role: 'member', domain: 'giaphadoan.vn', verifiedAt: '2026-11-29T03:00:00.000Z', log });
    assert.equal(await s.page.locator('#fdomain').count(), 0);
    assert.equal(await s.page.locator('.dom-rec').count(), 0);
    const card = await s.page.textContent('#fdom');
    assert.match(card, /giaphadoan\.vn/);
    assert.match(card, /Chỉ Chủ họ và Người quản lý đổi được/);
    assert.doesNotMatch(card, /giapha-verify/);
    await s.ctx.close();
  } finally { await b.close(); }
});
