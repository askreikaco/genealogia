// E2E (mocked, no database): the fan chart page (#/duong/quat/<id>?n=) and the book's fan section.
//   route and generation picker (3..6 rings), a segment tap opens that person's fan, a private ancestor is gray with no
//   name (the shared redaction look), 390 px fits with no horizontal scroll, the book has the section for a subject with a
//   recorded parent. Screenshots when GP_SHOT_DIR is set. Fictional names only.
//   NODE_PATH=<dir with playwright> node --test test/e2e/fan-chart.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { FONTS, mockApi, staticServer } = require('./_book-mock');

const WEB = path.join(__dirname, '..', '..', 'web', 'js');
// The vi strings, read from the module (the test never types them).
let FAN_VI = {};

// Invented line: the centre C, father F and mother M, their parents; MF is a living person the viewer may not see (hidden).
const P = (id, data) => ({ id, deleted: false, v: 1, data: { gen: 1, ...data } });
const PERSONS = [
  P('C', { name: 'Test Person Charlie', sex: 'm', gen: 1, parent: 'F', other_parent: 'M', born: '1960' }),
  P('F', { name: 'Test Father Foxtrot', sex: 'm', gen: 2, parent: 'FF', other_parent: 'FM', born: '1930' }),
  P('M', { name: 'Test Mother Mike', sex: 'f', gen: 2, parent: 'MF', other_parent: 'MM', born: '1935' }),
  P('FF', { name: 'Test Grand Alpha', sex: 'm', gen: 3, born: '1900', died: '1970' }),
  P('FM', { name: 'Test Grand Bravo', sex: 'f', gen: 3, born: '1905' }),
  P('MF', { hidden_living: true, sex: 'm', gen: 3 }), // private: no name (the server strips it for a non-member)
  P('MM', { name: 'Test Grand Delta', sex: 'f', gen: 3, born: '1908' }),
];
const FAM = { id: 'duong', slug: 'duong', name: 'Họ Dương', visibility: 'public' };

let srv; let base; let browser; let shotDir = '';
test.before(async () => {
  if (skip) return;
  FAN_VI = (await import(pathToFileURL(path.join(WEB, 'fan-vi.js')).href)).VI;
  const w = await startWeb(); srv = w.srv; base = w.base;
  browser = await launch();
  if (SHOTS) { shotDir = SHOTS; fs.mkdirSync(shotDir, { recursive: true }); }
});
test.after(async () => { await browser?.close(); srv?.close(); });

// A context at a width with the app's API mocked: /api/me as a guest, the family, and the persons (the since=0 sync).
async function openFan(width, hash, { scheme = 'light', dsf = Number(process.env.GP_SHOT_DSF) || 1, role = 'guest' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: width > 500 ? 900 : 844 }, deviceScaleFactor: dsf, colorScheme: scheme });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(FONTS, (r) => r.abort());
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json(role === 'guest'
      ? { editor: null, role: 'guest', status: null, person_id: null, email: null, name: 'Khách', google: false, roles: {} }
      : { editor: null, role, status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles: { duong: role } });
    if (p.startsWith('/api/families/')) return json(FAM);
    if (p === '/api/persons') {
      // the sync carries the relation rows the store reads (rel): parent links from the same parent fields
      const since = u.searchParams.get('since');
      const pc = PERSONS.flatMap((x) => [x.data.parent, x.data.other_parent].filter(Boolean).map((par) => ({ parent_id: par, child_id: x.id, kind: 'ruot', birth_order: null })));
      const rel = { source: 'table', parent_child: pc, couple: [] };
      return json(since === '0' ? { items: PERSONS, next_since: 1, rel } : { items: [], next_since: Number(since) || 1, rel });
    }
    if (p.startsWith('/api/suggestions')) return json([]);
    return json({});
  });
  await page.goto(`${base}/${hash}`);
  await page.waitForSelector('svg.fan', { timeout: 15000 });
  return { ctx, page, errors };
}
const shot = async (page, name) => { if (shotDir) await page.screenshot({ path: path.join(shotDir, name) }); };

test('route: #/duong/quat/C renders the fan at 4 rings with the picker, export buttons and legend', { skip }, async () => {
  const { ctx, page, errors } = await openFan(1600, '#/duong/quat/C?n=4');
  try {
    // the app moves the page heading into the top bar title (#cbtitle)
    assert.equal((await page.locator('#cbtitle').innerText()).trim(), FAN_VI.page_title);
    assert.equal(await page.locator('svg.fan .fan-seg').count(), 31, '1 + 2 + 4 + 8 + 16 cells');
    assert.equal(await page.locator('[data-gens="4"][aria-pressed="true"]').count(), 1, 'the picker shows 4');
    assert.ok(await page.locator('#fanSvg').isVisible() && await page.locator('#fanPrint').isVisible(), 'Tải SVG and In / PDF');
    assert.equal(await page.locator('.fan-legend li').count(), 5, 'legend: male, female, unknown, empty, private');
    await shot(page, 'fan-n4-1600.png');
    assert.deepEqual(errors, [], 'no page errors');
  } finally { await ctx.close(); }
});

test('generation picker: 6 rings, the URL carries n=6, the chart has 127 cells', { skip }, async () => {
  const { ctx, page, errors } = await openFan(1600, '#/duong/quat/C?n=4');
  try {
    await page.locator('[data-gens="6"]').click();
    await page.waitForFunction(() => location.hash.includes('n=6'));
    await page.waitForFunction(() => document.querySelectorAll('svg.fan .fan-seg').length === 127);
    assert.equal(await page.locator('[data-gens="6"][aria-pressed="true"]').count(), 1);
    await shot(page, 'fan-n6-1600.png');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('a segment tap opens that person\'s fan (#/duong/quat/<id>?n=4)', { skip }, async () => {
  const { ctx, page, errors } = await openFan(390, '#/duong/quat/C?n=4');
  try {
    await shot(page, 'fan-n4-390.png');
    await page.locator('svg.fan a.fan-seg[data-id="F"]').click();
    await page.waitForFunction(() => /quat\/F\?n=4/.test(location.hash));
    await page.waitForSelector('svg.fan [data-gen="0"][data-id="F"]');
    assert.equal(await page.locator('svg.fan a.fan-seg[data-gen="0"]').getAttribute('data-id'), 'F', 'F is now the centre');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('a private ancestor is gray, with the private label and no name or sex colour', { skip }, async () => {
  const { ctx, page } = await openFan(1600, '#/duong/quat/C?n=4');
  try {
    const hid = page.locator('svg.fan .fan-seg.hid[data-id="MF"]');
    assert.equal(await hid.count(), 1, 'MF is drawn as private');
    assert.equal((await hid.locator('title').textContent()).trim(), 'Riêng tư', 'the private label, not a name');
    assert.equal(await hid.locator('text').count(), 0, 'no text in a private cell');
    assert.equal(await hid.locator('.fan-redact .fan-lock').count(), 1, 'a lock glyph');
    assert.equal(await hid.locator('.fan-redact .fan-bar').count(), 1, 'a gray bar where the name goes');
    assert.equal(await page.locator('svg.fan .fan-seg.m[data-id="MF"], svg.fan .fan-seg.f[data-id="MF"]').count(), 0, 'no sex colour');
    const fills = await page.evaluate(() => {
      const f = (sel) => getComputedStyle(document.querySelector(sel + ' path')).fill;
      return { hid: f('svg.fan .fan-seg.hid[data-id="MF"]'), male: f('svg.fan .fan-seg.m[data-id="F"]') };
    });
    assert.notEqual(fills.hid, fills.male, 'the private segment is not the male colour');
    await shot(page, 'fan-n4-private-1600.png');
  } finally { await ctx.close(); }
});

test('390 px: the fan fits the width, the page has no horizontal scroll', { skip }, async () => {
  const { ctx, page, errors } = await openFan(390, '#/duong/quat/C?n=6');
  try {
    const m = await page.evaluate(() => {
      const svg = document.querySelector('svg.fan').getBoundingClientRect();
      return { doc: document.documentElement.scrollWidth, win: window.innerWidth, svgRight: svg.right, svgLeft: svg.left };
    });
    assert.ok(m.doc <= m.win, `document ${m.doc}px fits the ${m.win}px viewport`);
    assert.ok(m.svgLeft >= 0 && m.svgRight <= m.win, 'the chart sits inside the viewport');
    await shot(page, 'fan-n6-390.png');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('Tải SVG saves the chart with its colours resolved (no var() left in the file)', { skip }, async () => {
  const { ctx, page, errors } = await openFan(1600, '#/duong/quat/C?n=4');
  try {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#fanSvg').click()]);
    const file = path.join(require('os').tmpdir(), 'gp-fan-test-' + process.pid + '.svg');
    await dl.saveAs(file);
    const text = fs.readFileSync(file, 'utf8');
    fs.rmSync(file, { force: true });
    assert.match(text, /^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, 'a standalone SVG');
    assert.equal((text.match(/data-gen="\d"/g) || []).length, 31, '31 cells');
    assert.doesNotMatch(text, /var\(--/, 'no token references left: the colours are resolved');
    assert.match(text, /fill: ?rgb|fill="rgb/, 'a resolved colour');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('the book has the Biểu đồ quạt section for a subject with a recorded parent', { skip }, async () => {
  const bookSrv = staticServer();
  await new Promise((r) => bookSrv.listen(0, '127.0.0.1', r));
  const bookBase = `http://127.0.0.1:${bookSrv.address().port}`;
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1600, height: 900 }, deviceScaleFactor: Number(process.env.GP_SHOT_DSF) || 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(FONTS, (r) => r.abort());
  try {
    await mockApi(page);
    await page.goto(`${bookBase}/book?embed=1&root=P004&fan=1`);
    await page.waitForFunction(() => document.querySelectorAll('#pages section.pg').length > 0, null, { timeout: 15000 });
    const toc = await page.evaluate(() => [...document.querySelectorAll('#pages section.pg')].map((s) => s.querySelector('.foot span')?.textContent || ''));
    assert.ok(toc.includes(FAN_VI.book_title), 'a page carries the fan section name in its footer');
    const idx = await page.evaluate((t) => [...document.querySelectorAll('#pages section.pg')].findIndex((s) => s.querySelector('.foot span')?.textContent === t), FAN_VI.book_title);
    await page.evaluate((n) => document.querySelectorAll('#pages section.pg')[n].scrollIntoView(), idx);
    await page.waitForSelector('#pages section.pg .fanbox svg.fan', { timeout: 15000 });
    const segs = await page.locator('#pages section.pg .fanbox svg.fan .fan-seg').count();
    assert.equal(segs, 31, 'the book fan has 4 rings');
    assert.equal(await page.locator('#pages section.pg .fanbox svg.fan .fan-seg.empty').count() > 0, true, 'no maternal line on record: empty cells');
    if (shotDir) await page.locator('#pages section.pg').nth(idx).screenshot({ path: path.join(shotDir, 'book-fan-1600.png') });
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); bookSrv.close(); }
});

test('curved text: rings 1-2 follow their arc, every curved line reads left to right and fits its arc', { skip }, async () => {
  const { ctx, page, errors } = await openFan(1600, '#/duong/quat/C?n=6');
  try {
    assert.ok(await page.locator('svg.fan [data-gen="1"] textPath').count() > 0, 'ring 1 uses textPath');
    assert.ok(await page.locator('svg.fan [data-gen="2"] textPath').count() > 0, 'ring 2 uses textPath');
    assert.equal(await page.locator('svg.fan [data-gen="5"] textPath').count(), 0, 'narrow ring 5 keeps radial text');
    const dirs = await page.evaluate(() => [...document.querySelectorAll('svg.fan path[id^="fan-"]')].map((p) => {
      const m = p.getAttribute('d').match(/^M(-?[\d.]+) (-?[\d.]+)A.* (-?[\d.]+) (-?[\d.]+)$/);
      return m ? Number(m[3]) > Number(m[1]) : null;
    }));
    assert.ok(dirs.length > 0 && dirs.every((x) => x === true), 'every curved path runs left to right (no upside-down text on the west half)');
    const fit = await page.evaluate(() => [...document.querySelectorAll('svg.fan textPath')].map((tp) => {
      const path = document.getElementById(tp.getAttribute('href').slice(1));
      return { len: tp.getComputedTextLength(), arc: path.getTotalLength() };
    }));
    assert.ok(fit.length > 0);
    const over = fit.filter((f) => f.len > f.arc + 1);
    assert.deepEqual(over, [], 'no curved line is longer than its arc');
    assert.deepEqual(errors, []);
    await shot(page, 'fan-n6-curved-1600.png');
  } finally { await ctx.close(); }
});

test('guide arcs are invisible and the centre is not overlapped by a ring (edge points hit the centre)', { skip }, async () => {
  const { ctx, page, errors } = await openFan(1600, '#/duong/quat/C?n=4');
  try {
    const guides = await page.evaluate(() => [...document.querySelectorAll('svg.fan defs path')].map((p) => ({ stroke: getComputedStyle(p).stroke, fill: getComputedStyle(p).fill, inSeg: !!p.closest('.fan-seg') })));
    assert.ok(guides.length > 0, 'guide arcs exist in defs');
    assert.ok(guides.every((g) => g.stroke === 'none' && !g.inSeg), `guides have no stroke and sit outside segments: ${JSON.stringify(guides.slice(0, 2))}`);
    const hits = await page.evaluate(() => {
      const svg = document.querySelector('svg.fan');
      const R0 = 64; const ctm = svg.getScreenCTM();
      const centre = svg.querySelector('[data-gen="0"]');
      const out = [];
      for (let k = 1; k < 24; k++) {
        const a = (Math.PI * k) / 24;
        const pt = new DOMPoint(Math.cos(a) * (R0 - 3), -Math.sin(a) * (R0 - 3)).matrixTransform(ctm);
        const el = document.elementFromPoint(pt.x, pt.y);
        out.push(!!el && centre.contains(el));
      }
      return out;
    });
    assert.ok(hits.every(Boolean), `points just inside the centre edge hit the centre: ${hits.join(',')}`);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('the book fan section is on by default, skipped below 2 ancestor generations, and fan=0 turns it off', { skip }, async () => {
  const bookSrv = staticServer();
  await new Promise((r) => bookSrv.listen(0, '127.0.0.1', r));
  const bookBase = `http://127.0.0.1:${bookSrv.address().port}`;
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  await page.route(FONTS, (r) => r.abort());
  const sections = async (q) => {
    await mockApi(page);
    await page.goto(`${bookBase}/book?embed=1&${q}`);
    await page.waitForFunction(() => document.querySelectorAll('#pages section.pg').length > 0, null, { timeout: 15000 });
    return page.evaluate((t) => [...document.querySelectorAll('#pages section.pg .foot span')].map((x) => x.textContent).includes(t), FAN_VI.book_title);
  };
  try {
    assert.equal(await sections('root=P004'), true, 'on by default: P004 has 2 recorded ancestor generations (P003, P001)');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    assert.equal(await sections('root=P003'), false, 'skipped: only 1 recorded ancestor generation (P001)');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    assert.equal(await sections('root=P004&fan=0'), false, 'fan=0 turns it off');
  } finally { await ctx.close(); bookSrv.close(); }
});

test('a gap opens the add-parent flow for an editor', { skip }, async () => {
  const { ctx, page, errors } = await openFan(1600, '#/duong/quat/C?n=4', { role: 'owner' });
  try {
    assert.equal(await page.locator('svg.fan [data-gap-child="FM"][data-side="f"]').count(), 1, 'the gap is drawn');
    await page.locator('svg.fan [data-gap-child="FM"][data-side="f"]').click();
    await page.getByText('Cha / Mẹ của Test Grand Bravo').first().waitFor({ timeout: 10000 });
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('a gap opens góp ý for a viewer, with the request prefilled', { skip }, async () => {
  const { ctx, page, errors } = await openFan(1600, '#/duong/quat/C?n=4', { role: 'viewer' });
  try {
    await page.locator('svg.fan [data-gap-child="FM"][data-side="f"]').click();
    await page.waitForSelector('input[name="suggest_note"]', { timeout: 15000 });
    assert.equal(await page.locator('input[name="suggest_note"]').inputValue(), 'Bổ sung cha/mẹ của Test Grand Bravo');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
