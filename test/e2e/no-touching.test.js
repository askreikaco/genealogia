// E2E: no two visible neighbours that stack or sit side by side touch. On the main pages (tree chart, tree list, person
// Thông tin and Dòng đời, the góp ý form, settings, the search list) at 1600x900 and 390x844, every pair of adjacent
// visible siblings among headings, buttons, inputs/selects, .tag, p and .sub has a gap of at least 8 px side by side
// and at least 12 px stacked (vertical; the layout rule is 16 px, --sp-5). A heading followed by its own .sub (tight
// title pair) is exempt. Table cells, the tree svg and inline text on one line are not checked. Mocked API, no database:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/no-touching.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;
const WEB = path.join(__dirname, '..', '..', 'web');
const MIN_GAP = 8; // side by side
const MIN_STACK_GAP = 12; // stacked (vertical)
const TARGET = 'h1,h2,h3,h4,button,input,select,.tag,p,.sub';

const P = (id, data) => ({ id, deleted: false, v: 1, data: { gen: 1, ...data } });
const PERSONS = [
  P('PR', { name: 'Ông Tổ', sex: 'm', gen: 5, thu: '1', order: 0 }),
  P('PA', { name: 'Dương Văn Cha', sex: 'm', gen: 6, thu: '1', parent: 'PR', order: 1, born: '1925' }),
  P('K1', { name: 'Dương Văn Một', sex: 'm', gen: 7, thu: '1', parent: 'PA', order: 2, born: '1950' }),
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', visibility: 'public' };
// the pages the guard covers; tmode picks the tree's Sơ đồ (chart) or Danh sách (list) mode
const CASES = [
  { name: 'tree chart', hash: '#/duong/tree', tmode: 'chart' },
  { name: 'tree list', hash: '#/duong/tree', tmode: 'list' },
  { name: 'profile Thông tin', hash: '#/duong/person/PA' },
  { name: 'profile Dòng đời', hash: '#/duong/person/PA?tab=life' },
  { name: 'góp ý form', hash: '#/duong/sua/PA' },
  { name: 'settings', hash: '#/duong/settings' },
  { name: 'search list', hash: '#/duong/list' },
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

// Runs in the page: returns every touching pair among the visible targets.
function findTouching({ MIN, STACK, TARGET }) {
  const visible = (el) => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const isTarget = (el) => el.matches(TARGET) && !el.closest('table, svg');
  const sel = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls = [...el.classList].slice(0, 3).map((c) => `.${c}`).join('');
    const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28);
    return `${el.tagName.toLowerCase()}${id}${cls}${txt ? ` "${txt}"` : ''}`;
  };
  const parents = new Set();
  document.querySelectorAll(TARGET).forEach((t) => { if (t.parentElement && !t.closest('table, svg, dialog:not([open])')) parents.add(t.parentElement); });
  const out = [];
  for (const par of parents) {
    if (!visible(par)) continue;
    const kids = [...par.children].filter(visible);
    for (let i = 0; i < kids.length - 1; i++) {
      const a = kids[i]; const b = kids[i + 1];
      if (!isTarget(a) || !isTarget(b)) continue;
      const ca = getComputedStyle(a); const cb = getComputedStyle(b);
      if (ca.display === 'inline' && cb.display === 'inline') continue; // inline text on one line
      const ra = a.getBoundingClientRect(); const rb = b.getBoundingClientRect();
      const sameRow = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 1;
      const kind = sameRow ? 'side' : 'stack';
      // tight title pair: a heading (or .big title) followed by its own subtitle .sub
      if (!sameRow && /^H[1-6]$/.test(a.tagName) && b.classList.contains('sub')) continue;
      // owner 2026-12-01: switcher and back share a 1px seam (top bar group #cbl). Both are 48px-tall bar buttons (WCAG 2.5.8).
      // This exempts exactly that pair in #cbl; nothing else is loosened.
      if (sameRow && par.id === 'cbl' && a.id === 'swbtn' && b.id === 'cbback') continue;
      const gap = sameRow ? Math.max(rb.left - ra.right, ra.left - rb.right) : Math.max(rb.top - ra.bottom, ra.top - rb.bottom);
      const need = sameRow ? MIN : STACK;
      if (gap < need) out.push({ kind, gap: Math.round(gap * 10) / 10, need, parent: sel(par), a: sel(a), b: sel(b) });
    }
  }
  return out;
}

async function openCase(browser, c, vp) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: vp, colorScheme: 'light', deviceScaleFactor: 1 });
  if (c.tmode) await ctx.addInitScript((m) => { try { localStorage.setItem('gp_tmode', m); } catch (e) {} }, c.tmode);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const p = new URL(req.url()).pathname; const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: { duong: 'member' } });
    if (p.startsWith('/api/families/')) return json(FAM);
    if (p === '/api/persons') { const since = new URL(req.url()).searchParams.get('since'); return json(since === '0' ? { items: PERSONS, next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  await page.goto(base + '/' + c.hash);
  await page.waitForSelector('main', { timeout: 8000 });
  await page.waitForTimeout(500);
  return { page, ctx, errors };
}

test('visible neighbours never touch (gap >= 8 px) on the main pages', { skip }, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const offenders = [];
  try {
    for (const vp of WIDTHS) {
      for (const c of CASES) {
        const { page, ctx, errors } = await openCase(browser, c, vp);
        try {
          assert.deepStrictEqual(errors, [], `${c.name} @${vp.width}: page error`);
          const found = await page.evaluate(findTouching, { MIN: MIN_GAP, STACK: MIN_STACK_GAP, TARGET });
          for (const o of found) offenders.push(`[${c.name} @${vp.width}] ${o.kind} gap ${o.gap}px (need ${o.need}) in ${o.parent}: ${o.a} -> ${o.b}`);
        } finally { await ctx.close(); }
      }
    }
  } finally { await browser.close(); }
  assert.strictEqual(offenders.length, 0, `${offenders.length} touching pairs (need gap >= ${MIN_GAP}px side, >= ${MIN_STACK_GAP}px stacked):\n${offenders.slice(0, 80).join('\n')}`);
});
