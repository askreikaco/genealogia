// E2E: a mother's own line in Tổ tiên. Bà kỵ (the mother of Ông kỵ) has a father, Võ Văn Chín, whose father Võ Văn Mười is the root
// of her line: under her a ghost row "Họ Võ · 2 đời" (closed by default) opens her father line in place, which ends with "Thủy tổ
// họ Võ". The main line keeps its own fold ("2 đời ẩn · 4 người", before the Thủy tổ). Mocked API (fixture _tothien-mock.js).
// GP_SHOT_DIR=<dir> also writes the 390 px dark screenshots (DPR 1).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');
const { SUBJECT, PERSONS, REL } = require('./_tothien-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

const openSubject = (browser, scheme = 'light') => open(browser, { role: 'guest', path: '#person/' + SUBJECT, persons: PERSONS, rel: REL, scheme, ready: 'section.relsec' });
const waitCard = (page) => page.waitForFunction(() => document.querySelector('section[aria-label="Tổ tiên"]')?.innerText.includes('Thủy tổ'), null, { timeout: 15000 });

// The top-level rows: "ghost:<label>" for a fold row, else the name.
const top = (page) => page.evaluate(() => [...document.querySelector('section[aria-label="Tổ tiên"] > ul.ped').children].map((li) => (li.classList.contains('ped-fold')
  ? { ghost: li.querySelector(':scope > details > summary .gh-closed').textContent.trim(), open: li.querySelector(':scope > details').open, tiles: li.querySelectorAll(':scope > details > summary .ghost-tile .crest-sq').length }
  : { name: li.querySelector('.calm-n').textContent.trim(), label: li.querySelector('.calm-s').textContent.trim(), d: +li.style.getPropertyValue('--d') })));
// Names of the rows on screen (every fold around them open), in DOM order.
const shownNames = (page) => page.evaluate(() => [...document.querySelectorAll('section[aria-label="Tổ tiên"] .calm-n:not(.ghost-n)')]
  .filter((n) => { let d = n.closest('details'); while (d) { if (!d.open) return false; d = d.parentElement?.closest('details'); } return true; })
  .map((n) => n.textContent.trim()));

test('Tổ tiên: a mother line folds under her in place; the main fold is unaffected', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openSubject(browser);
    const { page } = s;
    await waitCard(page);
    const t = await top(page);
    const brief = t.map((x) => (x.ghost ? `ghost:${x.ghost}` : x.name));
    assert.deepEqual(brief, ['Dương Văn Nhất', 'Dương Văn Nhì', 'Dương Văn Tam', 'Dương Văn Tứ', 'ghost:2 đời ẩn · 4 người', 'Dương Văn Thất',
      'Võ Thị Tư', 'ghost:Họ Võ · 2 đời', 'Võ Thị Ba', 'Võ Thị Nhì', 'Võ Thị Một'], 'collapsed: the main fold as before, the mother line behind a ghost under Bà kỵ');
    assert.equal(t.find((x) => x.ghost === '2 đời ẩn · 4 người').open, false, 'main fold closed');
    assert.equal(t.find((x) => x.ghost === '2 đời ẩn · 4 người').tiles, 3, 'main ghost: three overlapping mini crests');
    assert.equal(t.find((x) => x.ghost === 'Họ Võ · 2 đời').open, false, 'her ghost is closed by default');
    assert.deepEqual((await shownNames(page)).filter((x) => /Chín|Mười/.test(x)), [], 'her line is not on screen while closed');
    const geo = await page.evaluate(() => {
      const card = document.querySelector('section[aria-label="Tổ tiên"]');
      const row = [...card.querySelectorAll('a.calm')].find((a) => a.querySelector('.calm-n')?.textContent.trim() === 'Võ Thị Tư');
      const ghost = card.querySelectorAll('.ghost-row')[1];
      const cha = card.querySelector('a.calm');
      const step = card.querySelectorAll('a.calm')[1].getBoundingClientRect().left - cha.getBoundingClientRect().left;
      return { rowH: Math.round(row.getBoundingClientRect().height), ghostH: Math.round(ghost.getBoundingClientRect().height), rowX: Math.round(row.getBoundingClientRect().left), ghostX: Math.round(ghost.getBoundingClientRect().left), step: Math.round(step) };
    });
    assert.equal(geo.ghostH, geo.rowH, 'the ghost row is as tall as a person row');
    assert.ok(Math.abs(geo.ghostX - (geo.rowX + geo.step)) <= 1, `the ghost sits one indent under Bà kỵ (${geo.ghostX} vs ${geo.rowX}+${geo.step})`);

    const ghostSummary = page.locator('section[aria-label="Tổ tiên"] > ul.ped > li.ped-fold').nth(1).locator('> details > summary');
    await ghostSummary.click();
    const t2 = await top(page);
    assert.equal(t2.find((x) => x.ghost === 'Họ Võ · 2 đời').open, true, 'her ghost opens');
    assert.deepEqual(await shownNames(page), ['Dương Văn Nhất', 'Dương Văn Nhì', 'Dương Văn Tam', 'Dương Văn Tứ', 'Dương Văn Thất', 'Võ Thị Tư', 'Võ Văn Chín', 'Võ Văn Mười', 'Võ Thị Ba', 'Võ Thị Nhì', 'Võ Thị Một'],
      'expanded: her father and grandfather between her and Bà cụ; the main fold still closed');
    const inner = await page.evaluate(() => [...document.querySelectorAll('section[aria-label="Tổ tiên"] > ul.ped > li.ped-fold')[1].querySelectorAll('li')].map((x) => ({ d: +x.style.getPropertyValue('--d'), name: x.querySelector('.calm-n').textContent.trim(), label: x.querySelector('.calm-s').textContent.trim() })));
    assert.deepEqual(inner.map((x) => x.d), [5, 6], 'her father one indent under her, the Thủy tổ one deeper');
    assert.equal(inner[1].label, 'Thủy tổ họ Võ', 'her line ends with the Thủy tổ họ Võ');
    assert.equal(inner[0].name, 'Võ Văn Chín');
    assert.equal(t2.find((x) => x.ghost === '2 đời ẩn · 4 người').open, false, 'the main fold is unaffected');
    await ghostSummary.click();
    assert.deepEqual((await shownNames(page)).filter((x) => /Chín|Mười/.test(x)), [], 'folded back: her line hidden again');
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `no horizontal scroll (${sw})`);
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Tổ tiên: both folds open, the rows in place (main fold, then the mother line, then the wives)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openSubject(browser);
    const { page } = s;
    await waitCard(page);
    await page.locator('section[aria-label="Tổ tiên"] > ul.ped > li.ped-fold').nth(0).locator('> details > summary').click();
    await page.locator('section[aria-label="Tổ tiên"] > ul.ped > li.ped-fold').nth(1).locator('> details > summary').click();
    assert.deepEqual(await shownNames(page), ['Dương Văn Nhất', 'Dương Văn Nhì', 'Dương Văn Tam', 'Dương Văn Tứ',
      'Dương Văn Ngũ', 'Dương Văn Lục', 'Võ Thị Sáu', 'Võ Thị Năm', 'Dương Văn Thất',
      'Võ Thị Tư', 'Võ Văn Chín', 'Võ Văn Mười', 'Võ Thị Ba', 'Võ Thị Nhì', 'Võ Thị Một'], 'DOM order with both open');
    assert.equal(await page.locator('section[aria-label="Tổ tiên"] .ghost-row').nth(0).locator('.gh-open').innerText(), 'Thu gọn', 'the open main fold reads Thu gọn');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Tổ tiên: 390 px dark screenshots, folded and both open (DPR 1)', { skip: skip || !SHOTS }, async () => {
  const browser = await launch();
  try {
    const s = await openSubject(browser, 'dark');
    const { page } = s;
    await waitCard(page);
    const shot = async (file) => {
      await page.setViewportSize({ width: 390, height: 1400 });
      await page.evaluate(() => { for (const el of document.querySelectorAll('body *')) { const cs = getComputedStyle(el); if (cs.position === 'fixed' && el.getBoundingClientRect().bottom >= window.innerHeight - 2 && el.getBoundingClientRect().height < 120) el.style.visibility = 'hidden'; } });
      await page.locator('section[aria-label="Tổ tiên"]').screenshot({ path: path.join(SHOTS, file) });
    };
    await shot('mother-390-dark-folded.png');
    await page.locator('section[aria-label="Tổ tiên"] > ul.ped > li.ped-fold').nth(0).locator('> details > summary').click();
    await page.locator('section[aria-label="Tổ tiên"] > ul.ped > li.ped-fold').nth(1).locator('> details > summary').click();
    await shot('mother-390-dark-both-open.png');
    await s.ctx.close();
  } finally { await browser.close(); }
});
