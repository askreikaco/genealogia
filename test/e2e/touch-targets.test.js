// E2E: principle §1 touch targets. At 390x844 (light) on the tree (chart and list), the profile, Thêm and the fan chart, every
// visible button, a[role=button], .btn, .seg button, .zbar button and .sn-link is at least --sz-touch (44 px) tall, and an
// icon-only one (no text, or one glyph like + − ⋯) is also at least 44 px wide. Mocked API, no database:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/touch-targets.test.js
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
const MIN = 44; // --sz-touch
const TARGET = 'button, a[role=button], .btn, .seg button, .zbar button, .sn-link';

const P = (id, data) => ({ id, deleted: false, v: 1, data: { gen: 1, ...data } });
const PERSONS = [
  P('PR', { name: 'Ông Tổ', sex: 'm', gen: 5, thu: '1', order: 0 }),
  P('PA', { name: 'Dương Văn Cha', sex: 'm', gen: 6, thu: '1', parent: 'PR', order: 1, born: '1925' }),
  P('K1', { name: 'Dương Văn Một', sex: 'm', gen: 7, thu: '1', parent: 'PA', order: 2, born: '1950' }),
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', visibility: 'public' };
const CASES = [
  { name: 'tree chart', hash: '#/duong/tree', tmode: 'chart' },
  { name: 'tree list', hash: '#/duong/tree', tmode: 'list' },
  { name: 'profile', hash: '#/duong/person/PA' },
  { name: 'Thêm', hash: '#/duong/more' },
  { name: 'fan (profile ⋯ Biểu đồ quạt, has a .seg on phone)', hash: '#/duong/quat/PA' },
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

// Runs in the page: every visible target smaller than MIN.
function findSmall({ MIN, TARGET }) {
  const visible = (el) => {
    if (el.closest('dialog:not([open]), [hidden], svg')) return false;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1;
  };
  const sel = (el) => {
    const cls = [...el.classList].slice(0, 3).map((c) => `.${c}`).join('');
    const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls}${txt ? ` "${txt}"` : ''}${el.getAttribute('aria-label') ? ` [${el.getAttribute('aria-label')}]` : ''}`;
  };
  const out = [];
  for (const el of document.querySelectorAll(TARGET)) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    const iconOnly = [...(el.textContent || '').trim()].length <= 1;
    const h = Math.round(r.height * 10) / 10; const w = Math.round(r.width * 10) / 10;
    if (h < MIN - 0.5 || (iconOnly && w < MIN - 0.5)) out.push(`${sel(el)} ${w}x${h}${iconOnly ? ' (icon-only)' : ''}`);
  }
  return out;
}

async function openCase(browser, c) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, colorScheme: 'light', deviceScaleFactor: 1 });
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

test('every visible tap target is >= 44 px at 390 px (tree, profile, Thêm)', { skip }, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const offenders = []; let counted = 0;
  try {
    for (const c of CASES) {
      const { page, ctx, errors } = await openCase(browser, c);
      try {
        assert.deepStrictEqual(errors, [], `${c.name}: page error`);
        counted += await page.evaluate((T) => document.querySelectorAll(T).length, TARGET);
        const found = await page.evaluate(findSmall, { MIN, TARGET });
        for (const o of found) offenders.push(`[${c.name}] ${o}`);
      } finally { await ctx.close(); }
    }
  } finally { await browser.close(); }
  assert.ok(counted > 0, 'no targets found');
  assert.strictEqual(offenders.length, 0, `${offenders.length} targets under ${MIN} px:\n${offenders.join('\n')}`);
});
