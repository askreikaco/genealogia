// E2E: Tổ tiên on the profile's Thông tin tab ends with the Thủy tổ (the root of the direct father line), and the generations
// between the visible part and the root fold IN PLACE: "N đời ẩn · M người" sits right above the Thủy tổ, expanding inserts the
// hidden rows between them in DOM and visual order (with their indents and wives), and "Thu gọn" folds them back. Mocked API
// (no database; fixture _tothien-mock.js without Bà kỵ's father line). GP_SHOT_DIR=<dir> also writes the 390 px dark folded and expanded screenshots.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');
const { SUBJECT, PERSONS_NO_MOTHER_LINE: PERSONS, NO_MOTHER_LINE: REL } = require('./_tothien-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const { startWeb } = require('./_e2e-harness');
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

const openSubject = (browser) => open(browser, { role: 'guest', path: '#person/' + SUBJECT, persons: PERSONS, rel: REL, ready: 'section.relsec' });
const waitCard = (page) => page.waitForFunction(() => document.querySelector('section[aria-label="Tổ tiên"]')?.innerText.includes('Thủy tổ'), null, { timeout: 15000 });

// The chain as the top-level rows of the Tổ tiên list: a fold row reports its state and the rows inside it.
const chain = (page) => page.evaluate(() => {
  const ul = document.querySelector('section[aria-label="Tổ tiên"] > ul.ped');
  const vis = (el) => { const d = el.closest('details'); return !!d && d.open; };
  return [...ul.children].map((li) => {
    if (li.classList.contains('ped-fold')) {
      const d = li.querySelector(':scope > details');
      return { fold: true, label: d.querySelector('summary .gh-closed').textContent.trim(), open: d.open,
        inner: [...d.querySelectorAll('li')].map((x) => ({ d: +x.style.getPropertyValue('--d'), name: x.querySelector('.calm-n').textContent.trim(), label: x.querySelector('.calm-s').textContent.trim(), shown: vis(x), x: Math.round(x.querySelector('.calm').getBoundingClientRect().left), top: Math.round(x.getBoundingClientRect().top) })) };
    }
    return { name: li.querySelector('.calm-n').textContent.trim(), label: li.querySelector('.calm-s').textContent.trim(), d: +li.style.getPropertyValue('--d'), x: Math.round(li.querySelector('.calm').getBoundingClientRect().left), top: Math.round(li.getBoundingClientRect().top) };
  });
});

test('Tổ tiên: fold row and Thủy tổ in place after Tứ, hidden rows between them, expand and fold back', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openSubject(browser);
    const { page } = s;
    await waitCard(page);
    const c = await chain(page);
    assert.equal(c.filter((x) => x.fold).length, 1, 'one fold row');
    const foldIdx = c.findIndex((x) => x.fold);
    assert.equal(foldIdx, 4, 'the fold row comes right after Tứ (the fourth generation)');
    assert.deepEqual(c.slice(0, 4).map((r) => [r.d, r.name, r.label]), [
      [1, 'Dương Văn Nhất', 'Cha'], [2, 'Dương Văn Nhì', 'Ông nội'], [3, 'Dương Văn Tam', 'Ông cụ'], [4, 'Dương Văn Tứ', 'Ông kỵ'],
    ], 'Cha, Ông nội, Ông cụ, Ông kỵ');
    const root = c[foldIdx + 1];
    assert.deepEqual([root.name, root.label, root.d], ['Dương Văn Thất', 'Thủy tổ · Đời 1', 5], 'the Thủy tổ right after the fold row, one indent deeper than Ông kỵ');
    assert.deepEqual(c.slice(foldIdx + 2).map((r) => [r.d, r.name, r.label]), [
      [4, 'Võ Thị Tư', 'Bà kỵ'], [3, 'Võ Thị Ba', 'Bà cụ'], [2, 'Võ Thị Nhì', 'Bà nội'], [1, 'Võ Thị Một', 'Mẹ'],
    ], 'then the wives as before, Bà kỵ first');
    assert.equal(c.length, 10, 'ten top-level rows');
    const fold = c[foldIdx];
    assert.equal(fold.label, '2 đời ẩn · 4 người', 'the fold names generations 5 and 6 and counts four people');
    assert.equal(fold.open, false, 'folded by default');
    assert.deepEqual(fold.inner.map((x) => x.name), ['Dương Văn Ngũ', 'Dương Văn Lục', 'Võ Thị Sáu', 'Võ Thị Năm'], 'hidden rows in walk order');
    assert.deepEqual(fold.inner.map((x) => x.d), [5, 6, 6, 5], 'their generations: 5, 6, 6, 5');
    assert.ok(fold.inner.every((x) => !x.shown), 'hidden rows are not shown while folded');
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `no horizontal scroll (${sw})`);

    const summary = page.locator('section[aria-label="Tổ tiên"] .ped-fold > details > summary').first();
    await summary.click();
    const open = await chain(page);
    const f2 = open.find((x) => x.fold);
    assert.equal(f2.open, true, 'expanded in place');
    assert.ok(f2.inner.every((x) => x.shown), 'hidden rows are shown once expanded');
    const order = await page.evaluate(() => [...document.querySelectorAll('section[aria-label="Tổ tiên"] .calm-n:not(.ghost-n)')].map((x) => x.textContent.trim()));
    assert.deepEqual(order, ['Dương Văn Nhất', 'Dương Văn Nhì', 'Dương Văn Tam', 'Dương Văn Tứ',
      'Dương Văn Ngũ', 'Dương Văn Lục', 'Võ Thị Sáu', 'Võ Thị Năm', 'Dương Văn Thất',
      'Võ Thị Tư', 'Võ Thị Ba', 'Võ Thị Nhì', 'Võ Thị Một'], 'DOM order: fold block (hidden, then Thủy tổ) between Tứ and Bà kỵ');
    const topNames = open.filter((x) => !x.fold).map((x) => x.name);
    assert.deepEqual(topNames, ['Dương Văn Nhất', 'Dương Văn Nhì', 'Dương Văn Tam', 'Dương Văn Tứ', 'Dương Văn Thất', 'Võ Thị Tư', 'Võ Thị Ba', 'Võ Thị Nhì', 'Võ Thị Một'],
      'top level: the hidden rows live inside the fold');
    const visible = open.slice(0, open.findIndex((x) => x.fold));
    const thuyTo = open.find((x) => x.name === 'Dương Văn Thất');
    const rows = [...visible, ...f2.inner, thuyTo, ...open.slice(open.findIndex((x) => x.name === 'Dương Văn Thất') + 1)];
    assert.ok(rows.every((r, i) => i === 0 || r.top > rows[i - 1].top), 'visual order: rows go down the page in DOM order');
    const step = visible[1].x - visible[0].x;
    assert.ok(step > 0, 'indent steps grow with the generation');
    assert.ok(Math.abs(thuyTo.x - (visible[3].x + step)) <= 1, 'Thủy tổ one indent deeper than Tứ');
    for (const r of rows.filter((r) => r.name)) assert.ok(Math.abs(r.x - (visible[0].x + (r.d - 1) * step)) <= 1, `${r.name}: indent of generation ${r.d} (${r.x} px)`);
    assert.equal(f2.inner[0].x, f2.inner[3].x, 'Ngũ and his wife Năm sit at the same indent');
    assert.equal(f2.inner[1].x, f2.inner[2].x, 'Lục and his wife Sáu sit at the same indent');
    assert.equal(open.at(-1).name, 'Võ Thị Một', 'the last wife is the last row, as before');
    const sw2 = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw2 <= 390, `no horizontal scroll expanded (${sw2})`);

    await summary.click();
    const back = await chain(page);
    const f3 = back.find((x) => x.fold);
    assert.equal(f3.open, false, 'folded back');
    assert.equal(f3.label, '2 đời ẩn · 4 người', 'the label is back');
    assert.ok(f3.inner.every((x) => !x.shown), 'hidden rows hidden again');
    assert.equal(back[back.findIndex((x) => x.fold) + 1].label, 'Thủy tổ · Đời 1', 'the Thủy tổ still right after the fold row');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Tổ tiên: 390 px dark screenshots, folded and expanded (DPR 1)', { skip: skip || !SHOTS }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#person/' + SUBJECT, persons: PERSONS, rel: REL, scheme: 'dark', ready: 'section.relsec' });
    await waitCard(s.page);
    const shot = async (file) => {
      await s.page.setViewportSize({ width: 390, height: 1400 });
      await s.page.evaluate(() => { for (const el of document.querySelectorAll('body *')) { const cs = getComputedStyle(el); if (cs.position === 'fixed' && el.getBoundingClientRect().bottom >= window.innerHeight - 2 && el.getBoundingClientRect().height < 120) el.style.visibility = 'hidden'; } });
      await s.page.locator('section[aria-label="Tổ tiên"]').screenshot({ path: path.join(SHOTS, file) });
    };
    await shot('tothien-390-dark-folded.png');
    await s.page.locator('section[aria-label="Tổ tiên"] .ped-fold > details > summary').first().click();
    await shot('tothien-390-dark-expanded.png');
    await s.ctx.close();
  } finally { await browser.close(); }
});
