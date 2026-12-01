// E2E: Tổ tiên on the profile's Thông tin tab, right after Quan hệ (mocked API, no database). The card is the original one:
// the ancestors as a chain, one link row per ancestor, indented one step per generation, kinship labels (Cha, Ông nội, Mẹ, ...),
// the Thủy tổ at the end of the father line, and a mother's own father line behind a ghost row ("Họ Trần · 2 đời"). Covers: a
// gen-4 person's card after Quan hệ with its rows, labels, links and the mother's ghost; a root has no card; a hidden living
// ancestor shows the Riêng tư label (and a hidden mother's line reads Riêng tư, never a name); the side panel's Dòng dõi keeps
// its tree links. GP_SHOT_DIR=<dir> also writes the Thông tin tab at 390 light.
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

// T0 (đời 1, the root) -> T1 -> T2 -> T3 (đời 4). The mother M (đời 3) has a father MF (đời 2), whose father is MG (đời 1).
// T9 is a second root with no parent.
const PERSONS = [
  P('T0', { name: 'Dương Văn Tổ', sex: 'm', gen: 1, born: '1850' }),
  P('T1', { name: 'Dương Văn Nội', sex: 'm', gen: 2, parent: 'T0', born: '1880' }),
  P('T2', { name: 'Dương Văn Cha', sex: 'm', gen: 3, parent: 'T1', born: '1910' }),
  P('T3', { name: 'Dương Văn Đích', sex: 'm', gen: 4, parent: 'T2', born: '1940' }),
  P('M', { name: 'Trần Thị Mẹ', sex: 'f', gen: 3, parent: 'MF', born: '1915' }),
  P('MF', { name: 'Trần Văn Ông', sex: 'm', gen: 2, parent: 'MG', born: '1885' }),
  P('MG', { name: 'Trần Văn Cụ', sex: 'm', gen: 1, born: '1855' }),
  P('T9', { name: 'Dương Văn Lạc', sex: 'm', gen: 1, born: '1900' }),
];
const pc = (id, parent, child) => ({ id, parent_id: parent, child_id: child, kind: 'ruot', birth_order: 1, private: false });
const REL = { source: 'table', couple: [], parent_child: [pc(1, 'T0', 'T1'), pc(2, 'T1', 'T2'), pc(3, 'T2', 'T3'), pc(4, 'M', 'T3'), pc(5, 'MF', 'M'), pc(6, 'MG', 'MF')] };

const openPerson = (browser, id, extra = {}) => open(browser, { role: 'guest', path: '#person/' + id, persons: PERSONS, rel: REL, ready: 'section.relsec', ...extra });
const waitCard = (page) => page.waitForSelector('section[aria-label="Tổ tiên"] .calm-n', { timeout: 15000 });
// the card's top-level rows: name, kinship label, depth (--d), link (href or '')
const rowsOf = (page) => page.evaluate(() => [...document.querySelectorAll('section[aria-label="Tổ tiên"] > ul.ped > li')].map((li) => {
  if (li.classList.contains('ped-fold')) return { ghost: li.querySelector('.gh-closed').textContent.trim(), d: +li.style.getPropertyValue('--d') };
  return { name: li.querySelector('.calm-n').textContent.trim(), label: li.querySelector('.calm-s').textContent.trim(), d: +li.style.getPropertyValue('--d'), href: li.querySelector('a')?.getAttribute('href') || '' };
}));

test('gen-4 person: Tổ tiên after Quan hệ, the father line root last, the mother with her ghost, links to each profile', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await openPerson(browser, 'T3');
    await waitCard(s.page);
    const rows = await rowsOf(s.page);
    assert.deepEqual(rows.map((r) => r.name || r.ghost), ['Dương Văn Cha', 'Dương Văn Nội', 'Dương Văn Tổ', 'Trần Thị Mẹ', 'Họ Trần · 2 đời'],
      'father line first (Cha, Ông nội, Thủy tổ), then the mother, then her ghost');
    assert.deepEqual(rows.map((r) => r.label).slice(0, 4), ['Cha', 'Ông nội', 'Thủy tổ · Đời 1', 'Mẹ'], 'kinship labels; the root names its generation');
    assert.deepEqual(rows.map((r) => r.d), [1, 2, 3, 1, 2], 'one indent per generation; the ghost sits under the mother');
    assert.ok(rows.slice(0, 4).every((r) => /#\/t\/[0-9a-f]{12}\/person\/(T\d|M)$/.test(r.href)), 'each ancestor row opens that person: ' + rows.map((r) => r.href).join(' '));
    const after = await s.page.evaluate(() => document.querySelector('section.relsec')?.nextElementSibling?.getAttribute('aria-label'));
    assert.equal(after, 'Tổ tiên', 'the card sits right after Quan hệ');
    assert.equal(await s.page.locator('section[aria-label="Tổ tiên"] h2').innerText(), 'Tổ tiên', 'titled Tổ tiên');
    const sw = await s.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, 'no horizontal scroll (' + sw + ')');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    if (SHOTS) {
      await s.page.setViewportSize({ width: 390, height: 1100 });
      await s.page.locator('section[aria-label="Tổ tiên"]').screenshot({ path: path.join(SHOTS, 'totien-390-light.png') });
    }
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('a root has no Tổ tiên card; a second root too', { skip }, async () => {
  const browser = await launch();
  try {
    for (const id of ['T0', 'T9']) {
      const s = await openPerson(browser, id);
      await s.page.waitForSelector('section.relsec', { timeout: 15000 });
      assert.equal(await s.page.locator('section[aria-label="Tổ tiên"]').count(), 0, id + ': no card without a recorded parent');
      await s.ctx.close();
    }
  } finally { await browser.close(); }
});

test('a hidden living ancestor shows the Riêng tư label, as the side panel does', { skip }, async () => {
  const browser = await launch();
  try {
    const persons = PERSONS.map((x) => (x.id === 'T1' ? P('T1', { hidden_living: true, gen: 2, parent: 'T0' }) : x));
    const s = await open(browser, { role: 'guest', path: '#person/T3', persons, rel: REL, ready: 'section.relsec' });
    await waitCard(s.page);
    const rows = await rowsOf(s.page);
    assert.equal(rows[1].name, 'Riêng tư', 'the hidden ancestor is labelled Riêng tư');
    assert.equal(rows[0].name, 'Dương Văn Cha', 'the visible ancestors keep their names');
    assert.equal(rows[2].name, 'Dương Văn Tổ', 'the root keeps its name');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('the tree side panel Dòng dõi draws the same line from the shared list, with tree links', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#tree/@T3', persons: PERSONS, rel: REL, viewport: { width: 1280, height: 900 }, scheme: 'light', ready: 'aside.tside' });
    await s.page.waitForSelector('aside.tside ol.tl li', { timeout: 15000 });
    const rows = await s.page.evaluate(() => [...document.querySelectorAll('aside.tside ol.tl li')].map((li) => ({
      name: li.querySelector('b')?.textContent.trim(), href: li.querySelector('a')?.getAttribute('href') || '',
    })));
    assert.deepEqual(rows.map((r) => r.name), ['Dương Văn Tổ', 'Dương Văn Nội', 'Dương Văn Cha', 'Dương Văn Đích'], 'Dòng dõi: root first');
    assert.ok(rows.every((r) => /#\/t\/[0-9a-f]{12}\/tree\/@T\d$/.test(r.href)), 'each Dòng dõi row links to the tree: ' + rows.map((r) => r.href).join(' '));
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    await s.ctx.close();
  } finally { await browser.close(); }
});
