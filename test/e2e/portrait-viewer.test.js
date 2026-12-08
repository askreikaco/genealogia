// E2E: tapping the profile portrait opens the gallery viewer at the profile photo ("Xem ảnh"); a keyboard user reaches
// it with Tab and opens it with Enter. A person with no gallery photos has no such button. Mocked /api, no database:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/portrait-viewer.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { WEB, FAM, seedPersons, seedPlan, FONTS } = require('./_book-mock.js');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;

const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PERSON = 'P001';
// Two gallery photos; the second is the profile photo. The header shows the profile photo.
const PHOTOS = [
  { id: 'ph1', url: 'https://photos.example.test/ph1.png', caption: 'Ảnh cũ', year: 1950, is_profile: false },
  { id: 'ph2', url: 'https://photos.example.test/ph2.png', caption: 'Ảnh đại diện', year: 1960, is_profile: true },
];

let base; let srv;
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

// The profile has a header photo; `photos` is the gallery the API returns for it.
async function route(page, photos) {
  const persons = seedPersons().map((p) => (p.id === PERSON ? { ...p, data: { ...p.data, photo: PNG1 } } : p));
  await page.route(FONTS, (r) => r.abort());
  await page.route('https://photos.example.test/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(PNG1.split(',')[1], 'base64') }));
  await page.route('**/api/**', async (r) => {
    const u = new URL(r.request().url()); const p = u.pathname;
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/book/outline') return json({ family: FAM.id, role: 'guest', v: persons.length, plan: await seedPlan('') });
    if (p === `/api/persons/${PERSON}/photos`) return json({ items: photos, max: 20 });
    if (p === '/api/persons' && u.searchParams.has('ids')) {
      const ids = new Set(u.searchParams.get('ids').split(','));
      return json({ items: persons.filter((x) => ids.has(x.id)), next_since: 1, role: 'guest', family: FAM.id });
    }
    if (p === '/api/persons') return json({ items: persons, next_since: persons.length });
    if (p === '/api/me') return json({ error: 'signed out' }, 401);
    if (p === '/api/families') return json({ items: [{ ...FAM, my_role: null }] });
    if (p.startsWith('/api/families/')) return json({ ...FAM, my_role: null });
    return json({});
  });
}

async function openProfile(browser, photos) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await route(page, photos);
  await page.goto(`${base}/#/${FAM.id}/person/${PERSON}`);
  await page.waitForSelector('.prof img.photo', { timeout: 20000 });
  return { ctx, page, errors };
}

test('profile portrait opens the gallery viewer at the profile photo; keyboard too; no button without photos', { skip }, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const { ctx, page, errors } = await openProfile(browser, PHOTOS);
    try {
      const img = page.locator('.prof img.photo');
      // The page re-renders while loading, so the attributes are read in the same callback that tests them.
      const attrs = await (await page.waitForFunction(() => {
        const el = document.querySelector('.prof img.photo');
        const ok = el?.getAttribute('role') === 'button' && el.getAttribute('aria-label') === 'Xem ảnh' && el.getAttribute('tabindex') === '0';
        return ok ? { label: el.getAttribute('aria-label'), tabindex: el.getAttribute('tabindex') } : null;
      }, null, { timeout: 20000 })).jsonValue();
      assert.equal(attrs.label, 'Xem ảnh', 'labelled Xem ảnh');
      assert.equal(attrs.tabindex, '0', 'keyboard reachable');
      await img.click();
      // The viewer's src is read in the same callback that waits for the open viewer's big photo.
      const readSrc = () => page.waitForFunction(() => {
        const s = document.querySelector('.galdlg[open] .gal-big')?.getAttribute('src');
        return s ? s : null;
      }, null, { timeout: 10000 }).then((h) => h.jsonValue());
      assert.equal(await readSrc(), PHOTOS[1].url, 'the viewer opens at the profile photo');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.galdlg[open]'));
      await img.focus();
      await page.keyboard.press('Enter');
      assert.equal(await readSrc(), PHOTOS[1].url, 'Enter opens the same viewer');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  } finally { await browser.close(); }
  const b2 = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const { ctx, page, errors } = await openProfile(b2, []);
    try {
      // Ready = the profile h1 and header photo are rendered AND the gallery request has completed (its
      // bindPortrait runs after that). The button count is read in that same callback.
      const ready = await (await page.waitForFunction((pid) => {
        const done = performance.getEntriesByType('resource').some((e) => e.name.includes(`/api/persons/${pid}/photos`));
        const h1 = document.querySelector('.prof h1');
        const photo = document.querySelector('.prof img.photo');
        return done && h1 && photo ? { h1: h1.textContent.trim(), buttons: document.querySelectorAll('.prof img.photo[role="button"]').length } : null;
      }, PERSON, { timeout: 20000 })).jsonValue();
      assert.ok(ready.h1, 'profile h1 rendered');
      assert.equal(ready.buttons, 0, 'no button without gallery photos');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  } finally { await b2.close(); }
});
