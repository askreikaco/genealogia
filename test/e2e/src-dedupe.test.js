// E2E: Hồ sơ › Tư liệu lists each SOURCE once. Ten events that cite the same two sources give two rows, each with
// "Dùng cho 11 sự kiện" and the event types as a subtitle; a source cited by one event without a link is keyed by its
// title. Per-event citations stay on the events themselves. Mocked /api, no database:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/src-dedupe.test.js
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

const WIKI = { title: 'Wikidata Q334419', url: 'https://www.wikidata.org/wiki/Q334419', quality: 'secondary' };
const GP = { title: 'Gia phả viết tay 1950', url: 'https://example.org/gia-pha-1950' };
const PERSON = 'P001';
// Ten events on one person cite WIKI and GP; ev10 cites a title-only source; ev11 (unknown type key) cites WIKI again.
const EVENTS = Array.from({ length: 10 }, (_, i) => ({ id: `ev${i}`, type: i % 2 ? 'nghe' : 'sinh', person_id: PERSON, date_text: `${1900 + i}`, sources: [{ ...WIKI }, { ...GP }] }));
EVENTS.push({ id: 'ev10', type: 'nghe', person_id: PERSON, date_text: '1920', sources: [{ title: 'Sổ hộ tịch xã' }] });
EVENTS.push({ id: 'ev11', type: 'raw_key_khong_co', person_id: PERSON, date_text: '1921', sources: [{ ...WIKI }] }); // an unknown type key is shown as Khác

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

async function route(page) {
  const persons = seedPersons();
  await page.route(FONTS, (r) => r.abort());
  await page.route('**/api/**', async (r) => {
    const u = new URL(r.request().url()); const p = u.pathname;
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/book/outline') return json({ family: FAM.id, role: 'guest', v: persons.length, plan: await seedPlan('') });
    if (p === '/api/persons' && u.searchParams.has('ids')) {
      const ids = new Set(u.searchParams.get('ids').split(','));
      return json({ items: persons.filter((x) => ids.has(x.id)), next_since: 1, role: 'guest', family: FAM.id });
    }
    if (p === '/api/persons') return json({ items: persons, next_since: persons.length });
    if (p === '/api/events') return json({ items: EVENTS, stories: [] });
    if (p === '/api/me') return json({ error: 'signed out' }, 401);
    if (p === '/api/families') return json({ items: [{ ...FAM, my_role: null }] });
    if (p.startsWith('/api/families/')) return json({ ...FAM, my_role: null });
    if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
    return json({});
  });
}

test('Tư liệu: a source cited by n events is one row with "Dùng cho n sự kiện"; subtitle lists the event types', { skip }, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await route(page);
  try {
    await page.goto(`${base}/#/${FAM.id}/person/${PERSON}?tab=src`);
    await page.waitForSelector('#src-body .srcl', { timeout: 20000 });
    const rows = page.locator('#src-body .srcl > li');
    assert.equal(await rows.count(), 3, 'three sources, one row each (not 22 citations)');
    const wiki = rows.filter({ hasText: 'Wikidata Q334419' });
    assert.equal(await wiki.count(), 1, 'the Wikidata source is listed once');
    assert.match(await wiki.innerText(), /Dùng cho 11 sự kiện/, 'counts the eleven events once each');
    const types = await wiki.locator('.src-types').innerText();
    assert.match(types, /Sinh/, 'subtitle carries the display label of sinh');
    assert.match(types, /Nghề nghiệp/, 'subtitle carries the display label of nghe');
    assert.match(types, /Khác/, 'an unknown type key shows as Khác');
    assert.doesNotMatch(await page.locator('#src-body .srcl').innerText(), /_|raw_key|sinh · |\bnghe\b/, 'no raw type keys on the list');
    assert.equal(await wiki.locator('b').innerText(), 'Wikidata Q334419', 'the row title is the source only');
    assert.equal(await rows.filter({ hasText: 'Gia phả viết tay 1950' }).count(), 1);
    assert.match(await rows.filter({ hasText: 'Sổ hộ tịch xã' }).innerText(), /Dùng cho 1 sự kiện/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, 'no sideways scroll at 390');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
