// E2E: the quick filters of the list toolbar are REIKA DS Toolbar chips: Carbon tags used as toggle buttons, md (24 px).
// Desktop: they sit in their own row under the search row. Gray when off, blue when on (aria-pressed, the blue tag token);
// no icon inside. Phone: the toolbar has no chip row; the same filters are in the filter sheet. Mocked API, no database.
// GP_SHOT_DIR=<dir> also writes the Dòng đời toolbar at 1600 and 390 px.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open, P } = require('./_form-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

const PERSONS = [
  P('K0', { name: 'Dương Văn Tổ', sex: 'm', gen: 1, born: '1850' }),
  P('K1', { name: 'Dương Văn Một', sex: 'm', gen: 2, parent: 'K0', born: '1880' }),
];
// the chips, their state, height, background, and icons; token colours read from the page's own tokens
const chipState = (page) => page.evaluate(() => {
  const probe = (v) => { const e = document.createElement('i'); e.style.background = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).backgroundColor; e.remove(); return c; };
  return {
    blue: probe('--blue-b'), gray: probe('--gray-b'),
    chips: [...document.querySelectorAll('.lq button.rds-tag--button')].map((b) => ({
      text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), h: b.getBoundingClientRect().height,
      bg: getComputedStyle(b).backgroundColor, border: getComputedStyle(b).borderTopColor, svg: b.querySelectorAll('svg').length,
    })),
    row: (() => { const lq = document.querySelector('.lq'); const srch = document.querySelector('.lbar .srch'); return lq && srch ? { lqTop: lq.getBoundingClientRect().top, srchBottom: srch.getBoundingClientRect().bottom } : null; })(),
  };
});

test('desktop Dòng đời: four chips in their own row under the search, DS md height (32 px), on and off differ, no icon, aria-pressed', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#person/K1?tab=life', persons: PERSONS, viewport: { width: 1600, height: 900 }, scheme: 'light', ready: '.lq' });
    await s.page.waitForSelector('.lq button.rds-tag--button', { timeout: 15000 });
    const st = await chipState(s.page);
    assert.deepEqual(st.chips.map((c) => c.text), ['Gia đình', 'Con cháu', 'Lịch sử', 'Có nguồn'], 'the four quick filters');
    assert.ok(st.chips.every((c) => c.h <= 33), 'chip height is the DS md tag (32 px, was 24 px before the DS tag): ' + st.chips.map((c) => c.h).join(','));
    // defaults (TL_DEFAULT): Gia đình, Con cháu and Lịch sử are on; Có nguồn is off
    assert.deepEqual(st.chips.map((c) => c.pressed), ['true', 'true', 'true', 'false'], 'each chip has aria-pressed, the defaults');
    const onB = new Set(st.chips.filter((c) => c.pressed === 'true').map((c) => c.border)), offB = new Set(st.chips.filter((c) => c.pressed === 'false').map((c) => c.border));
    assert.equal(onB.size, 1, 'the on chips share one DS accent border'); assert.equal(offB.size, 1, 'the off chip has the DS plain border'); assert.notDeepEqual([...onB], [...offB], 'on and off differ by border');
    assert.ok(st.chips.every((c) => c.svg === 0), 'no svg icon inside a chip');
    assert.ok(st.row && st.row.lqTop >= st.row.srchBottom - 1, 'chips row sits under the search row');
    await s.page.locator('.lq button.rds-tag--button', { hasText: 'Có nguồn' }).click();
    const after = await chipState(s.page);
    const src = after.chips.find((c) => c.text === 'Có nguồn');
    assert.equal(src.pressed, 'true', 'the selected chip is aria-pressed');
    assert.equal(src.border, after.chips.find((c) => c.pressed === 'true' && c.text !== src.text).border, 'the selected chip has the same DS accent border as the other selected chips');
    assert.deepEqual(after.chips.filter((c) => c.text !== 'Có nguồn').map((c) => c.pressed), ['true', 'true', 'true'], 'the others keep their state');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    if (SHOTS) await s.page.locator('.lbar').first().screenshot({ path: path.join(SHOTS, 'life-1600-light.png') });
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('phone Dòng đời: no chip row in the toolbar (the filters are in the sheet), no page horizontal scroll', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#person/K1?tab=life', persons: PERSONS, viewport: { width: 390, height: 844 }, scheme: 'light', ready: '.lbar' });
    await s.page.waitForSelector('.lbar', { timeout: 15000 });
    assert.equal(await s.page.locator('.lq').count(), 0, 'no chip row on phone');
    const sw = await s.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, 'no horizontal scroll (' + sw + ')');
    if (SHOTS) await s.page.locator('.lbar').first().screenshot({ path: path.join(SHOTS, 'life-390-light.png') });
    await s.ctx.close();
  } finally { await browser.close(); }
});
