// E2E: the story text is whole on the Câu chuyện tab. On the tab (the story's own full view) a 4-paragraph story shows all
// its text, line breaks kept, with no "…" and no "Đọc tiếp". A preview (storyTextHtml, used for teasers) shows a short
// text in full with no link, and clamps a long one (over 1500 characters) to 3 lines with "Đọc tiếp". Mocked API, no
// database. Run: NODE_PATH=<dir with playwright> node --test test/e2e/stories-full.test.js
// GP_SHOT_DIR=<dir> writes story-tab-1600.png (dsf 2, 1600x900).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, openIn } = require('./_form-mock');

const PARAS = [
  'Ông nội sinh ra ở làng Bình Trị, trong một gia đình nông dân có bảy người con, ông là con thứ tư và là người ham đọc sách nhất.',
  'Thời trẻ ông theo học ở trường làng, rồi lên tỉnh học thêm, nhưng gặp lúc loạn lạc nên phải về quê giúp cha mẹ làm ruộng.',
  'Sau này ông mở một lớp dạy chữ ngay trước đình, con cháu trong họ đến học đông, và ông giữ nếp nhà mỗi buổi tối đọc sách cho cả nhà nghe.',
  'Nguồn: lời kể của bác Hai trong buổi giỗ năm 2025, đối chiếu với sổ ghi chép của gia đình.',
];
const LONG = 'Đoạn kể dài để thử giới hạn xem trước. '.repeat(45); // about 1600 characters
const STORY_TITLE = 'Chuyện về ông nội';
const EVENTS = {
  hidden: false, role: 'editor', items: [],
  stories: [
    { id: 'T1', kind: 'tom_tat', title: 'Câu chuyện đời', body: 'Tóm tắt ngắn về ông.', created_by: 'Chủ họ e2e' },
    { id: 'S1', kind: 'chuyen', title: STORY_TITLE, body: PARAS.join('\n\n'), created_by: 'Chủ họ e2e', created_at: '2026-11-01T00:00:00Z', photos: [], people: [] },
  ],
};

let srv, browser;
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; setBase(w.base);
  browser = await launch();
});
test.after(async () => { if (browser) await browser.close(); if (srv) srv.close(); });

test('the Câu chuyện tab shows a 4-paragraph story whole: no "…", no "Đọc tiếp", every paragraph and the Nguồn line', { skip }, async () => {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
  const { page, log } = await openIn(ctx,
    { role: 'editor', path: '#/duong/person/PA?tab=story', events: EVENTS, ready: 'article.stry' });
  try {
    const card = page.locator(`article.stry:has-text("${STORY_TITLE}")`);
    await card.waitFor({ timeout: 8000 });
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, 'story-tab-1600.png') });
    }
    const text = await card.innerText();
    for (const p of PARAS) assert.ok(text.includes(p), `paragraph shown: ${p.slice(0, 30)}`);
    assert.ok(!text.includes('…'), 'no ellipsis');
    assert.equal(await card.locator('button', { hasText: 'Đọc tiếp' }).count(), 0, 'no Đọc tiếp');
    assert.equal(await page.locator('.rv-clamp').count(), 0, 'no clamped text on the tab');
    const body = card.locator('p:not(.stry-by)');
    assert.equal(await body.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), true, 'nothing hidden in the body');
    assert.deepEqual(log.errors, []);
  } finally { await ctx.close(); }
});

test('a preview: a short teaser shows in full with no link; a long one (over 1500 characters) clamps with "Đọc tiếp"', { skip }, async () => {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light' });
  const { page, log } = await openIn(ctx,
    { role: 'editor', path: '#/duong/person/PA?tab=story', events: EVENTS, ready: 'article.stry' });
  try {
    await page.locator(`article.stry:has-text("${STORY_TITLE}")`).waitFor({ timeout: 8000 });
    await page.waitForLoadState('networkidle'); // the tab paints once more after the first answer: the teaser goes in after it
    await page.waitForTimeout(300);
    const short = 'Một đoạn kể ngắn.\nNguồn: sổ gia phả.';
    await page.evaluate(async (t) => {
      const { storyTextHtml } = await import('/js/events-ui.js');
      const div = document.createElement('div'); div.id = 'tst-short'; div.className = 'stry';
      div.innerHTML = storyTextHtml(t); document.getElementById('st-body').appendChild(div);
    }, short);
    const s = page.locator('#tst-short');
    assert.equal(await s.locator('.rv-clamp').count(), 0, 'short teaser not clamped');
    assert.equal(await s.locator('button').count(), 0, 'short teaser: no link');
    assert.equal(await s.innerText(), short, 'short teaser: all of it');

    await page.evaluate(async (t) => {
      const { storyTextHtml } = await import('/js/events-ui.js');
      const div = document.createElement('div'); div.id = 'tst-long'; div.className = 'stry';
      div.innerHTML = storyTextHtml(t); document.getElementById('st-body').appendChild(div);
    }, LONG);
    const l = page.locator('#tst-long');
    assert.equal(await l.locator('p.rv-clamp').count(), 1, 'long teaser clamps');
    assert.equal(await l.locator('p').evaluate((el) => getComputedStyle(el).webkitLineClamp), '3', 'clamped to 3 lines');
    assert.equal(await l.locator('button', { hasText: 'Đọc tiếp' }).count(), 1, 'long teaser has Đọc tiếp');
    await l.locator('button', { hasText: 'Đọc tiếp' }).click();
    assert.equal(await l.locator('.rv-clamp').count(), 0, 'Đọc tiếp shows the whole teaser');
    assert.deepEqual(log.errors, []);
  } finally { await ctx.close(); }
});
