// E2E: Tổ tiên on the profile's Thông tin tab is a lineage list from the person back to the root (owner 2026-11-30): the person
// (highlighted, not a link), the 3 nearest generations of the father line with the spouse row "Vợ …" under each, the toggle
// "Hiện N đời giữa" (collapsed), "Cây này" and the root, then the national and the global clan cards. Mocked API (no database;
// fixtures in _tothien-mock.js). (a) a 7-generation line: the order, the links, the toggle that reveals the 2 middle generations,
// the clan cards; (b) a 3-generation line: no toggle, no duplicates; (c) a private cụ: the label, no name, no gender stripe, a gray
// year bar; (d) 390 px: no horizontal overflow, the rows inside the screen. GP_SHOT_DIR=<dir> writes the screenshots.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');
const { LINE_SUBJECT, LINE_PERSONS, LINE_REL, linePrivate, CLANS, SHORT_PERSONS, SHORT_REL } = require('./_tothien-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

// A viewport shot with the Tổ tiên card's top below the sticky header, so the person row is in frame.
const shot = async (page, file) => {
  const box = await page.locator('section[aria-label="Tổ tiên"]').boundingBox();
  await page.evaluate((y) => window.scrollTo(0, y), await page.evaluate((top) => window.scrollY + top - 330, box.y));
  await page.screenshot({ path: file });
};
const openAt = (browser, id, o = {}) => open(browser, { role: 'guest', path: '#person/' + id, ready: 'section.relsec', ...o });
const waitCard = (page) => page.waitForSelector('section[aria-label="Tổ tiên"] > ul.lin > li', { timeout: 15000 });
const plain = (s) => String(s || '').replace(/^(Ông|Bà)(\s\d+)?\s·\s/, '');

// The card's top-level items in order: a person or ancestor row (name, depth, sel, href, sub, spouse rows), the toggle (labels,
// open, its rows with their shown state), the Cây này label, the clan cards (title, href).
const items = (page) => page.evaluate(() => {
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  // a hidden person's name is a lock and a bar (person-item.js titleHtml), named by its aria-label
  const nm = (b) => { const rd = b?.querySelector('.redact'); return rd ? (rd.getAttribute('aria-label') || '').split(' — ')[0] : txt(b); };
  const row = (tn) => ({ name: nm(tn.querySelector('.tnm b')), d: +tn.style.getPropertyValue('--d'), sel: tn.classList.contains('sel'),
    href: tn.querySelector('a.tnm')?.getAttribute('href') || '', cls: tn.className, sub: txt(tn.querySelector('.tnm .sub')), bar: !!tn.querySelector('.tnm .lin-bar') });
  const spouses = (li) => [...li.querySelectorAll(':scope > .tsp')].map((x) => ({ label: txt(x.querySelector('.tsl')), name: txt(x.querySelector('b')) }));
  return [...document.querySelectorAll('section[aria-label="Tổ tiên"] > ul.lin > li')].map((li) => {
    if (li.classList.contains('lin-fold')) {
      const g = li.querySelector(':scope > details.ghost');
      return { toggle: txt(g.querySelector('.gh-closed')), openLabel: txt(g.querySelector('.gh-open')), open: g.open,
        rows: [...g.querySelectorAll('.ghost-body > ul.lin > li')].map((x) => ({ ...row(x.querySelector(':scope > .tn')), spouses: spouses(x), shown: !!x.closest('details').open })) };
    }
    if (li.classList.contains('lin-tag')) return { tag: txt(li.querySelector('.tgen')) };
    if (li.classList.contains('lin-clan')) return { clan: [...li.querySelectorAll('a.tcard')].map((a) => ({ title: txt(a.querySelector('b')), href: a.getAttribute('href') })), labels: [...li.querySelectorAll('.tgen')].map(txt) };
    return { ...row(li.querySelector(':scope > .tn')), spouses: spouses(li) };
  });
});

test('(a) a 7-generation line: person, 3 nearest with their wives, toggle "Hiện 2 đời giữa" (collapsed), Cây này, root, national and global cards', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openAt(browser, LINE_SUBJECT, { persons: LINE_PERSONS, rel: LINE_REL, clans: CLANS, viewport: { width: 390, height: 844 } });
    await waitCard(s.page);
    const list = await items(s.page);
    assert.equal(list.length, 8, 'person, 3 nearest, toggle, Cây này, root, clan cards: ' + JSON.stringify(list.map((x) => x.name || x.toggle || x.tag || x.clan)));
    assert.deepEqual([plain(list[0].name), list[0].sel, list[0].href, list[0].d], ['Dương Văn Bảy', true, '', 6], 'the person: highlighted, not a link, the deepest indent');
    assert.match(list[0].sub, /Đời 7 · sinh 1975/, 'the second line: Đời N · sinh YYYY');
    assert.deepEqual(list.slice(1, 4).map((x) => [plain(x.name), x.d]), [['Dương Văn Sáu', 5], ['Dương Văn Năm', 4], ['Dương Văn Bốn', 3]], 'cha, ông, cụ: one step to the left per generation');
    assert.ok(list.slice(1, 4).every((x) => /\/person\/LF\d$/.test(x.href)), 'each ancestor links to its profile: ' + list.slice(1, 4).map((x) => x.href).join(' '));
    assert.deepEqual(list.slice(1, 4).map((x) => x.spouses.map((y) => [y.label, y.name])), [[['Vợ', 'Lê Thị Mười']], [['Vợ', 'Hồ Thị Chín']], [['Vợ', 'Phan Thị Tám']]], 'each father has his wife under him');
    assert.equal(list[4].toggle, 'Hiện 2 đời giữa', 'the toggle names the 2 middle generations');
    assert.equal(list[4].openLabel, 'Ẩn 2 đời giữa', 'and its open label');
    assert.equal(list[4].open, false, 'collapsed by default');
    assert.deepEqual(list[4].rows.map((x) => [plain(x.name), x.d]), [['Dương Văn Ba', 2], ['Dương Văn Hai', 1]], 'the middle generations: 2 and 1');
    assert.ok(list[4].rows.every((x) => !x.shown), 'not shown while collapsed');
    assert.match(list[5].tag, /Cây này/, 'the Cây này label above the root');
    assert.deepEqual([plain(list[6].name), list[6].d, list[6].sub.includes('Đời 1')], ['Dương Văn Nhất', 0, true], 'the root: the oldest person of the line, at depth 0 (the clan column)');
    assert.deepEqual(list[6].spouses.map((y) => y.name), ['Trần Thị Năm'], 'the root has his wife too');
    assert.deepEqual(list[7].clan.map((c) => c.title), ['Họ Dương · Việt Nam', 'Họ Dương'], 'the national card, then the global card');
    assert.match(list[7].clan[0].href, /#ho\/duong\?qg=VN$/, 'the national card links where the Cây tab links');
    assert.match(list[7].clan[1].href, /#ho\/duong$/, 'the global card links where the Cây tab links');
    await s.page.locator('section[aria-label="Tổ tiên"] .ghost > summary').click();
    const open = await items(s.page);
    assert.equal(open[4].open, true, 'expanded');
    assert.equal(open[4].toggle, 'Hiện 2 đời giữa', 'the closed label stays in the DOM');
    assert.ok(open[4].rows.every((x) => x.shown), 'the 2 middle generations show once expanded');
    await s.page.locator('section[aria-label="Tổ tiên"] .ghost > summary').click();
    assert.equal((await items(s.page))[4].open, false, 'and fold back');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('(b) a 3-generation line: no toggle, each person once', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openAt(browser, 'LS3', { persons: SHORT_PERSONS, rel: SHORT_REL, viewport: { width: 390, height: 844 } });
    await waitCard(s.page);
    const list = await items(s.page);
    assert.equal(list.some((x) => x.toggle !== undefined), false, 'no toggle');
    const names = list.flatMap((x) => (x.clan ? x.clan.map((c) => c.title) : x.tag ? [] : [plain(x.name)]));
    assert.deepEqual(names, ['Dương Văn Ba Đích', 'Dương Văn Hai', 'Dương Văn Nhất', 'Họ Dương'], 'person, father, root, then the global card (no national: no country on record)');
    assert.equal(new Set(names).size, names.length, 'no duplicates');
    assert.equal(await s.page.locator('section[aria-label="Tổ tiên"] .ghost').count(), 0, 'no fold anywhere');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('(c) a private cụ is redacted: the privacy label, no name, no gender stripe, a gray year bar', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openAt(browser, LINE_SUBJECT, { persons: linePrivate('LF4'), rel: LINE_REL, clans: CLANS, viewport: { width: 390, height: 844 } });
    await waitCard(s.page);
    const list = await items(s.page);
    const cu = list[3];
    assert.equal(cu.name, 'Riêng tư', 'the private cụ shows the privacy label');
    assert.match(cu.cls, /\bu\b/, 'a gray stripe (no m/f class)');
    assert.equal(cu.bar, true, 'a gray year bar in place of the years');
    assert.equal(cu.href !== '', true, 'still a link to his profile');
    const text = await s.page.locator('section[aria-label="Tổ tiên"]').innerText();
    assert.equal(text.includes('Dương Văn Bốn'), false, 'his name is not on the card');
    assert.ok(await s.page.locator('section[aria-label="Tổ tiên"] .redact[aria-label^="Riêng tư"]').count(), 'the label is there (the redacted slot\'s accessible name)');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('(d) 390 px: no horizontal overflow, every row and clan card inside the screen', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openAt(browser, LINE_SUBJECT, { persons: LINE_PERSONS, rel: LINE_REL, clans: CLANS, viewport: { width: 390, height: 844 } });
    await waitCard(s.page);
    await s.page.locator('section[aria-label="Tổ tiên"] .ghost > summary').click();
    const sw = await s.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, 'no horizontal page scroll (' + sw + ')');
    const out = await s.page.evaluate(() => [...document.querySelectorAll('section[aria-label="Tổ tiên"] .tn, section[aria-label="Tổ tiên"] .tsp, section[aria-label="Tổ tiên"] .tcard')]
      .map((el) => { const r = el.getBoundingClientRect(); return [el.className.split(' ')[0], Math.round(r.left), Math.round(r.right)]; })
      .filter(([, l, r]) => l < 0 || r > 390));
    assert.deepEqual(out, [], 'no row sticks out of the screen');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    if (SHOTS) {
      await shot(s.page, path.join(SHOTS, 'lineage-390-expanded.png'));
    }
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('screenshots: the collapsed card at 390 and 1600, the private ancestor at 390', { skip: skip || !SHOTS }, async () => {
  const browser = await launch();
  try {
    const m = await openAt(browser, LINE_SUBJECT, { persons: LINE_PERSONS, rel: LINE_REL, clans: CLANS, viewport: { width: 390, height: 844 } });
    await waitCard(m.page);
    await shot(m.page, path.join(SHOTS, 'lineage-390-collapsed.png'));
    await m.ctx.close();
    const w = await openAt(browser, LINE_SUBJECT, { persons: LINE_PERSONS, rel: LINE_REL, clans: CLANS, viewport: { width: 1600, height: 900 } });
    await waitCard(w.page);
    await shot(w.page, path.join(SHOTS, 'lineage-1600-collapsed.png'));
    await w.ctx.close();
    const p = await openAt(browser, LINE_SUBJECT, { persons: linePrivate('LF4'), rel: LINE_REL, clans: CLANS, viewport: { width: 390, height: 844 } });
    await waitCard(p.page);
    await shot(p.page, path.join(SHOTS, 'lineage-390-private.png'));
    await p.ctx.close();
  } finally { await browser.close(); }
});
