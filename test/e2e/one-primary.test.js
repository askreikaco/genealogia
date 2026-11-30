// E2E: one primary button per action group (Carbon / REIKA DS rule: one primary button per view or action group, so no
// screen shows two primary buttons side by side). A primary button is a visible .btn (or .rds-btn) that paints a solid
// fill (computed background alpha > 0) or carries the .primary class; the outlined .ter, the ghost .gh, the danger outline
// .dng-o and links are secondary/tertiary. A danger confirm counts its solid danger button as the primary. Action groups:
// the nearest .acts/.btns/.row/footer/*foot*/*acts* ancestor, and the direct parent. The same pages no-touching visits, plus
// the invite, role, confirm, join, settings tabs and the family-add sheet, at 390 and 1600. Mocked API, no database.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/one-primary.test.js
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
const BTN = '.btn, .rds-btn';
const ACT = '.acts, .btns, .row, footer, .fp-foot, .rel-foot, .dzone-acts, .vc-acts, .gd-act, .lbar, [class*="foot"], [class*="acts"]';

const P = (id, data) => ({ id, deleted: false, v: 1, data: { gen: 1, ...data } });
const PERSONS = [
  P('PR', { name: 'Ông Tổ', sex: 'm', gen: 5, thu: '1', order: 0 }),
  P('PA', { name: 'Dương Văn Cha', sex: 'm', gen: 6, thu: '1', parent: 'PR', order: 1, born: '1925' }),
  P('K1', { name: 'Dương Văn Một', sex: 'm', gen: 7, thu: '1', parent: 'PA', order: 2, born: '1950' }),
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public', place: 'Phú Mỹ', people: 3, generations: 3, branch_gen: null, branch_order: null, short_name: null, origin_place: null, founder_person_id: null, living_visibility: 'private', allow_mirrors: true };
const MEMBERS = [
  { id: 1, role: 'owner', status: 'active', name: 'Chủ', email: 'o@test.local' },
  { id: 2, role: 'admin', status: 'active', name: 'Quản', email: 'a@test.local' },
  { id: 3, role: 'member', status: 'active', name: 'Thành', email: 'm@test.local' },
  { id: 4, role: 'member', status: 'pending', name: 'Chờ', email: 'p@test.local' },
];
// the pages the guard covers (the same as no-touching); tmode picks the tree's Sơ đồ (chart) or Danh sách (list) mode
const CASES = [
  { name: 'tree chart', hash: '#/duong/tree', tmode: 'chart' },
  { name: 'tree list', hash: '#/duong/tree', tmode: 'list' },
  { name: 'profile Thông tin', hash: '#/duong/person/PA' },
  { name: 'profile Dòng đời', hash: '#/duong/person/PA?tab=life' },
  { name: 'profile giỗ, followed', hash: '#/duong/person/PA', gio: true, follow: true },
  { name: 'succession actions (owner)', hash: '#/duong/nguoi-ke-nhiem', succ: true },
  { name: 'góp ý form', hash: '#/duong/sua/PA' },
  { name: 'settings', hash: '#/duong/settings' },
  { name: 'search list', hash: '#/duong/list' },
  { name: 'join page', hash: '#/duong/join', role: 'guest', google: true },
  { name: 'settings Thông tin', hash: '#/duong/cai-dat-dong-ho?tab=thong-tin' },
  { name: 'settings Quyền riêng tư', hash: '#/duong/cai-dat-dong-ho?tab=rieng-tu' },
  { name: 'settings Thành viên', hash: '#/duong/cai-dat-dong-ho?tab=thanh-vien' },
  { name: 'settings Nâng cao', hash: '#/duong/cai-dat-dong-ho?tab=nang-cao' },
  // dialogs and sheets, opened from the page above with a click
  { name: 'invite dialog', hash: '#/duong/members', open: '#minv', dialog: true },
  { name: 'role dialog', hash: '#/duong/members', open: '[data-mmenu="3"]', menuItem: 'Đổi vai trò', dialog: true },
  { name: 'confirm (danger) dialog', hash: '#/duong/members', open: '[data-mmenu="3"]', menuItem: 'Gỡ khỏi họ', dialog: true },
  { name: 'family add sheet', hash: '#/tat-ca/tree', open: '[data-addfam]', dialog: true },
];
const WIDTHS = [{ width: 1600, height: 900 }, { width: 390, height: 844 }];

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

// Runs in the page: every group of visible buttons with two or more solid (primary) buttons.
function findMultiPrimary({ BTN, ACT }) {
  const visible = (el) => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const solid = (el) => {
    if (el.classList.contains('primary')) return true;
    if (el.classList.contains('ter') || el.classList.contains('gh') || el.classList.contains('dng-o') || el.classList.contains('linkbtn')) return false;
    const m = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/); if (!m) return false;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); const a = p.length === 4 ? p[3] : 1;
    return a > 0.01;
  };
  const label = (el) => (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  const sel = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${[...el.classList].slice(0, 3).map((c) => '.' + c).join('')}`;
  const btns = [...document.querySelectorAll(BTN)].filter((el) => !el.closest('table, svg, dialog:not([open])') && visible(el));
  const groups = new Map();
  for (const b of btns) {
    const keys = [b.parentElement, b.closest(ACT)].filter(Boolean);
    for (const k of new Set(keys)) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); }
  }
  const out = [];
  for (const [container, list] of groups) {
    if (list.length < 2) continue;
    // an icon-only button in an action row: square, the same height as its text siblings (±1 px), and a visible border
    const texts = list.filter((b) => !(b.textContent.trim() === '' && b.querySelector('svg')));
    for (const b of list) {
      if (b.textContent.trim() !== '' || !b.querySelector('svg')) continue;
      const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
      const bordered = parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== 'none';
      const sibH = texts.map((t) => t.getBoundingClientRect().height);
      const sameH = sibH.length > 0 && sibH.every((h) => Math.abs(h - r.height) <= 1);
      const square = Math.abs(r.width - r.height) <= 1;
      if (!sameH || !square || !bordered) out.push(`${sel(container)} icon button "${b.getAttribute('aria-label') || ''}" is ${Math.round(r.width)}x${Math.round(r.height)} px (siblings ${sibH.map(Math.round).join(',') || 'none'} px tall), border ${bordered ? 'yes' : 'no'}: need square, height = siblings ±1 px, visible border`);
    }
    const prim = list.filter(solid);
    if (prim.length >= 2) out.push(`${sel(container)} has ${prim.length} primary: ${prim.map((b) => `${sel(b)} "${label(b)}"`).join(' | ')}`);
    // Carbon order in full-page action rows: the primary is the first button (dialogs and sheets keep their own order)
    else if (prim.length === 1 && list[0] !== prim[0] && !container.closest('dialog')) out.push(`${sel(container)} primary is not first: ${sel(prim[0])} "${label(prim[0])}" after ${sel(list[0])} "${label(list[0])}"`);
  }
  return [...new Set(out)];
}

// Runs in the page: buttons of action rows (two or more buttons in one group) shorter than 44 px. Touch emulation only.
function findShortRowButtons({ BTN, ACT }) {
  const visible = (el) => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const label = (el) => (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  const btns = [...document.querySelectorAll(BTN)].filter((el) => !el.closest('table, svg, dialog:not([open])') && visible(el));
  const groups = new Map();
  for (const b of btns) {
    for (const k of new Set([b.parentElement, b.closest(ACT)].filter(Boolean))) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); }
  }
  const out = new Set();
  for (const [, list] of groups) {
    if (list.length < 2) continue;
    for (const b of list) { const h = b.getBoundingClientRect().height; if (h < 44) out.add(`${b.tagName.toLowerCase()}.${[...b.classList].join('.')} "${label(b)}" is ${Math.round(h)} px tall (touch needs 44)`); }
  }
  return [...out];
}

async function openCase(browser, c, vp, touch = false) {
  const ctx = await newCtx(browser, { serviceWorkers: 'block', viewport: vp, colorScheme: 'light', deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  if (c.tmode) await ctx.addInitScript((m) => { try { localStorage.setItem('gp_tmode', m); } catch (e) {} }, c.tmode);
  if (c.follow) await ctx.addInitScript(() => { try { localStorage.setItem('gp_follow', JSON.stringify(['PA'])); } catch (e) {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  const role = c.role || 'owner';
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (req.method() !== 'GET') return json({ ok: true });
    if (p === '/api/me') return json({ editor: null, role: role === 'guest' ? 'guest' : 'member', status: role === 'guest' ? null : 'active', person_id: null, email: 't@test.local', name: 'Tester', google: !!c.google, roles: role === 'guest' ? {} : { duong: role } });
    if (/\/succession$/.test(p)) return json(c.succ ? { handover: { id: 'h1', kind: 'deceased', stage: 'reported', deadline_at: null }, can_report: false, can_confirm: true, can_cancel: true, can_object: false, can_back: true, can_claim: false, reclaim: null, members: [], settings: {} } : { handover: null });
    if (p === '/api/families') return json({ items: [{ ...FAM, my_role: role === 'guest' ? null : role }] });
    if (p.startsWith('/api/families/')) return json({ ...FAM, my_role: role === 'guest' ? null : role });
    if (p === '/api/members') return json({ items: MEMBERS.map((m) => ({ ...m, family_id: 'duong' })), counts: { pending: 1 } });
    if (p === '/api/persons') {
      const since = Number(u.searchParams.get('since'));
      const items = c.gio ? PERSONS.map((x) => (x.id === 'PA' ? { ...x, data: { ...x.data, gio_lunar: '3/8' } } : x)) : PERSONS;
      return json(since === 0 ? { items, next_since: 1 } : { items: [], next_since: since });
    }
    if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
    return json({});
  });
  await page.goto(base + '/' + c.hash);
  await page.waitForSelector('main', { timeout: 8000 });
  await page.waitForTimeout(400);
  if (c.open) {
    try {
      await page.locator(c.open).first().click({ timeout: 8000 });
      if (c.menuItem) await page.getByText(c.menuItem, { exact: true }).first().click({ timeout: 8000 });
      await page.waitForSelector('dialog[open]', { timeout: 8000 });
    } catch (e) { await ctx.close(); throw new Error(`${c.name} @${vp.width}: could not open (${c.open}): ${e.message.split('\n')[0]}`); }
    await page.waitForTimeout(300);
  }
  return { page, ctx, errors };
}

test('no action group shows two primary buttons (main pages, dialogs and sheets, 390 and 1600)', { skip }, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const offenders = [];
  try {
    for (const vp of WIDTHS) {
      for (const c of CASES) {
        const { page, ctx, errors } = await openCase(browser, c, vp);
        try {
          assert.deepStrictEqual(errors, [], `${c.name} @${vp.width}: page error`);
          const found = await page.evaluate(findMultiPrimary, { BTN, ACT });
          for (const o of found) offenders.push(`[${c.name} @${vp.width}] ${o}`);
          if (SHOTS && vp.width === 390) await page.screenshot({ path: path.join(SHOTS, `one-primary-${c.name.replace(/[^a-z0-9]+/gi, '-')}.png`), scale: 'device' });
        } finally { await ctx.close(); }
      }
    }
  } finally { await browser.close(); }
  assert.strictEqual(offenders.length, 0, `${offenders.length} action groups with 2+ primary buttons or a primary that is not the first button:\n${offenders.slice(0, 80).join('\n')}`);
});

test('touch (hasTouch, isMobile, 390): action-row buttons are at least 44 px tall', { skip }, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const offenders = [];
  try {
    for (const c of CASES) {
      const { page, ctx, errors } = await openCase(browser, c, { width: 390, height: 844 }, true);
      try {
        assert.deepStrictEqual(errors, [], `${c.name} @390 touch: page error`);
        const found = await page.evaluate(findShortRowButtons, { BTN, ACT });
        for (const o of found) offenders.push(`[${c.name} @390 touch] ${o}`);
      } finally { await ctx.close(); }
    }
  } finally { await browser.close(); }
  assert.strictEqual(offenders.length, 0, `${offenders.length} action-row buttons shorter than 44 px on touch:\n${offenders.slice(0, 80).join('\n')}`);
});
