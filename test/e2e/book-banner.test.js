// E2E: the follow bar of a family the guest does not follow is drawn ONCE on the book route, also after the store
// re-renders the page (a sync keeps the book iframe mounted, and the bar used to be appended on every render: 10+ copies
// on the live site). The book pages still render inside the iframe. Mocked /api, no database:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/book-banner.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { WEB, FAM: BOOK_FAM, seedPersons, seedPlan, FONTS } = require('./_book-mock.js');
// A family the guest does not follow (a fresh device follows only 'duong' by default): its own slug, the book's seed data.
const FAM = { ...BOOK_FAM, id: 'ho-khac', slug: 'ho-khac', name: 'Họ Khác' };

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;

let base; let srv; let pulls = 0;
test.before(async () => {
  if (skip) return;
  srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const pn = u.pathname === '/' ? '/index.html' : u.pathname === '/book' ? '/book.html' : u.pathname; const f = path.join(WEB, pn);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv?.close(); });

// A guest (no sign-in) on a public family: the shell API and the book API from the seed data.
async function route(page) {
  const persons = seedPersons();
  await page.route(FONTS, (r) => r.abort());
  await page.route('**/api/**', async (r) => {
    const u = new URL(r.request().url()); const p = u.pathname;
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/book/outline') return json({ family: FAM.id, role: 'guest', v: persons.length, plan: await seedPlan(u.searchParams.get('chi') || '') });
    if (p === '/api/persons' && u.searchParams.has('ids')) {
      const ids = new Set(u.searchParams.get('ids').split(','));
      return json({ items: persons.filter((x) => ids.has(x.id)), next_since: 1, role: 'guest', family: FAM.id });
    }
    if (p === '/api/persons') { pulls++; const since = Number(u.searchParams.get('since')); return json(since === 0 ? { items: persons, next_since: persons.length } : { items: [], next_since: since }); }
    if (p === '/api/me') return json({ error: 'signed out' }, 401);
    if (p === '/api/families') return json({ items: [{ ...FAM, my_role: null }] });
    if (p.startsWith('/api/families/')) return json({ ...FAM, my_role: null });
    if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
    return json({});
  });
}

async function syncOnce(page) {
  const before = pulls;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  for (let i = 0; i < 400 && pulls <= before; i++) await page.waitForTimeout(25);
  await page.waitForFunction(() => document.querySelector('#sync')?.textContent.includes('Đã đồng bộ'));
}

test('book route, guest not following: one follow bar, kept after re-renders; the book pages render', { skip }, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await route(page);
  try {
    await page.goto(`${base}/#/${FAM.id}/book`);
    await page.waitForSelector('iframe.bookfr', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('#sync')?.textContent.includes('Đã đồng bộ'));
    const bars = () => page.evaluate(() => document.querySelectorAll('.fbar.famfollow').length);
    assert.equal(await bars(), 1, 'one follow bar on the book route');
    await syncOnce(page); await syncOnce(page);
    assert.equal(await bars(), 1, 'still one bar after two re-renders (the iframe is kept)');
    const text = await page.locator('.fbar.famfollow').innerText();
    assert.match(text, /Bạn chưa theo dõi/);
    const fr = page.frameLocator('iframe.bookfr');
    await fr.locator('.pg').first().waitFor({ timeout: 20000 });
    assert.ok(await fr.locator('.pg').count() > 0, 'the book pages are drawn');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
