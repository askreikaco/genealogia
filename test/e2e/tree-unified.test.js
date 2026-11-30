// E2E (desktop tree, 1600x900, signed out): Sơ đồ and Danh sách are one page. (a) both modes show the search, the Bộ lọc
// button, the + button in one toolbar, and the side panel; (b) the default chart draws no card deeper than root + 2 gens;
// (c) a selected gen-3 card folds the other branches; (d) a search draws only its path and selects the match; (e) Mở hết
// then a reload is back at 3 generations; (f) the auto zoom on load is at least 0.85. Mocked API, no database.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/tree-unified.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const newCtx = require('./_pledge');
const { skip, launch, startWeb } = require('./_e2e-harness');

// The same 4-generation family as desktop-shell.test.js: PA (gen 1) > C0..C5 (gen 2) > G (gen 3) > H (gen 4).
const P = (id, data) => ({ id, deleted: false, v: 1, data });
const PERSONS = [P('PA', { gen: 1, sex: 'm', name: 'Tổ Thử Một', born: '1900', died: '1970' })];
for (let i = 0; i < 6; i++) {
  PERSONS.push(P(`C${i}`, { gen: 2, sex: i % 2 ? 'f' : 'm', name: `Thử Con ${i}`, born: '1930', died: '1990', parent: 'PA' }));
  for (let j = 0; j < 4; j++) {
    PERSONS.push(P(`G${i}_${j}`, { gen: 3, sex: j % 2 ? 'f' : 'm', name: `Thử Cháu ${i}-${j}`, born: '1955', parent: `C${i}` }));
    for (let k = 0; k < 2; k++) PERSONS.push(P(`H${i}_${j}_${k}`, { gen: 4, sex: k ? 'f' : 'm', name: `Thử Chắt ${i}-${j}-${k}`, born: '1980', parent: `G${i}_${j}` }));
  }
}
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public' };
const GUEST = { editor: null, role: 'guest', status: null, person_id: null, email: null, name: null, google: true, roles: {} };

let srv, base;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; base = w.base; });
test.after(() => { srv?.close(); });

// sel: the stored selection (gp_sel) before the page loads; undefined leaves the default (the root).
async function openTree(browser, { sel, hash = '#tree', viewport = { width: 1600, height: 900 }, persons = PERSONS } = {}) {
  const ctx = await newCtx(browser, { serviceWorkers: 'block', viewport });
  await ctx.addInitScript((s) => { try { localStorage.setItem('gp_rail', '0'); if (s) localStorage.setItem('gp_sel', s); } catch (e) {} }, sel || '');
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await ctx.route('**/api/**', (route, req) => {
    const p = new URL(req.url()).pathname;
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json(GUEST);
    if (p.startsWith('/api/families/')) return json(FAM);
    if (p === '/api/persons') return json({ items: persons, next_since: 3 });
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/' + hash, { waitUntil: 'networkidle' });
  await page.waitForSelector('#cv .cbx.sel, #tr .tn', { timeout: 15000 });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}

// ids of the chart cards on screen (the person boxes), and of the list rows
const drawn = (page) => page.$$eval('#cv .cbx[data-sel]', (els) => els.map((e) => e.dataset.sel).sort());
const rows = (page) => page.$$eval('#cv .tn[data-sel]', (els) => els.map((e) => e.dataset.sel).sort());
const gens = (ids) => ids.map((id) => ({ P: 1, C: 2, G: 3, H: 4 })[id[0]]);

test('(a) both modes share one toolbar with the search, Bộ lọc and +, and show the side panel (1600x900)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      const page = s.page;
      const bar = async () => page.evaluate(() => {
        const q = document.querySelector('#q'); const f = document.querySelector('.lbar [data-fp]'); const a = document.querySelector('.lbar [data-add]');
        return { q: !!q, f: !!f, a: !!a, same: !!q && q.closest('.lbar') === f?.closest('.lbar') && f.closest('.lbar') === a?.closest('.lbar'), side: !!document.querySelector('.tside') };
      });
      for (const mode of ['chart', 'list']) {
        if (mode === 'list') { await page.click('#mlist'); await page.waitForSelector('#cv .tn.sel', { timeout: 5000 }); }
        const b = await bar();
        assert.ok(b.q && b.f && b.a && b.same, `${mode}: search, Bộ lọc and + in the same toolbar: ${JSON.stringify(b)}`);
        assert.ok(b.side, `${mode}: the side panel (.tside) is shown`);
      }
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(b) the default chart draws no card deeper than root gen + 2', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      const ids = await drawn(s.page);
      assert.ok(ids.includes('PA') && ids.includes('C0') && ids.includes('G0_0'), `root, children and grandchildren drawn: ${ids.length}`);
      assert.ok(gens(ids).every((g) => g <= 3), `no card deeper than gen 3: ${ids.join(',')}`);
      assert.ok(!ids.some((id) => id.startsWith('H')), 'no great-grandchild card');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(c) selecting a gen-3 card collapses the other branches', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      await s.page.click('#cv .cbx[data-sel="G0_1"]');
      await s.page.waitForSelector('#cv .cbx.sel[data-sel="G0_1"]', { timeout: 5000 });
      await s.page.waitForTimeout(200);
      const ids = await drawn(s.page);
      assert.ok(ids.includes('H0_1_0') && ids.includes('H0_1_1'), `the selection's children are drawn: ${ids.join(',')}`);
      assert.ok(!ids.some((id) => /^(G[1-5]|H[1-5])_/.test(id)), `no child of another gen-2 branch is drawn: ${ids.join(',')}`);
      assert.equal(await s.page.textContent('.tside .big'), 'Thử Cháu 0-1');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(d) a search draws only its path and selects the match', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      await s.page.fill('#q', 'Thử Chắt 2-1-0');
      await s.page.waitForSelector('#cv .cbx.sel[data-sel="H2_1_0"]', { timeout: 5000 });
      const ids = await drawn(s.page);
      assert.deepStrictEqual(ids, ['C2', 'G2_1', 'H2_1_0', 'PA'], `only the path: ${ids.join(',')}`);
      assert.equal(await s.page.textContent('.tside .big'), 'Thử Chắt 2-1-0');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(e) Mở hết then a reload is back at 3 generations', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      await s.page.click('#tmore');
      await s.page.getByText('Mở hết', { exact: true }).click();
      await s.page.waitForSelector('#cv .cbx[data-sel^="H"]', { timeout: 5000 });
      assert.ok((await drawn(s.page)).some((id) => id.startsWith('H')), 'after Mở hết the deep cards are drawn');
      await s.page.reload({ waitUntil: 'networkidle' });
      await s.page.waitForSelector('#cv .cbx.sel', { timeout: 15000 });
      const ids = await drawn(s.page);
      assert.ok(gens(ids).every((g) => g <= 3), `after reload no card deeper than gen 3: ${ids.join(',')}`);
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(f) the auto zoom on load is at least 0.85 and the tree scrolls', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      const z = await s.page.evaluate(() => {
        const svg = document.querySelector('#cv svg'); const vb = svg.getAttribute('viewBox').split(/\s+/).map(Number);
        const cv = document.querySelector('#cv');
        return { zoom: parseFloat(svg.getAttribute('width')) / vb[2], scroll: cv.scrollWidth > cv.clientWidth || cv.scrollHeight > cv.clientHeight };
      });
      assert.ok(z.zoom >= 0.85, `zoom ${z.zoom} >= 0.85`);
      assert.ok(z.scroll, 'the canvas scrolls when the tree is larger than the card');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

// Layout: the drawn tree (context cards included) starts one token from the canvas top. A tree wider than the canvas scrolls so that the selected card (the
// root on load) is centered horizontally, clamped to the content edges; a narrower tree is centered (see (l) and (m)).
// The zoom bar stays in the visible corner after a scroll, and the list card starts with its first row inside the card.
// The tolerance of every centering check is one spacing token (--sp-2).
test('(g) default load: a wide tree centers the root horizontally and the root is one token from the top', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      const m = await s.page.evaluate(() => {
        const cv = document.querySelector('#cv'); const c = cv.getBoundingClientRect();
        const sp4 = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sp-4')) || 16;
        const root = document.querySelector('#cv .cbx[data-sel="PA"]').getBoundingClientRect();
        const top = Math.min(...[...document.querySelectorAll('#cv .cbx rect.b, #cv a.ctx rect')].map((e) => e.getBoundingClientRect().top)); // the top of the drawn tree (context cards included)
        const left = c.left + cv.clientLeft, right = left + cv.clientWidth;
        return { rootTopGap: top - c.top, sp4, scroll: cv.scrollLeft, max: cv.scrollWidth - cv.clientWidth,
          rootMid: (root.left + root.right) / 2 - (left + right) / 2, tok: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sp-2')) || 8 };
      });
      assert.ok(m.max > 0, 'the default tree is wider than the canvas');
      assert.ok(m.scroll > 0, `the canvas scrolled to the root: ${m.scroll}`);
      assert.ok(Math.abs(m.rootMid) <= m.tok, `root centered within a token: ${m.rootMid} <= ${m.tok}`);
      assert.ok(m.rootTopGap <= 2 * m.sp4, `the drawn tree starts one token from the top: gap ${m.rootTopGap} <= ${2 * m.sp4}`);
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

// (l) a narrow tree (the root and one child, the chart and its context cards) is centered: equal space left and right.
test('(l) a narrow tree is centered in the canvas within a token', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser, { persons: PERSONS.filter((x) => x.id === 'PA' || x.id === 'C0') });
    try {
      const g = await s.page.evaluate(() => {
        const cv = document.querySelector('#cv'); const c = cv.getBoundingClientRect();
        const boxes = [...document.querySelectorAll('#cv .cbx rect.b, #cv a.ctx rect')].map((e) => e.getBoundingClientRect());
        const left = c.left + cv.clientLeft, right = left + cv.clientWidth;
        const minL = Math.min(...boxes.map((b) => b.left)), maxR = Math.max(...boxes.map((b) => b.right));
        return { leftGap: minL - left, rightGap: right - maxR, scroll: cv.scrollWidth - cv.clientWidth, tok: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sp-2')) || 8 };
      });
      assert.ok(g.scroll <= 0, 'the narrow tree needs no horizontal scroll');
      assert.ok(Math.abs(g.leftGap - g.rightGap) <= g.tok, `equal space left ${g.leftGap} and right ${g.rightGap} (token ${g.tok})`);
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

// (m) a wide tree with a mid-branch selection: the selected card is centered in the canvas within a token.
test('(m) a wide tree with a mid-branch selection centers the selected card within a token', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      await s.page.click('#cv .cbx[data-sel="G2_1"]');
      await s.page.waitForSelector('#cv .cbx.sel[data-sel="G2_1"]', { timeout: 5000 });
      await s.page.waitForTimeout(250);
      const g = await s.page.evaluate(() => {
        const cv = document.querySelector('#cv'); const c = cv.getBoundingClientRect();
        const left = c.left + cv.clientLeft, right = left + cv.clientWidth;
        const sel = document.querySelector('#cv .cbx.sel').getBoundingClientRect();
        return { mid: (sel.left + sel.right) / 2 - (left + right) / 2, scroll: cv.scrollLeft, max: cv.scrollWidth - cv.clientWidth,
          tok: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sp-2')) || 8 };
      });
      assert.ok(g.max > 0 && g.scroll > 0 && g.scroll < g.max, `the tree is wide and the scroll is inside the content: ${g.scroll} of ${g.max}`);
      assert.ok(Math.abs(g.mid) <= g.tok, `the selected card is centered within a token: ${g.mid} <= ${g.tok}`);
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(h) after selecting a deep card the zoom bar stays inside the canvas visible box', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      // a deep card: select G0_1 (gen 3), then its child H0_1_0 (gen 4) is drawn and selected
      await s.page.click('#cv .cbx[data-sel="G0_1"]');
      await s.page.waitForSelector('#cv .cbx[data-sel="H0_1_0"]', { timeout: 5000 });
      await s.page.click('#cv .cbx[data-sel="H0_1_0"]');
      await s.page.waitForSelector('#cv .cbx.sel[data-sel="H0_1_0"]', { timeout: 5000 });
      await s.page.waitForTimeout(200);
      const b = await s.page.evaluate(() => {
        const cv = document.querySelector('#cv').getBoundingClientRect(); const z = document.querySelector('.zbar').getBoundingClientRect();
        return { cv: [cv.left, cv.top, cv.right, cv.bottom], z: [z.left, z.top, z.right, z.bottom] };
      });
      const [cl, ct, cr, cb] = b.cv; const [zl, zt, zr, zb] = b.z;
      assert.ok(zl >= cl && zr <= cr && zt >= ct && zb <= cb, `zoom bar ${JSON.stringify(b.z)} inside canvas ${JSON.stringify(b.cv)}`);
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(i) the list card starts with its first row inside the card', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      await s.page.click('#mlist');
      await s.page.waitForSelector('#cv .tn.sel', { timeout: 5000 });
      await s.page.waitForTimeout(200);
      const b = await s.page.evaluate(() => {
        const cv = document.querySelector('#cv'); const first = document.querySelector('#tr').firstElementChild;
        return { card: cv.getBoundingClientRect().top, row: first.getBoundingClientRect().top, scroll: cv.scrollTop };
      });
      assert.ok(b.row >= b.card, `first row ${b.row} >= card top ${b.card}`);
      assert.equal(b.scroll, 0, 'the list is not scrolled when the root is selected');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(j) phone 390x844: the list only, the toolbar fits, the + stays visible', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser, { hash: '#tree', viewport: { width: 390, height: 844 } });
    try {
      await s.page.waitForSelector('#tr .tn', { timeout: 15000 });
      const b = await s.page.evaluate(() => {
        const add = document.querySelector('.lbar [data-add]'); const r = add?.getBoundingClientRect();
        return { side: !!document.querySelector('.tside') && document.querySelector('.tside').getBoundingClientRect().width > 0, canvas: !!document.querySelector('#cv'),
          addVisible: !!r && r.width > 0 && r.right <= innerWidth && r.bottom > 0, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      assert.equal(b.side, false, 'no side panel on phone');
      assert.equal(b.canvas, false, 'no chart canvas on phone');
      assert.ok(b.addVisible, 'the + button is visible inside the viewport');
      assert.equal(b.overflow, false, 'no horizontal page scroll');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

// Notices appear once: the community banner and the moved / follow notices are rendered exactly once in both modes, after a
// select and after a search (the tree paints several times, and an async decorate could add a second copy).
test('(k) the community banner renders once in chart, list, after select and after search', { skip }, async () => {
  const BANNER = 'Cây này đang được cộng đồng Gia Phả tạm giữ';
  const counts = async (page) => {
    // three renders in one tick: the async notice decorate of each one overlaps the others
    await page.evaluate(() => { for (let i = 0; i < 3; i++) window.dispatchEvent(new Event('hashchange')); });
    await page.waitForTimeout(700);
    return page.evaluate((t) => {
      const main = document.querySelector('#main') || document.body;
      const text = main.innerText || '';
      return { banner: text.split(t).length - 1, notices: document.querySelectorAll('[data-moved], [data-follow-orphan], [data-follow-copy]').length };
    }, BANNER);
  };
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      const page = s.page;
      const chart = await counts(page);
      assert.equal(chart.banner, 1, `chart: banner count ${chart.banner}`);
      assert.ok(chart.notices <= 1, `chart: at most one moved/follow notice (${chart.notices})`);
      await page.click('#mlist'); await page.waitForSelector('#cv .tn', { timeout: 5000 });
      const list = await counts(page);
      assert.equal(list.banner, 1, `list: banner count ${list.banner}`);
      assert.ok(list.notices <= 1, `list: at most one moved/follow notice (${list.notices})`);
      await page.click('.tn[data-sel="G0_1"] .tnm'); await page.waitForSelector('.tn.sel[data-sel="G0_1"]', { timeout: 5000 });
      const sel = await counts(page);
      assert.equal(sel.banner, 1, `after select: banner count ${sel.banner}`);
      await page.click('#mchart'); await page.waitForSelector('#cv .cbx.sel', { timeout: 5000 });
      await page.fill('#q', 'Thử Chắt 2-1-0'); await page.waitForSelector('#cv .cbx.sel[data-sel="H2_1_0"]', { timeout: 5000 });
      const srch = await counts(page);
      assert.equal(srch.banner, 1, `after search: banner count ${srch.banner}`);
      assert.ok(srch.notices <= 1, `after search: at most one moved/follow notice (${srch.notices})`);
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

