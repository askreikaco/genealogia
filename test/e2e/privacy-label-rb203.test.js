// E2E: a hidden (private) living person on the tree chart card (guest). The title line is a lock and a grey bar (no text in
// the page), the card's aria-label is the privacy notice, and the sex of a hidden person is not drawn. Mocked API, no database.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/privacy-label-rb203.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { setBase, open, P } = require('./_form-mock');

const PERSONS = [
  P('PAR', { name: 'Dương Văn Tổ', sex: 'm', gen: 1, born: '1850', died: '1900' }),
  P('HID', { name: '', private: true, gen: 2, parent: 'PAR' }), // a living person hidden from this guest: no name, no sex
];
const PC = (id, parent, child) => ({ id, parent_id: parent, child_id: child, kind: 'ruot', birth_order: 1, private: false });
const REL = { source: 'table', parent_child: [PC(1, 'PAR', 'HID')], couple: [] };

let srv;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; setBase(w.base); });
test.after(() => { srv?.close(); });

test('hidden person card (1280): a lock and a bar in place of the name, the notice as the label, no sex class', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#tree', persons: PERSONS, rel: REL, ready: 'svg.tchart', viewport: { width: 1280, height: 900 } });
    await s.page.waitForSelector('svg.tchart g.cbx[data-sel="HID"]', { timeout: 15000 });
    const card = await s.page.evaluate(() => {
      const g = document.querySelector('svg.tchart g.cbx[data-sel="HID"]');
      return {
        redact: !!g.querySelector('g.redact-svg path.rdx-lock') && !!g.querySelector('rect.rdx-name'),
        noNameText: !g.querySelector('text.cn'),
        aria: g.getAttribute('aria-label') || '',
        cls: g.getAttribute('class'),
        html: g.outerHTML,
      };
    });
    assert.equal(card.redact, true, 'the lock and the name bar are drawn');
    assert.equal(card.noNameText, true, 'no text line for the hidden name');
    assert.match(card.aria, /^Riêng tư — /, 'the label is the privacy notice: ' + card.aria);
    assert.doesNotMatch(card.cls, /\b(m|f)\b/, 'no gender class for a hidden person');
    assert.deepEqual(s.log.errors, [], 'no page errors');
    await s.ctx.close();
  } finally { await browser.close(); }
});
