// E2E: the book's layout rules at 390 px and 1280 px, light: one type scale (chapter > section > entry name > body),
// references wrap inside their column with the full URL printed, ID boxes keep their colours, a short section shares
// the page before it. Demo seed + a long-URL reference and a guide fixture (mocked API, no database).
//   NODE_PATH=<dir with playwright> node --test test/e2e/book-layout.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { FONTS, staticServer, mockApi } = require('./_book-mock');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : !fs.existsSync(CHROME) ? 'no Chrome at GP_E2E_CHROME' : false;

const LONG = 'https://example.org/archive/' + 'segment-' + 'abcdefghij'.repeat(18) + '?q=1&x=2';
const BOOK = {
  refs: [
    { n: 1, title: 'Gia phả họ Dương', author: 'Nhóm biên soạn', year: 2020, url: 'https://vi.wikipedia.org/wiki/D%C6%B0%C6%A1ng_V%C4%83n_Minh', uses: 2 },
    { n: 2, title: 'Nguồn dài', author: '', year: 2021, url: LONG, uses: 1 },
  ],
  guide: { intro: 'Đọc sách trên máy tính hoặc điện thoại.', qr_caption: 'Quét mã', parts: [{ h: 'Xem gia phả trực tuyến', steps: ['Mở liên kết.', 'Tìm tên.'], fallback: 'Chưa có quản trị.' }] },
  url: 'https://giapha.example/t/x/book',
};

let base; let srv;
test.before(async () => {
  if (skip) return;
  srv = staticServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => { srv?.close(); });

async function openBook(browser, width) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  await page.route(FONTS, (r) => r.abort());
  await mockApi(page, [], { book: BOOK });
  await page.goto(base + '/book?embed=1');
  await page.waitForSelector('.pg .cover');
  await page.setViewportSize({ width, height: 30000 });
  await page.waitForFunction(() => document.querySelectorAll('.pg').length && document.querySelectorAll('.pg[data-n]').length === document.querySelectorAll('.pg').length && [...document.querySelectorAll('.pg')].every((p) => p.children.length > (p.querySelector('.foot') ? 1 : 0)), null, { timeout: 30000 });
  await page.waitForTimeout(300);
  return { ctx, page };
}

const SKIP = { skip };
const both = [390, 1280];

for (const width of both) {
  test(`type scale at ${width} px: chapter > section > entry name > body (computed sizes)`, SKIP, async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
    const { ctx, page } = await openBook(browser, width);
    const sizes = await page.evaluate(() => {
      const fs = (sel) => { const el = document.querySelector(sel); return el ? parseFloat(getComputedStyle(el).fontSize) : null; };
      return { ch: fs('.pg .ch'), gh: fs('.pg .gh'), nm: fs('.pg .nm'), body: fs('.pg .stp, .pg .ln, .pg .gp'), meta: fs('.pg .ln i, .pg .f i') };
    });
    await ctx.close(); await browser.close();
    assert.ok(sizes.ch && sizes.gh && sizes.nm && sizes.body && sizes.meta, JSON.stringify(sizes));
    assert.ok(sizes.ch > sizes.gh && sizes.gh > sizes.nm && sizes.nm > sizes.body && sizes.body > sizes.meta, JSON.stringify(sizes));
  });

  test(`references at ${width} px: no element wider than its column, the full URL printed, href exact`, SKIP, async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
    const { ctx, page } = await openBook(browser, width);
    const r = await page.evaluate(() => {
      const refs = [...document.querySelectorAll('.pg .ref')];
      const bad = refs.filter((el) => { const col = el.closest('.col'); return !col || el.getBoundingClientRect().right > col.getBoundingClientRect().right + 1; }).length;
      const cols = [...document.querySelectorAll('.pg .col')].filter((c) => c.querySelector('.ref'));
      const wide = cols.filter((c) => c.scrollWidth > c.clientWidth + 1).length;
      const links = refs.map((el) => { const a = el.querySelector('a'); return a && { text: a.textContent, href: a.getAttribute('href') }; }).filter(Boolean);
      return { n: refs.length, bad, wide, links };
    });
    await ctx.close(); await browser.close();
    assert.ok(r.n >= 2, 'the references are printed');
    assert.equal(r.bad, 0, 'no reference runs past its column');
    assert.equal(r.wide, 0, 'no column in Tài liệu is wider than its column');
    const long = r.links.find((l) => l.href === LONG);
    assert.ok(long, 'the long URL keeps its exact href');
    assert.equal(long.text.replace(/​/g, ''), LONG.replace(/^https?:\/\//, ''), 'all characters of the long URL are printed');
    const wiki = r.links.find((l) => l.href.includes('wikipedia'));
    assert.equal(wiki.text.replace(/​/g, ''), 'vi.wikipedia.org/wiki/Dương_Văn_Minh', 'a Wikipedia URL prints decoded');
  });
}

test('an ID box in an entry keeps its own colours (text on grey, not dark on dark)', SKIP, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const { ctx, page } = await openBook(browser, 390);
  const boxes = await page.evaluate(() => [...document.querySelectorAll('.pg .xr')].slice(0, 20).map((el) => ({ text: el.textContent.trim(), color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor })));
  await ctx.close(); await browser.close();
  assert.ok(boxes.length > 0, 'the book has ID boxes');
  const lum = (c) => { const m = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number); return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255; };
  for (const b of boxes) {
    assert.ok(b.text.length > 0, 'a box shows its number, never an empty box');
    assert.ok(lum(b.color) > 0.8 && lum(b.bg) < 0.5, `box "${b.text}" colour ${b.color} on ${b.bg}`);
  }
});

test('a short section shares the page of the section before it (Hướng dẫn, then Ban biên soạn on the same page)', SKIP, async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const { ctx, page } = await openBook(browser, 1280);
  const r = await page.evaluate(() => {
    const pages = [...document.querySelectorAll('.pg')];
    const ed = pages.find((p) => [...p.querySelectorAll('.ch')].some((h) => h.textContent.trim() === 'Ban biên soạn'));
    const guide = pages.find((p) => p.querySelector(':scope > .ch') && p.querySelector(':scope > .ch').textContent.trim() === 'Hướng dẫn');
    return {
      inline: !!ed && !!ed.querySelector('.col .ch'),
      sameAsGuide: !!ed && ed === guide,
      edId: ed && ed.dataset.n,
      guideId: guide && guide.dataset.n,
    };
  });
  await ctx.close(); await browser.close();
  assert.ok(r.sameAsGuide, `Ban biên soạn (page ${r.edId}) follows Hướng dẫn (page ${r.guideId}) on its page`);
  assert.ok(r.inline, 'the section starts inside the page, in a column');
});
