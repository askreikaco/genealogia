// E2E: Tổ tiên on the profile's Thông tin tab, right after Quan hệ (mocked API, no database). The direct line from the root
// down to the person, drawn by the shared lineage list (the tree side panel's Dòng dõi uses the same helper). Covers: a
// gen-4 person shows four rows in order, the root first and the person last, the person's own row not a link and the
// others linking to their profile; a root has no card; a hidden living ancestor shows the Riêng tư label; the side panel's
// Dòng dõi keeps its tree links. GP_SHOT_DIR=<dir> also writes the Thông tin tab at 390 light.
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

// One line: T0 (đời 1, the root) -> T1 -> T2 -> T3 (đời 4). T9 is a second root with no parent.
const PERSONS = [
  P('T0', { name: 'Dương Văn Tổ', sex: 'm', gen: 1, born: '1850' }),
  P('T1', { name: 'Dương Văn Nội', sex: 'm', gen: 2, parent: 'T0', born: '1880' }),
  P('T2', { name: 'Dương Văn Cha', sex: 'm', gen: 3, parent: 'T1', born: '1910' }),
  P('T3', { name: 'Dương Văn Đích', sex: 'm', gen: 4, parent: 'T2', born: '1940' }),
  P('T9', { name: 'Dương Văn Lạc', sex: 'm', gen: 1, born: '1900' }),
];
const pc = (id, parent, child) => ({ id, parent_id: parent, child_id: child, kind: 'ruot', birth_order: 1, private: false });
const REL = { source: 'table', parent_child: [pc(1, 'T0', 'T1'), pc(2, 'T1', 'T2'), pc(3, 'T2', 'T3')], couple: [] };

// the Tổ tiên rows: name, link (href or ''), sub
const totienRows = (page) => page.evaluate(() => {
  const s = document.querySelector('section[aria-label="Tổ tiên"]');
  return s ? [...s.querySelectorAll('li')].map((li) => ({
    name: li.querySelector('.redact') ? 'Riêng tư' : li.querySelector('b')?.textContent.trim(), link: li.querySelector('a')?.getAttribute('href') || '', sub: li.querySelector('.sub')?.textContent.trim() || '',
  })) : null;
});

test('gen-4 person: Tổ tiên after Quan hệ, four rows in order, the person last and not a link, the others open their profiles', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: '#person/T3', persons: PERSONS, rel: REL, ready: 'section.relsec' });
    await s.page.waitForSelector('section[aria-label="Tổ tiên"] li', { timeout: 15000 });
    const rows = await totienRows(s.page);
    assert.deepEqual(rows.map((r) => r.name), ['Dương Văn Tổ', 'Dương Văn Nội', 'Dương Văn Cha', 'Dương Văn Đích'], 'root first, the person last');
    assert.deepEqual(rows.map((r) => r.sub), ['Đời 1', 'Đời 2', 'Đời 3', 'Đời 4'], 'each row names its generation');
    assert.deepEqual(rows.map((r) => r.link === ''), [false, false, false, true], 'the person row is not a link');
    assert.ok(rows.slice(0, 3).every((r, i) => new RegExp('#person/T' + i + '$').test(r.link)), 'each ancestor row opens that person: ' + rows.map((r) => r.link).join(' '));
    const after = await s.page.evaluate(() => document.querySelector('section.relsec')?.nextElementSibling?.getAttribute('aria-label'));
    assert.equal(after, 'Tổ tiên', 'the card sits right after Quan hệ');
    assert.equal(await s.page.locator('section[aria-label="Tổ tiên"] h2').innerText(), 'Tổ tiên', 'titled Tổ tiên');
    const sw = await s.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, 'no horizontal scroll (' + sw + ')');
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    if (SHOTS) {
      await s.page.locator('section[aria-label="Tổ tiên"]').scrollIntoViewIfNeeded();
      await s.page.screenshot({ path: path.join(SHOTS, 'totien-390-light.png'), fullPage: false });
    }
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('a root has no Tổ tiên card; a second root too', { skip }, async () => {
  const browser = await launch();
  try {
    for (const id of ['T0', 'T9']) {
      const s = await open(browser, { role: 'guest', path: '#person/' + id, persons: PERSONS, rel: REL, ready: 'section.relsec' });
      await s.page.waitForSelector('section.relsec', { timeout: 15000 });
      assert.equal(await s.page.locator('section[aria-label="Tổ tiên"]').count(), 0, id + ': no card without a recorded parent');
      await s.ctx.close();
    }
  } finally { await browser.close(); }
});

test('a hidden living ancestor shows the Riêng tư label, as the side panel does', { skip }, async () => {
  const browser = await launch();
  try {
    const hidden = PERSONS.map((x) => (x.id === 'T1' ? P('T1', { hidden_living: true, private: true, gen: 2, parent: 'T0' }) : x));
    const s = await open(browser, { role: 'guest', path: '#person/T3', persons: hidden, rel: REL, ready: 'section.relsec' });
    await s.page.waitForSelector('section[aria-label="Tổ tiên"] li', { timeout: 15000 });
    const rows = await totienRows(s.page);
    assert.equal(rows[1].name, 'Riêng tư', 'the hidden ancestor is labelled Riêng tư');
    assert.equal(rows[0].name, 'Dương Văn Tổ', 'the visible ancestors keep their names');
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
    assert.ok(rows.every((r) => /#tree\/@T\d$/.test(r.href)), 'each Dòng dõi row links to the tree: ' + rows.map((r) => r.href).join(' '));
    assert.deepEqual(s.log.errors, [], 'no page errors: ' + s.log.errors.join(' | '));
    await s.ctx.close();
  } finally { await browser.close(); }
});
