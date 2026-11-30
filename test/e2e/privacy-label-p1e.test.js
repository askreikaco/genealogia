// E2E (P1e): a hidden person is redacted, not named. Signed out, a hidden living relative shows a lock and a fixed-width grey
// bar in place of the name (no text in the page; the notice is the accessible name), in Quan hệ, Tổ tiên, lists and the tree
// chart. A visible record with no name reads "Chưa rõ tên" with a person outline. Never "(chưa có tên)". Mocked API, no DB.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] node --test test/e2e/privacy-label-p1e.test.js
// GP_SHOT_DIR=<dir> also writes the Quan hệ card at 390.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open, P } = require('./_form-mock');

const NOTICE = 'Riêng tư — Đăng nhập bằng tài khoản thành viên dòng họ để xem';
const HINT = 'Đăng nhập bằng tài khoản thành viên dòng họ để xem';
let srv;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
});
test.after(() => { srv?.close(); });

// The hidden people carry no sex (the server sends none to a guest).
// A0 (dead, visible) -> SUB (dead, visible, the profile opened) -> HID2 (hidden living) -> GRAND (dead, visible).
// HID1 (hidden living) shares A0 with SUB; UNN (visible, no name) is SUB's child.
const PERSONS = [
  P('A0', { name: 'Dương Văn Tổ', sex: 'm', gen: 1, born: '1850', died: '1920' }),
  P('SUB', { name: 'Dương Văn Cha', sex: 'm', gen: 2, parent: 'A0', born: '1880', died: '1950' }),
  P('HID1', { name: '', gen: 2, parent: 'A0', hidden_living: true, private: true }),
  P('HID2', { name: '', gen: 3, parent: 'SUB', hidden_living: true, private: true }),
  P('UNN', { name: '', sex: 'f', gen: 3, parent: 'SUB', died: '2000' }),
  P('GRAND', { name: 'Dương Văn Cháu', sex: 'm', gen: 4, parent: 'HID2', born: '1990', died: '2010' }),
];
// the server sends no kind (ruột, nuôi…) for a link to a hidden person, and no sex for the person
const pc = (id, parent, child, kind = 'ruot') => ({ id, parent_id: parent, child_id: child, kind, birth_order: 1, private: false });
const REL = { source: 'table', parent_child: [pc(1, 'A0', 'SUB'), pc(2, 'A0', 'HID1', ''), pc(3, 'SUB', 'HID2', ''), pc(4, 'SUB', 'UNN'), pc(5, 'HID2', 'GRAND')], couple: [] };

// Every avatar in the page: a lock or outline (no letter), and no bracket in the crest letters.
const avatars = (page) => page.evaluate(() => [...document.querySelectorAll('#main .crest-sq')].map((el) => ({
  neutral: el.classList.contains('ph-tile'), ch: el.querySelector('.crest-ch')?.textContent.trim() || '',
})));

test('signed out: Quan hệ redacts a hidden name (bar + lock, notice as the accessible name); a visible unnamed person reads Chưa rõ tên', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#person/SUB', persons: PERSONS, rel: REL, ready: 'section.relsec' });
    await s.page.waitForFunction(() => document.querySelectorAll('section.relsec .redact').length >= 2, null, { timeout: 15000 });
    const rel = await s.page.locator('section.relsec').innerText();
    const main = await s.page.locator('#main').innerText();
    assert.equal(await s.page.locator('section.relsec .redact-name').count(), 2, 'two hidden names are bars');
    assert.equal(await s.page.locator(`section.relsec .redact[role=img][aria-label="${NOTICE}"]`).count(), 2, 'the notice is the accessible name');
    // the phone notice (one line per card, with its lock and "Riêng tư — ") is not a row: the rows carry bars only
    assert.doesNotMatch(await s.page.locator('#relbody').evaluate((el) => [...el.querySelectorAll('.calm-row, .calm, a, button')].map((x) => x.innerText).join('\n')), /Riêng tư/, 'no privacy label as text in the rows: bars only');
    const mainHtml = await s.page.locator('#relbody').evaluate((el) => { const c = el.cloneNode(true); c.querySelectorAll('.relnotice').forEach((n) => n.remove()); return c.innerHTML; }); // the rows (the phone notice is not a row)
    assert.doesNotMatch(mainHtml.replace(/aria-label="[^"]*"/g, ''), /Riêng tư/, 'no privacy label in the page markup outside the aria-label');
    assert.match(rel, /Chưa rõ tên/, 'the visible unnamed person reads Chưa rõ tên');
    assert.doesNotMatch(main, /chưa có tên/i, 'no "(chưa có tên)" on the page');
    // a hidden person's row: no kin word that implies a gender or a kind, and no gender mark or colour
    const hiddenRows = await s.page.evaluate(() => [...document.querySelectorAll('section.relsec .calm')].filter((a) => a.querySelector('.redact')).map((a) => ({
      text: a.innerText, sex: a.querySelectorAll('.sx, .sx.m, .sx.f').length, gender: [...a.querySelectorAll('*')].some((el) => /\b(m|f)\b/.test(el.getAttribute('class') || '')),
    })));
    assert.equal(hiddenRows.length, 2, 'two hidden rows');
    for (const r of hiddenRows) {
      assert.doesNotMatch(r.text, /ruột|nuôi|Ông|Bà|trai|gái/, 'no gendered or kind word in a hidden row: ' + r.text);
      assert.equal(r.sex, 0, 'no gender mark in a hidden row');
      assert.equal(r.gender, false, 'no gender colour class in a hidden row');
    }
    assert.ok(hiddenRows.some((r) => /Thứ 1/.test(r.text) || /Con/.test(r.text)), 'the relation info stays: ' + JSON.stringify(hiddenRows.map((r) => r.text)));
    const widths = await s.page.evaluate(() => [...document.querySelectorAll('section.relsec .redact-name .redact-bar')].map((b) => Math.round(b.getBoundingClientRect().width)));
    assert.ok(widths.length === 2 && widths[0] === widths[1], 'bar widths are fixed and equal for both hidden people: ' + widths);
    const av = await avatars(s.page);
    assert.ok(av.every((a) => !/[()\[\]]/.test(a.ch)), 'no avatar letter from a bracket: ' + JSON.stringify(av));
    assert.ok(av.filter((a) => a.neutral).length >= 1, 'the unnamed row has the outline: ' + JSON.stringify(av));
    assert.ok(!/con của Riêng tư|con của \(/.test(rel), 'a hidden parent is not named in a subtitle');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    if (SHOTS) {
      await s.page.locator('section.relsec').scrollIntoViewIfNeeded();
      await s.page.screenshot({ path: path.join(SHOTS, 'quan-he-redact-390.png') });
    }
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('signed out: Tổ tiên shows the hidden ancestor as a redacted bar, not a name', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#person/GRAND', persons: PERSONS, rel: REL, ready: 'section[aria-label="Tổ tiên"]' });
    await s.page.waitForSelector('section[aria-label="Tổ tiên"] li', { timeout: 15000 });
    const rows = await s.page.evaluate(() => [...document.querySelectorAll('section[aria-label="Tổ tiên"] li')].map((li) => (li.querySelector('.redact') ? 'REDACT' : li.querySelector('b')?.textContent.trim())));
    assert.deepEqual(rows, ['Dương Văn Tổ', 'Dương Văn Cha', 'REDACT', 'Dương Văn Cháu'], JSON.stringify(rows));
    assert.equal(await s.page.locator('section[aria-label="Tổ tiên"] .redact[role=img]').getAttribute('aria-label'), NOTICE);
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('signed out: the list and the tree chart redact a hidden person; the unnamed row reads Chưa rõ tên', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#list', persons: PERSONS, rel: REL, ready: 'main' });
    await s.page.waitForFunction(() => document.querySelectorAll('#main .redact').length >= 1, null, { timeout: 15000 });
    const main = await s.page.locator('#main').innerText();
    assert.doesNotMatch(main, /chưa có tên/i, 'the list has no "(chưa có tên)"');
    assert.match(main, /Chưa rõ tên/, 'the list shows the unnamed label');
    await s.ctx.close();
    const t = await open(browser, { role: 'guest', path: '#tree', persons: PERSONS, rel: REL, ready: 'svg.tchart', viewport: { width: 1280, height: 900 } });
    await t.page.waitForSelector('svg.tchart .redact-svg', { timeout: 15000 });
    const tree = await t.page.evaluate(() => ({ bars: document.querySelectorAll('svg.tchart .rdx-name').length, text: document.querySelector('svg.tchart .redact-svg')?.closest('g.cbx')?.textContent || '', aria: document.querySelector('svg.tchart .redact-svg')?.getAttribute('aria-label') }));
    assert.ok(tree.bars >= 1, 'the tree card draws a name bar');
    assert.doesNotMatch(tree.text, /chưa có tên|Riêng tư|Ông|Bà|ruột|nuôi/i, 'no label or gendered word in the hidden card: ' + tree.text);
    assert.equal(await t.page.locator('svg.tchart .redact-svg .rdx-name').first().evaluate((el) => getComputedStyle(el).fill).then((f) => /rgb/.test(f)), true, 'the bar is drawn in a token colour');
    assert.equal(tree.aria, NOTICE, 'the tree card carries the notice');
    await t.ctx.close();
  } finally { await browser.close(); }
});

test('wide layout: each hidden row adds the notice after the relation info; phone shows it once per card', { skip }, async () => {
  const browser = await launch();
  try {
    const wide = await open(browser, { role: 'guest', path: '#person/SUB', persons: PERSONS, rel: REL, ready: 'section.relsec', viewport: { width: 1280, height: 900 } });
    await wide.page.waitForFunction(() => document.querySelectorAll('section.relsec .redact').length >= 2, null, { timeout: 15000 });
    const wt = await wide.page.locator('section.relsec').innerText();
    assert.ok(wt.split(HINT).length - 1 >= 2, 'wide: the notice is on each hidden row: ' + wt);
    await wide.ctx.close();
    const phone = await open(browser, { role: 'guest', path: '#person/SUB', persons: PERSONS, rel: REL, ready: 'section.relsec' });
    await phone.page.waitForFunction(() => document.querySelectorAll('section.relsec .redact').length >= 2, null, { timeout: 15000 });
    const pt = await phone.page.locator('section.relsec').innerText();
    assert.equal(pt.split(HINT).length - 1, 1, 'phone: the notice once for the card: ' + pt);
    await phone.ctx.close();
  } finally { await browser.close(); }
});
