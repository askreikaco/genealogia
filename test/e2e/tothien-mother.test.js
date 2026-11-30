// E2E: the mother is not a line in Tổ tiên (lineage list, owner 2026-11-30): she shows as the spouse row "Vợ …" under her husband's
// card, and the mother's own father line (Bà kỵ's father TV1 and his father TV2) is not drawn. Mocked API (no database; fixture
// _tothien-mock.js with the mother's line). The subject's father line is the same as in tothien-root.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');
const { SUBJECT, PERSONS, REL } = require('./_tothien-mock');

let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

test('Bà kỵ (the wife of Tứ) is the spouse row under Tứ; her father line is not in the card', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#person/' + SUBJECT, persons: PERSONS, rel: REL, ready: 'section.relsec' });
    await s.page.waitForSelector('section[aria-label="Tổ tiên"] > ul.lin > li', { timeout: 15000 });
    const text = await s.page.locator('section[aria-label="Tổ tiên"]').innerText();
    assert.ok(text.includes('Võ Thị Một'), 'the wife of the nearest father (Nhất) is her spouse row');
    assert.equal(text.includes('Võ Văn Chín') || text.includes('Võ Văn Mười'), false, 'the wife\'s father line is not drawn');
    assert.equal(text.includes('Họ Võ'), false, 'no ghost row for a mother line');
    const spouseRows = await s.page.$$eval('section[aria-label="Tổ tiên"] > ul.lin > li > .tsp', (xs) => xs.map((x) => x.querySelector('.tsl').textContent.trim()));
    assert.ok(spouseRows.length >= 1 && spouseRows.every((l) => l === 'Vợ' || l === 'Chồng'), 'spouse rows are labelled Vợ / Chồng');
    assert.deepEqual(s.log.errors, [], 'no page errors');
    await s.ctx.close();
  } finally { await browser.close(); }
});
