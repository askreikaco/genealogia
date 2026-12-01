// E2E: Tổ tiên on the profile's Thông tin tab (lineage list, owner 2026-11-30) for a 7-generation father line. The subject SUB
// (đời 8): the nearest 3 (cha, ông, cụ), then the toggle "Hiện 3 đời giữa" (collapsed; its rows show when opened), "Cây này", the
// root (Thủy tổ, đời 1), then the global card. Mocked API (no database; fixture _tothien-mock.js without the mother's line).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');
const { SUBJECT, PERSONS_NO_MOTHER_LINE: PERSONS, NO_MOTHER_LINE: REL } = require('./_tothien-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

const plain = (t) => String(t || '').replace(/^(Ông|Bà)( \d+)? · /, '').trim();
const items = (page) => page.evaluate(() => [...document.querySelectorAll('section[aria-label="Tổ tiên"] > ul.lin > li')].map((li) => {
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  if (li.classList.contains('lin-fold')) {
    const g = li.querySelector(':scope > details.ghost');
    return { toggle: txt(g.querySelector('.gh-closed')), open: g.open,
      rows: [...g.querySelectorAll('.ghost-body > ul.lin > li > .tn')].map((tn) => ({ name: txt(tn.querySelector('b')), d: +tn.style.getPropertyValue('--d') })) };
  }
  if (li.classList.contains('lin-tag')) return { tag: txt(li.querySelector('.tgen')) };
  if (li.classList.contains('lin-clan')) return { clan: [...li.querySelectorAll('a.tcard b')].map(txt) };
  const tn = li.querySelector(':scope > .tn');
  return { name: txt(tn.querySelector('b')), d: +tn.style.getPropertyValue('--d'), label: txt(tn.querySelector('.sub')), link: !!tn.querySelector('a') };
}));

test('a 7-generation line: the nearest 3, a collapsed toggle over the middle 3, Cây này, the Thủy tổ last, then the clan card', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#person/' + SUBJECT, persons: PERSONS, rel: REL, ready: 'section.relsec' });
    await s.page.waitForSelector('section[aria-label="Tổ tiên"] > ul.lin > li', { timeout: 15000 });
    const list = await items(s.page);
    assert.deepEqual(list.map((x) => x.name ? plain(x.name) : x.toggle ? x.toggle : x.tag ? 'tag' : 'clan:' + x.clan.join('|')), [
      'Dương Thị Hậu', 'Dương Văn Nhất', 'Dương Văn Nhì', 'Dương Văn Tam', 'Hiện 3 đời giữa', 'tag', 'Dương Văn Thất', 'clan:Họ Dương'], 'the lineage order');
    assert.equal(list[0].link, false, 'the person is not a link');
    assert.equal(list[1].link, true, 'the nearest ancestor is a link');
    assert.deepEqual([list[1].d, list[3].d, list[6].d, list[0].d], [6, 4, 0, 7], 'one step to the left per generation; the Thủy tổ at depth 0');
    assert.match(list[6].label, /Đời 1/, 'the root names its generation');
    assert.equal(list[4].open, false, 'the toggle is collapsed');
    assert.deepEqual(list[4].rows.map((r) => [plain(r.name), r.d]), [['Dương Văn Tứ', 3], ['Dương Văn Ngũ', 2], ['Dương Văn Lục', 1]], 'the middle rows, behind the toggle');
    await s.page.locator('section[aria-label="Tổ tiên"] .ghost > summary').click();
    assert.equal((await items(s.page))[4].open, true, 'expanded in place');
    const sw = await s.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, `no horizontal scroll (${sw})`);
    assert.deepEqual(s.log.errors, [], 'no page errors');
    await s.ctx.close();
  } finally { await browser.close(); }
});
