// E2E (desktop chart, 1600x900, signed out, mocked /api): (a) a long subtitle wraps to at most two lines inside its card,
// the full text is in a <title>; (b) no subtitle ends with "·"; (c) with a linked upper tree, a national and a global tree,
// the context cards render above the root in that order, their links match the list's rows, and a dashed line joins them
// to the root; (d) without those trees there are no context cards; (e) a long giỗ text never makes a KPI tile taller than
// two lines of the KPI font: the tile holds only the short value, the full text is clamped in the facts list.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/tree-chart-wrap.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const newCtx = require('./_pledge');
const { skip, launch, startWeb } = require('./_e2e-harness');

const P = (id, data) => ({ id, deleted: false, v: 1, data });
// PA is the root; its gio text is long and ends with a marker that only the <title> can show
const GIO = 'Ngày 15 tháng 3 âm lịch, tại nhà thờ họ Dương ở xóm Đông Ngạc, xã Đông Hưng, huyện Thanh Trì, Hà Nội MARKER_END';
const PERSONS = [
  P('PA', { gen: 1, sex: 'm', name: 'Tổ Thử Một', born: '1760', died: '1802', gio_lunar: GIO }),
  P('C0', { gen: 2, sex: 'm', name: 'Thử Con', born: '1790', parent: 'PA' }),
  P('C1', { gen: 2, sex: 'f', name: 'Thử Con Gái', born: '1792', parent: 'PA' }),
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊', visibility: 'public', country: 'VN' };
const FAM_PLAIN = { ...FAM, name: 'Thử', country: 'US' }; // not a Vietnamese họ: no clan rows
const tree = (id, label, country) => ({ id, slug: id, label, han: '楊', origin: '', people: 10, year: 1800, country, founder: null });
const ALL = [tree('t1', 'Dương · Làng Một', 'VN'), tree('t2', 'Dương · Bên Kia', 'US')];
const clan = (country) => ({ surname: 'Dương', han: '楊', slug: 'duong', kpis: { groups: 0, trees: 12, people: 400 }, private_count: 0, page: 1, pages: 1, groups: [],
  unlinked: country ? ALL.filter((t) => t.country === country) : ALL, countries: [{ code: 'VN', trees: 9 }, { code: 'US', trees: 2 }], country: country || '' });
// the accepted link from the root PA up to a tree of another family (a parent there is its link)
const UP_LINK = { status: 'accepted', person: 'PA', other_family: 'trenguon', other_person: 'Q1', other_label: 'Dương · Thủy Tổ Trên', other_name: 'Dương Tổ Trên',
  other_years: '1700–1760', other_parents: [{ id: 'Q0', name: 'Dương Cha Trên' }], other_has_parents: true };

let srv, base;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; base = w.base; });
test.after(() => { srv?.close(); });

// withData: the clan (global and national trees) and the linked upper tree are mocked; without, they are empty.
async function openTree(browser, { persons = PERSONS, fam = FAM, withData = true, viewport = { width: 1600, height: 900 } } = {}) {
  const ctx = await newCtx(browser, { serviceWorkers: 'block', viewport });
  await ctx.addInitScript(() => { try { localStorage.setItem('gp_rail', '0'); } catch (e) {} });
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await ctx.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'guest', status: null, person_id: null, email: null, name: null, google: true, roles: {} });
    if (p.startsWith('/api/families/')) return json(fam);
    if (p === '/api/persons') return json({ items: persons, next_since: 3 });
    if (p.startsWith('/api/clans/')) return json(withData ? clan(u.searchParams.get('country') || '') : { surname: '', trees: 0, countries: [], unlinked: [], groups: [], kpis: {}, page: 1, pages: 1 });
    if (p.startsWith('/api/links')) return json({ items: withData ? [UP_LINK] : [] });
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

test('(a) a long subtitle wraps to at most two lines inside its card; the full text is in a <title>', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser, { withData: false });
    try {
      const m = await s.page.evaluate(() => {
        const card = document.querySelector('#cv .cbx[data-sel="PA"]');
        const box = card.querySelector('rect.b').getBoundingClientRect();
        const lines = [...card.querySelectorAll('text.cm')];
        return { n: lines.length, inside: lines.every((t) => { const r = t.getBoundingClientRect(); return r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.bottom <= box.bottom + 0.5; }),
          title: lines.map((t) => t.querySelector('title')?.textContent || '').join(''), last: lines.map((t) => t.textContent.replace(/[^\S]+$/, '')).pop() };
      });
      assert.ok(m.n >= 1 && m.n <= 2, `at most two subtitle lines: ${m.n}`);
      assert.ok(m.inside, 'every subtitle line lies inside the card rect');
      assert.match(m.title, /MARKER_END/, `the <title> holds the full text: ${m.title}`);
      assert.match(m.last, /…$/, `the last visible line ends with an ellipsis: ${m.last}`);
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(b) no subtitle or context card text ends with "·"', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      const texts = await s.page.$$eval('#cv .cbx text.cm, #cv a.ctx text', (els) => els.map((e) => e.textContent.trim()));
      assert.ok(texts.length >= 3, `subtitles drawn: ${texts.length}`);
      const bad = texts.filter((t) => /·\s*$/.test(t));
      assert.deepStrictEqual(bad, [], 'no text ends with a separator');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(c) the upper, national and global trees render above the root in order, with the list hrefs and a dashed line', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser);
    try {
      const chart = await s.page.evaluate(() => {
        const cards = [...document.querySelectorAll('#cv a.ctx')].map((a) => ({ label: a.querySelector('.ctx-k').textContent, href: a.getAttribute('href'), y: parseFloat(a.querySelector('rect').getAttribute('y')) }));
        const root = document.querySelector('#cv .cbx[data-sel="PA"]').getBoundingClientRect();
        const dash = document.querySelector('#cv path.ctx-ln');
        return { cards, rootTop: root.top, dashed: !!dash && dash.getAttribute('d').length > 0 && getComputedStyle(dash).strokeDasharray !== 'none' };
      });
      assert.deepStrictEqual(chart.cards.map((c) => c.label), ['Toàn cầu', 'Quốc gia', 'Cây liên kết gần nhất'], 'the three cards, top to bottom');
      assert.ok(chart.cards.every((c, i) => i === 0 || c.y > chart.cards[i - 1].y), 'stacked top to bottom');
      assert.ok(chart.dashed, 'a dashed connector joins the cards to the root');
      await s.page.click('#mlist'); await s.page.waitForSelector('#cv .tn.sel', { timeout: 5000 });
      const listHrefs = await s.page.$$eval('#tr a.tcard', (els) => els.map((e) => e.getAttribute('href')));
      assert.deepStrictEqual(chart.cards.map((c) => c.href), listHrefs, 'the chart cards link where the list rows link');
      await s.page.click('#mchart'); await s.page.waitForSelector('#cv .cbx.sel', { timeout: 5000 });
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(d) without upper, national or global trees there are no context cards and no dashed line', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser, { fam: FAM_PLAIN, withData: false });
    try {
      const n = await s.page.evaluate(() => ({ cards: document.querySelectorAll('#cv a.ctx').length, dash: document.querySelectorAll('#cv path.ctx-ln').length, root: document.querySelectorAll('#cv .cbx[data-sel="PA"]').length }));
      assert.equal(n.root, 1, 'the tree is drawn');
      assert.equal(n.cards, 0, 'no context cards');
      assert.equal(n.dash, 0, 'no dashed line');
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});

test('(e) a long giỗ text keeps every KPI tile at most two lines of the KPI font; the full text is clamped in the facts list', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openTree(browser, { withData: false });
    try {
      const m = await s.page.evaluate(() => {
        const tiles = [...document.querySelectorAll('.tside .kpi b')];
        const kpiLine = tiles.length ? parseFloat(getComputedStyle(tiles[0]).lineHeight) : 0;
        const fact = [...document.querySelectorAll('.tside dd .clamp2')].find((e) => /MARKER_END/.test(e.getAttribute('title') || ''));
        return { tiles: tiles.map((b) => b.textContent), maxH: Math.max(0, ...tiles.map((b) => b.getBoundingClientRect().height)), kpiLine,
          factTitle: fact?.getAttribute('title') || '', factH: fact ? fact.getBoundingClientRect().height : 0, factLine: fact ? parseFloat(getComputedStyle(fact).lineHeight) || parseFloat(getComputedStyle(fact).fontSize) * 1.2 : 0 };
      });
      assert.ok(m.tiles.every((t) => !/MARKER_END/.test(t)), `no KPI tile holds the long text: ${JSON.stringify(m.tiles)}`);
      assert.ok(m.maxH <= 2 * m.kpiLine + 1, `KPI tiles at most two lines tall: ${m.maxH} <= ${2 * m.kpiLine}`);
      assert.match(m.factTitle, /MARKER_END/, 'the facts list holds the full giỗ text as its tooltip');
      assert.ok(m.factH <= 2 * m.factLine + 1, `the facts text is clamped to two lines: ${m.factH}`);
      assert.deepStrictEqual(s.errors, []);
    } finally { await s.ctx.close(); }
  } finally { await browser.close(); }
});
