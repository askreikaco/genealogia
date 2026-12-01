// Every family address on the page is the permanent one: #/t/<short uid>/<path>. Mocked /api, no database.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/family-canonical.test.js
// (1) the rendered nav and the page links: no "#/<ref>/" family link, only #/t/ links and the All-families scope;
// (2) an old address opens and is rewritten: a legacy id (#/duong/tree), a custom URL (#/ho-duong-phu-my/tree), and the
// implicit default (#tree) all end on #/t/<short uid>/…; the path and the query are kept.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const W = Number(process.env.GP_SLUG_W) || 390;

const SHORT = '0123abcd1234';
const FAM = { id: 'duong', slug: 'ho-duong-phu-my', short_uid: SHORT, name: 'Họ Dương', han: '楊', visibility: 'public', my_role: 'admin', people: 1, generations: 1, living_visibility: 'private' };

let web;
test.before(async () => { if (skip) return; web = await startWeb(); });
test.after(() => { web?.srv?.close(); });

async function open(browser, hash) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: W, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const p = new URL(req.url()).pathname;
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'T', google: false, roles: { duong: 'admin' } });
    if (p === '/api/families') return json({ items: [FAM] });
    if (p.startsWith('/api/families/')) {
      const ref = decodeURIComponent(p.split('/')[3]);
      return ref === 'duong' || ref === SHORT || ref === 'ho-duong-phu-my' ? json(FAM) : json({ error: 'Không tìm thấy dòng họ.' });
    }
    if (p === '/api/me/prefs') return json({ prefs: { follows_families: ['duong'] } });
    return json({});
  });
  await page.goto(web.base + '/' + hash);
  return { ctx, page, errors };
}

test('every family link on the page is #/t/<short uid>/… (or the All-families scope, or a family-less page)', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, '#/t/' + SHORT + '/tree');
    await s.page.waitForFunction(() => document.querySelectorAll('#nav a, main a').length > 0, null, { timeout: 15000 });
    await s.page.waitForTimeout(800);
    const bad = await s.page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')]
      .map((a) => a.getAttribute('href'))
      .filter((h) => /^#\/[^t]/.test(h) && !/^#\/tat-ca\//.test(h) && !/^#\/(login)/.test(h)));
    assert.deepEqual(bad, [], 'a family link built by hand: ' + bad.join(' '));
    const mine = await s.page.evaluate(() => [...document.querySelectorAll('#nav a[href^="#/t/"]')].length);
    assert.ok(mine > 0, 'the navigation links carry the permanent address');
    assert.deepEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('an invite address #/moi/<token> is not rewritten to a family address', { skip }, async () => {
  const b = await launch();
  try {
    const s = await open(b, '#/moi/tokenvidu123');
    await s.page.waitForTimeout(1500);
    const h = await s.page.evaluate(() => location.hash);
    assert.doesNotMatch(h, /^#\/t\//, 'the invite address must not become #/t/…: ' + h);
    assert.match(h, /^#\/moi\/tokenvidu123/, 'the invite address stays as it is: ' + h);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('old addresses open and are rewritten to the permanent one: legacy id, custom URL, the implicit default', { skip }, async () => {
  const b = await launch();
  try {
    for (const [from, want] of [
      ['#/duong/tree', '#/t/' + SHORT + '/tree'],
      ['#/ho-duong-phu-my/tree', '#/t/' + SHORT + '/tree'],
      ['#/duong/person/P1?x=1', '#/t/' + SHORT + '/person/P1?x=1'],
      ['#tree', '#/t/' + SHORT + '/tree'],
    ]) {
      const s = await open(b, from);
      await s.page.waitForFunction((w) => location.hash === w, want, { timeout: 15000 });
      assert.equal(await s.page.evaluate(() => location.hash), want, from);
      if (SHOTS && from === '#/duong/tree') await s.page.screenshot({ path: path.join(SHOTS, `old-link-${W}.png`) }); // the page after the rewrite (headless: no browser address bar)
      await s.ctx.close();
    }
  } finally { await b.close(); }
});
