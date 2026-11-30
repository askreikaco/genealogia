// E2E (desktop shell, 1600x900, signed out): (1) the members-only notice starts where the content starts, clear of the side
// nav, expanded and rail; (2) after Mở hết the selected card is back in the canvas viewport; (3) the line legend sits outside
// the canvas and covers no card. Mocked API, no database.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/desktop-shell.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const newCtx = require('./_pledge');
const { skip, launch, startWeb } = require('./_e2e-harness');

// A family tree with 4 generations (79 people) so the canvas scrolls after Mở hết. One living person is hidden, which
// makes the members-only notice show for a signed-out visitor.
const P = (id, data) => ({ id, deleted: false, v: 1, data });
const PERSONS = [P('PA', { gen: 1, sex: 'm', name: 'Tổ Thử Một', born: '1900', died: '1970' })];
for (let i = 0; i < 6; i++) {
  PERSONS.push(P(`C${i}`, { gen: 2, sex: i % 2 ? 'f' : 'm', name: `Thử Con ${i}`, born: '1930', died: '1990', parent: 'PA' }));
  for (let j = 0; j < 4; j++) {
    PERSONS.push(P(`G${i}_${j}`, { gen: 3, sex: j % 2 ? 'f' : 'm', name: `Thử Cháu ${i}-${j}`, born: '1955', parent: `C${i}` }));
    for (let k = 0; k < 2; k++) PERSONS.push(P(`H${i}_${j}_${k}`, { gen: 4, sex: k ? 'f' : 'm', name: `Thử Chắt ${i}-${j}-${k}`, born: '1980', parent: `G${i}_${j}` }));
  }
}
PERSONS.push(P('HL', { gen: 3, sex: 'm', name: '', hidden_living: true, private: true, parent: 'C0' }));
const SELECTED = 'H3_1_1'; // a deep person: the selection must come back into view after Mở hết
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public' };
const GUEST = { editor: null, role: 'guest', status: null, person_id: null, email: null, name: null, google: true, roles: {} };

let srv, base;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; base = w.base; });
test.after(() => { srv?.close(); });

// rail: true/false sets the stored side-nav choice (gp_rail); the selection is stored as the tree does (gp_sel).
async function openTree(browser, rail) {
  const ctx = await newCtx(browser, { serviceWorkers: 'block', viewport: { width: 1600, height: 900 } });
  await ctx.addInitScript(({ rail, sel }) => {
    try { localStorage.setItem('gp_rail', rail ? '1' : '0'); localStorage.setItem('gp_sel', sel); } catch (e) {}
  }, { rail, sel: SELECTED });
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await ctx.route('**/api/**', (route, req) => {
    const p = new URL(req.url()).pathname;
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json(GUEST);
    if (p.startsWith('/api/families/')) return json(FAM);
    if (p === '/api/persons') return json({ items: PERSONS, next_since: 3 });
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/#tree', { waitUntil: 'networkidle' });
  await page.waitForSelector('#cv .cbx.sel', { timeout: 15000 });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}

const boxes = (page) => page.evaluate(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
  return {
    note: r(document.querySelector('#pnote:not([hidden])')),
    side: r(document.querySelector('.side')),
    canvas: r(document.querySelector('#cv')),
    sel: r(document.querySelector('#cv .cbx.sel')),
    legend: r(document.querySelector('.clg')),
    cards: [...document.querySelectorAll('#cv .cbx')].map((el) => el.getBoundingClientRect()).map((b) => ({ l: b.left, t: b.top, r: b.right, b: b.bottom })),
  };
});
const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

test('the notice starts where the side nav ends, expanded and rail (1600x900, signed out)', { skip }, async () => {
  const browser = await launch();
  try {
    for (const rail of [false, true]) {
      const s = await openTree(browser, rail);
      try {
        const b = await boxes(s.page);
        assert.ok(b.note, `rail=${rail}: notice shown`);
        assert.ok(b.note.l >= b.side.r, `rail=${rail}: notice left ${b.note.l} >= side right ${b.side.r}`);
        assert.deepStrictEqual(s.errors, []);
      } finally { await s.ctx.close(); }
    }
  } finally { await browser.close(); }
});

test('after Mở hết the selected card is in the canvas viewport; no legend box sits over the canvas (the legend is in the ⋯ sheet)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser, false);
    try {
      // Mở hết lives in the ⋯ menu of the one toolbar (the separate buttons were removed with the unified tree page)
      await s.page.click('#tmore');
      await s.page.getByText('Mở hết', { exact: true }).click();
      await s.page.waitForTimeout(300);
      const b = await boxes(s.page);
      assert.ok(b.sel, 'the selected card is drawn');
      assert.ok(hit(b.sel, b.canvas), `selected card ${JSON.stringify(b.sel)} intersects canvas ${JSON.stringify(b.canvas)}`);
      assert.ok(!b.legend, 'the inline legend box is gone; the legend is reached from the ⋯ menu');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});
