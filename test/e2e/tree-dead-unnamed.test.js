// E2E: a dead person with no name, whose birth year is only estimated, on the tree chart card. The title line reads
// "Chưa rõ tên" (never empty), the meta is short ("Bà · ≈1915–2000": no "sinh", "mất" or "ước tính"), and the meta text
// lies inside the card rect at 390 and 1280. Mocked API, no database.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/tree-dead-unnamed.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { setBase, open, P } = require('./_form-mock');

const PERSONS = [
  P('PAR', { name: 'Dương Văn Tổ', sex: 'm', gen: 1, born: '1850', died: '1900' }),
  P('UN', { name: '', sex: 'f', gen: 2, parent: 'PAR', died: '1950' }), // dead, no name, no birth year
];
const PC = (id, parent, child) => ({ id, parent_id: parent, child_id: child, kind: 'ruot', birth_order: 1, private: false });
const REL = { source: 'table', parent_child: [PC(1, 'PAR', 'UN')], couple: [] };

let srv;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; setBase(w.base); });
test.after(() => { srv?.close(); });

// 1280: the desktop chart card (svg.tchart), the meta inside the card rect. 390: the chart is not drawn (the phone Cây list):
// the unnamed row reads "Chưa rõ tên" and the page does not scroll sideways.
test('desktop tree card (1280): title "Chưa rõ tên", short meta, meta text inside the card rect', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#tree', persons: PERSONS, rel: REL, ready: 'svg.tchart', viewport: { width: 1280, height: 900 } });
    await s.page.waitForSelector('svg.tchart g.cbx[data-sel="UN"]', { timeout: 15000 });
    const card = await s.page.evaluate(() => {
      const g = document.querySelector('svg.tchart g.cbx[data-sel="UN"]');
      const box = g.querySelector('rect.b').getBoundingClientRect();
      const title = g.querySelector('text.cn').textContent.trim();
      const meta = g.querySelector('text.cm').textContent.trim();
      const mb = g.querySelector('text.cm').getBoundingClientRect();
      return { title, meta, inside: mb.left >= box.left - 0.5 && mb.right <= box.right + 0.5 && mb.top >= box.top - 0.5 && mb.bottom <= box.bottom + 0.5, box: [box.left, box.right], mb: [mb.left, mb.right] };
    });
    assert.equal(card.title, 'Chưa rõ tên', 'the title line is the unnamed label');
    assert.match(card.meta, /^Bà · ≈\d{4}–1950$/, 'short meta: ' + card.meta);
    assert.doesNotMatch(card.meta, /sinh|mất|ước tính/, 'no words on the card');
    assert.ok(card.inside, 'the meta text is inside the card rect: ' + JSON.stringify(card));
    assert.deepEqual(s.log.errors, [], 'no page errors');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('phone tree (390): the unnamed person reads "Chưa rõ tên" and the page does not scroll sideways', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#tree', persons: PERSONS, rel: REL, ready: 'main', viewport: { width: 390, height: 844 } });
    await s.page.waitForFunction(() => /Chưa rõ tên/.test(document.querySelector('#main')?.innerText || ''), null, { timeout: 15000 });
    const sideways = await s.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(sideways, false, 'no horizontal scroll at 390');
    assert.deepEqual(s.log.errors, [], 'no page errors');
    await s.ctx.close();
  } finally { await browser.close(); }
});
