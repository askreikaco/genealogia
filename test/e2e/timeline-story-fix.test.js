// E2E: Dòng đời shows an event's own title (type label above it, description under the date); a long-URL story wraps
// inside the card at 390 px (no sideways scroll); a story written by the reference seeder is credited to
// "Trích từ Wikipedia" and never shows the internal actor id. Mocked API (no database): _form-mock.js.
// GP_SHOT_DIR=<dir> writes the AFTER screenshots (timeline and stories at 390 and 1280, light).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');

const LONG_URL = 'https://example.org/nguon/' + 'a1b2c3d4e5'.repeat(20); // 210 characters, no break point
const EVENTS = {
  items: [
    { id: 'EV1', person_id: 'PA', type: 'nghe', title: 'Tổng thống Việt Nam Cộng hòa', description: 'Nhiệm kỳ cuối cùng',
      date_kind: 'exact', date_from: '1967-10-31', date_to: null, place: '', people: [], sources: [], photos: [], created_by: 'Chủ họ e2e' },
    { id: 'EV2', person_id: 'PA', type: 'quan_ngu', title: 'Cấp bậc: Đại tướng', description: '',
      date_kind: 'exact', date_from: '1950-06-01', date_to: null, place: '', people: [], sources: [], photos: [], created_by: 'Chủ họ e2e' },
  ],
  stories: [
    { id: 'ST1', person_id: 'PA', kind: 'chuyen', title: 'Nguồn tham khảo', body: 'Tiểu sử tổng hợp từ các nguồn công khai.\n' + LONG_URL,
      photos: [], people: [], created_by: 'seed-reference', created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:00Z' },
    { id: 'ST2', person_id: 'PA', kind: 'chuyen', title: 'Hoàng hậu nhà Đinh', body: 'Đoạn kể thứ hai, ngắn.',
      photos: [], people: [], created_by: 'Chủ họ e2e', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
  ],
};

let base, srv, browser;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; base = w.base; setBase(base);
  browser = await launch();
});
test.after(async () => { await browser?.close(); srv?.close(); });

const TL = '#/duong/person/PA?tab=life';
const ST = '#/duong/person/PA?tab=story';

test('timeline cards show the event title, the type label above it and the description under the date', { skip }, async () => {
  const { page, log, ctx } = await open(browser, { role: 'guest', viewport: { width: 390, height: 844 }, path: TL, events: EVENTS, ready: '.tl2 h3' });
  const heads = await page.$$eval('.tl2 .card h3', (hs) => hs.map((h) => h.textContent.trim()));
  assert.ok(heads.includes('Tổng thống Việt Nam Cộng hòa'), 'event title is the card heading: ' + heads.join(' | '));
  assert.ok(heads.includes('Cấp bậc: Đại tướng'), 'second event title is the heading');
  assert.ok(!heads.includes('Nghề nghiệp') && !heads.includes('Quân ngũ'), 'type label is not the heading');
  const kinds = await page.$$eval('.tl2 .card .kind', (ks) => ks.map((k) => k.textContent.trim()));
  assert.ok(kinds.some((k) => k.includes('Nghề nghiệp')) && kinds.some((k) => k.includes('Quân ngũ')), 'type label with icon stays above: ' + kinds.join(' | '));
  const desc = await page.$eval('.tl2 .card .tl-desc', (p) => ({ text: p.textContent.trim(), oneLine: p.getBoundingClientRect().height < 30 }));
  assert.strictEqual(desc.text, 'Nhiệm kỳ cuối cùng');
  assert.ok(desc.oneLine, 'description is one line');
  assert.deepStrictEqual(log.errors, []);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'after-timeline-390.png'), fullPage: true });
  await ctx.close();
});

test('a 210-character URL in a story wraps inside the card: no horizontal overflow at 390 px', { skip }, async () => {
  for (const width of [390, 1280]) {
    const { page, ctx } = await open(browser, { role: 'guest', viewport: { width: width, height: 844 }, path: ST, events: EVENTS, ready: '.stry' });
    const m = await page.evaluate(() => {
      const card = document.querySelector('.stry'); const r = card.getBoundingClientRect();
      return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, cardRight: r.right, cardLeft: r.left };
    });
    assert.ok(m.sw <= m.cw, `page scrolls sideways at ${width}px: scrollWidth ${m.sw} > ${m.cw}`);
    assert.ok(m.cardRight <= m.cw + 0.5, `story card runs past the screen at ${width}px`);
    if (width === 390 && SHOTS) await page.screenshot({ path: path.join(SHOTS, 'after-stories-390.png'), fullPage: true });
    if (width === 1280 && SHOTS) await page.screenshot({ path: path.join(SHOTS, 'after-stories-1280.png'), fullPage: true });
    await ctx.close();
  }
});

test('consecutive story cards are separated by the list gap (--sp-5)', { skip }, async () => {
  const { page, ctx } = await open(browser, { role: 'guest', viewport: { width: 390, height: 844 }, path: ST, events: EVENTS, ready: '.stry' });
  const gap = await page.evaluate(() => {
    const token = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sp-5'));
    const [a, b] = [...document.querySelectorAll('.stories .stry')];
    return { token, between: b.getBoundingClientRect().top - a.getBoundingClientRect().bottom, n: document.querySelectorAll('.stories .stry').length };
  });
  assert.strictEqual(gap.n, 2, 'two story cards in the list');
  assert.ok(gap.between >= gap.token - 0.5, `gap ${gap.between}px is below the token ${gap.token}px`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'after-stories-gap-390.png'), fullPage: true });
  await ctx.close();
});

test('a story written by the reference seeder shows "Trích từ Wikipedia", never the internal actor id', { skip }, async () => {
  const { page, ctx } = await open(browser, { role: 'guest', viewport: { width: 390, height: 844 }, path: ST, events: EVENTS, ready: '.stry' });
  const by = await page.$eval('.stry .stry-by', (p) => p.textContent.trim());
  assert.strictEqual(by, 'Kể bởi Trích từ Wikipedia');
  const text = await page.evaluate(() => document.body.innerText);
  assert.ok(!text.includes('seed-reference'), 'internal actor id is not shown');
  await ctx.close();
});
