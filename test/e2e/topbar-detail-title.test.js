// E2E: the top bar title on a single-object page. A person profile shows the display name (the shared nameOf helper: a
// hidden living person reads "Riêng tư" and the real name never reaches the page; an unnamed one reads "Chưa rõ tên"),
// and document.title becomes "<name> · Gia phả" until the page is left. Back to the list restores "Tìm". At 390px a
// 40-character name stays on one line and is cut with an ellipsis. Mocked API, no database:
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/topbar-detail-title.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');

const LONG = 'Nguyễn Thị Hồng Nhung Phạm Văn Đức Lam V'; // 40 characters
const BASE = 'Gia phả họ Dương';
const P = (id, data) => ({ id, deleted: false, v: 1, data: { gen: 1, ...data } });
// the hidden person arrives without a name (the server strips it for a visitor): hidden_living with name ''
const PERSONS = [
  P('PA', { name: 'Dương Văn Cha', sex: 'm', gen: 6, thu: '1', order: 0, born: '1925', note: 'Ghi chú thử. '.repeat(40) }),
  P('LN', { name: LONG, sex: 'f', gen: 7, thu: '1', order: 1, parent: 'PA', born: '1950' }),
  P('NN', { name: '', sex: 'm', gen: 7, thu: '1', order: 2, parent: 'PA' }),
  P('HV', { name: '', hidden_living: true, sex: 'f', gen: 7, thu: '1', order: 3, parent: 'PA' }),
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', visibility: 'public' };
const SECRET = 'Lê Thị Bí Mật'; // a real name that must never appear in the DOM for a visitor (the server never sends it)

let srv; let base;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; base = w.base;
});
test.after(() => { srv?.close(); });

async function open(browser, hash, { width = 390, height = 844 } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'guest', status: null, person_id: null, email: null, name: null, google: false, roles: {} });
    if (p.startsWith('/api/families/')) return json(FAM);
    if (p === '/api/persons') { const since = u.searchParams.get('since'); return json(since === '0' ? { items: PERSONS, next_since: 1 } : { items: [], next_since: Number(since) }); }
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  await page.goto(base + '/#/duong/' + hash);
  await page.waitForFunction(() => !/Đang tải/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
  return { page, ctx, errors };
}

const bar = (page) => page.locator('#cbtitle').textContent().then((t) => t.trim());

test('a profile shows the name in the top bar and in document.title; an unnamed person reads "Chưa rõ tên"', { skip }, async () => {
  const b = await launch();
  try {
    const { page, ctx, errors } = await open(b, 'person/PA');
    assert.equal(await bar(page), 'Dương Văn Cha');
    assert.equal(await page.title(), 'Dương Văn Cha · Gia phả');
    await page.goto(base + '/#/duong/person/NN');
    await page.waitForFunction(() => document.getElementById('cbtitle').textContent.trim() === 'Chưa rõ tên', null, { timeout: 8000 });
    assert.equal(await page.title(), 'Chưa rõ tên · Gia phả');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); }
});

test('a hidden person shows "Riêng tư" in the top bar and the real name is absent from the page', { skip }, async () => {
  const b = await launch();
  try {
    const { page, ctx } = await open(b, 'person/HV');
    await page.waitForFunction(() => document.getElementById('cbtitle').textContent.trim() === 'Riêng tư', null, { timeout: 8000 });
    assert.equal(await page.title(), 'Riêng tư · Gia phả');
    const html = await page.content();
    assert.ok(!html.includes(SECRET), 'the real name must not be in the DOM');
    assert.ok(!/Lê Thị/.test(await page.innerText('body')), 'the real name must not be shown');
    await ctx.close();
  } finally { await b.close(); }
});

test('navigating back to the list restores "Tìm" and the document title', { skip }, async () => {
  const b = await launch();
  try {
    const { page, ctx } = await open(b, 'person/PA');
    assert.equal(await bar(page), 'Dương Văn Cha');
    await page.goto(base + '/#/duong/list');
    await page.waitForFunction(() => document.getElementById('cbtitle').textContent.trim() === 'Tìm', null, { timeout: 8000 });
    assert.equal(await page.title(), BASE);
    await ctx.close();
  } finally { await b.close(); }
});

test('at 390px a 40-character name stays on one line and is cut with an ellipsis', { skip }, async () => {
  assert.equal([...LONG].length, 40);
  const b = await launch();
  try {
    const { page, ctx } = await open(b, 'person/LN', { width: 390, height: 844 });
    await page.waitForFunction((n) => document.getElementById('cbtitle').textContent.trim() === n, LONG, { timeout: 8000 });
    // the bar stretches the title box to its full height, so the lines are counted on the text itself
    const m = await page.$eval('#cbtitle', (el) => {
      const cs = getComputedStyle(el);
      const range = document.createRange(); range.selectNodeContents(el);
      const rects = [...range.getClientRects()];
      const box = el.getBoundingClientRect();
      const tops = new Set(rects.map((r) => Math.round(r.top)));
      // the text starts at the box's left edge and is cut at its right edge (no clipping on the left)
      const left = Math.min(...rects.map((r) => r.left));
      return { overflow: el.scrollWidth > el.clientWidth, ellipsis: cs.textOverflow, nowrap: cs.whiteSpace, lines: tops.size, startsInside: left >= box.left - 1 };
    });
    assert.equal(m.ellipsis, 'ellipsis');
    assert.equal(m.nowrap, 'nowrap');
    assert.ok(m.overflow, 'the 40-character name is wider than the title box, so it is cut');
    assert.equal(m.lines, 1, 'the name is on one line');
    assert.ok(m.startsInside, 'the cut is at the end (ellipsis), not at the start');
    const shown = await page.$eval('#cbtitle', (el) => el.getBoundingClientRect().right);
    assert.ok(shown <= 390, 'the title stays inside the 390px viewport');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'title-long-390.png') });
    await ctx.close();
  } finally { await b.close(); }
});
