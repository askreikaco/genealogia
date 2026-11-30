// E2E: the active filter tags (ui.js ltags / tag kind 'remove') are Carbon dismissible tags. Phone (390 px, lg): 32 px high;
// desktop with a pointer (1600 px, md): 24 px. Pill radius = half the height (no ellipse). The label and the close button are
// separate; the close button is >= 24 x 24 with an aria-label and removes its filter. Two or more active filters show
// "Xóa bộ lọc". Mocked API, no database. GP_SHOT_DIR=<dir> also writes the Lịch tags at 390 and 1600 px.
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

// two followed people with a giỗ date, so the Lịch list has rows under the "Người tôi theo dõi" filter
const PERSONS = [
  P('K1', { name: 'Dương Văn Một', sex: 'm', gen: 2, born: '1880', gio_lunar: '15/7' }),
  P('K2', { name: 'Dương Thị Hai', sex: 'f', gen: 2, born: '1885', gio_lunar: '3/8' }),
];
// the follows the Lịch page reads on a fresh device (migrated from the older localStorage key)
const FOLLOW = "try { localStorage.setItem('gp_follow', JSON.stringify(['K1','K2'])); } catch (e) {}";

// the active tag: its box, its label, its close button, its radius, its icon, and the colours of the blue tag tokens
const tagState = (page) => page.evaluate(() => {
  const probe = (v) => { const e = document.createElement('i'); e.style.background = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).backgroundColor; e.remove(); return c; };
  const t = document.querySelector('.ltags .tag.remove');
  if (!t) return null;
  const r = t.getBoundingClientRect(); const cs = getComputedStyle(t);
  const x = t.querySelector('.tag-close'); const xr = x ? x.getBoundingClientRect() : null;
  return {
    text: t.querySelector('.tag-lbl').textContent.trim(), h: r.height, radius: parseFloat(cs.borderTopLeftRadius),
    bg: cs.backgroundColor, blue: probe('--blue-b'), sep: !!x && x.parentElement === t && !t.querySelector('.tag-lbl').contains(x),
    closeLabel: x ? x.getAttribute('aria-label') : null, closeTag: x ? x.tagName : null,
    closeW: xr ? xr.width : 0, closeH: xr ? xr.height : 0, closeSvg: x ? x.querySelectorAll('svg').length : 0,
    closeSvgW: x ? x.querySelector('svg').getBoundingClientRect().width : 0,
    icon: t.querySelector('.tag-ico') ? t.querySelector('.tag-ico').getBoundingClientRect().height : 0,
  };
});

test('phone 390: the Lịch filter tag is 32 px, a pill (radius <= half the height), with a separate close button of >= 24 px', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#lich', persons: PERSONS, viewport: { width: 390, height: 844 }, scheme: 'light', init: FOLLOW, ready: '.ltags .tag.remove' });
    await s.page.waitForSelector('.ltags .tag.remove', { timeout: 15000 });
    const st = await tagState(s.page);
    assert.ok(Math.abs(st.h - 32) <= 1, 'height 32 +-1 on phone: ' + st.h);
    assert.ok(st.radius <= st.h / 2, 'radius <= half the height (no ellipse): ' + st.radius + ' vs ' + st.h);
    assert.equal(st.text, 'Người tôi theo dõi (2)', 'the label, without the close glyph');
    assert.equal(st.bg, st.blue, 'the blue tag token');
    assert.equal(st.closeTag, 'BUTTON', 'the close control is a button');
    assert.ok(st.sep, 'the close button is a separate element after the label');
    assert.ok(st.closeW >= 24 && st.closeH >= 24, 'close hit area >= 24x24: ' + st.closeW + 'x' + st.closeH);
    assert.equal(st.closeLabel, 'Bỏ lọc Người tôi theo dõi (2)', 'aria-label names the filter');
    assert.equal(st.closeSvg, 1, 'the close glyph is an svg icon');
    assert.equal(Math.round(st.closeSvgW), 16, 'the close icon is 16 px');
    assert.equal(Math.round(st.icon), 16, 'the leading star is 16 px');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    if (SHOTS) await s.page.locator('.ltags').first().screenshot({ path: path.join(SHOTS, 'ftag-390-after.png') });
    await s.page.locator('.ltags .tag-close').click();
    await s.page.waitForFunction(() => !document.querySelector('.ltags .tag.remove'), null, { timeout: 8000 });
    assert.equal(await s.page.locator('.ltags .tag.remove').count(), 0, 'the close button removes the filter');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('desktop 1600: the Lịch filter tag is 24 px, a pill, and the close button removes it', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#lich', persons: PERSONS, viewport: { width: 1600, height: 900 }, scheme: 'light', init: FOLLOW, ready: '.ltags .tag.remove' });
    await s.page.waitForSelector('.ltags .tag.remove', { timeout: 15000 });
    const st = await tagState(s.page);
    assert.ok(Math.abs(st.h - 24) <= 1, 'height 24 +-1 on desktop: ' + st.h);
    assert.ok(st.radius <= st.h / 2, 'radius <= half the height: ' + st.radius + ' vs ' + st.h);
    assert.ok(st.closeW >= 24 && st.closeH >= 24, 'close hit area >= 24x24 on desktop too: ' + st.closeW + 'x' + st.closeH);
    assert.equal(st.bg, st.blue, 'the blue tag token');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    if (SHOTS) await s.page.locator('.ltags').first().screenshot({ path: path.join(SHOTS, 'ftag-1600-after.png') });
    await s.page.locator('.ltags .tag-close').click();
    await s.page.waitForFunction(() => !document.querySelector('.ltags .tag.remove'), null, { timeout: 8000 });
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('two or more active filters show "Xóa bộ lọc" at the end; one filter shows none', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#lich', persons: PERSONS, viewport: { width: 1600, height: 900 }, scheme: 'light', init: FOLLOW, ready: '.ltags .tag.remove' });
    await s.page.waitForSelector('.ltags .tag.remove', { timeout: 15000 });
    assert.equal(await s.page.locator('.ltags button', { hasText: 'Xóa bộ lọc' }).count(), 0, 'one filter: no clear link');
    // two filters at once: the shared renderer (ui.js) on the same page
    const two = await s.page.evaluate(async () => {
      const { ltags } = await import('/js/ui.js');
      const host = document.createElement('div'); host.id = 'two-host'; host.innerHTML = ltags([['a', 'Dòng họ: Dương', ''], ['b', 'Đời 3']]);
      document.querySelector('main').prepend(host);
      const tags = [...host.querySelectorAll('.tag.remove')];
      return { n: tags.length, last: host.querySelector('.ltags > :last-child').textContent.trim(), gap: getComputedStyle(host.querySelector('.ltags')).rowGap };
    });
    assert.equal(two.n, 2, 'two tags rendered');
    assert.equal(two.last, 'Xóa bộ lọc', 'the clear link is at the end');
    assert.equal(two.gap, '8px', 'tags wrap with --sp-3 gaps');
    await s.ctx.close();
  } finally { await browser.close(); }
});
