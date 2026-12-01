// E2E (DS adopt wave 1): the ui.js helpers render the DS 1.0 markup and keep their signatures.
//   toast(msg): a DS toast in the region (rds-toast--info), one at a time, gone after 4.2 s.
//   toast(msg, { label, onClick }): an action button (rds-toast__action) runs onClick once and closes; it stays 8 s.
//   emptyState(msg, action): rds-empty with the message as its title and the action (ghostLink) as a DS ghost button.
//   tag(): DS tag tones and sizes; chip = aria-pressed button (or a link with aria-current); remove = × with data-untag;
//   person = avatar chip with its × (data-pchip-x); family keeps its crest markup.
//   ltags / fpanel / toolbar / addBtn: DS buttons (ghost sm, tertiary, secondary icon with count badge).
// Own static server over web/ and the real ui.js module; no database. Needs playwright (NODE_PATH) and Chrome.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : false;

const WEB = path.join(__dirname, '..', '..', 'web');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const HARNESS = '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<link rel="stylesheet" href="/vendor/reika-ds/tokens.css"><link rel="stylesheet" href="/vendor/reika-ds/web.css">'
  + '<link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/listui.css"></head><body><main id="host"></main>'
  + '<script type="module">import * as U from "/js/ui.js"; window.U = U; window.__n = 0; window.ready = true;</script>'
  + '</body></html>';
let base, srv, browser;

test.before(async () => {
  if (skip) return;
  srv = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/__ds-harness.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HARNESS); }
    const file = path.join(WEB, url);
    if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
test.after(async () => {
  if (skip) return;
  await browser?.close();
  srv?.close();
});

async function harness(viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\//, (r) => r.abort());
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`${base}/__ds-harness.html`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 15000 });
  return { ctx, page, errs };
}

test('toast(msg): DS toast in the region, plain timeout 4.2 s, one at a time', { skip }, async () => {
  const { ctx, page, errs } = await harness();
  try {
    await page.evaluate(() => { U.toast('Đã lưu'); U.toast('Đã gửi'); });
    assert.equal(await page.locator('.rds-toast').count(), 1, 'a new toast replaces the one showing');
    const el = page.locator('.rds-toast--info');
    assert.equal((await el.locator('.rds-toast__title').textContent()).trim(), 'Đã gửi');
    assert.equal(await page.locator('.rds-toast__action').count(), 0, 'no action without act');
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.rds-toast').count(), 1, 'still showing at 1.5 s');
    await page.waitForFunction(() => !document.querySelector('.rds-toast'), null, { timeout: 8000 });
    assert.deepEqual(errs, []);
  } finally { await ctx.close(); }
});

test('toast(msg, act): the undo action runs onClick once, closes, and stays 8 s', { skip }, async () => {
  const { ctx, page, errs } = await harness();
  try {
    await page.evaluate(() => { U.toast('Đã xóa · trong Thùng rác', { label: 'Hoàn tác', onClick: () => { window.__n += 1; } }); });
    await page.waitForSelector('.rds-toast__action', { timeout: 3000 });
    assert.equal((await page.locator('.rds-toast__action').textContent()).trim(), 'Hoàn tác');
    await page.waitForTimeout(5000);
    assert.equal(await page.locator('.rds-toast').count(), 1, 'an undo toast is still up at 5 s (plain ones are gone at 4.2 s)');
    await page.click('.rds-toast__action');
    assert.equal(await page.evaluate(() => window.__n), 1, 'onClick ran once');
    assert.equal(await page.locator('.rds-toast').count(), 0, 'the action closes the toast');
    assert.deepEqual(errs, []);
  } finally { await ctx.close(); }
});

test('emptyState(msg, action): rds-empty with the message as title and the ghost action', { skip }, async () => {
  const { ctx, page, errs } = await harness();
  try {
    await page.evaluate(() => { document.querySelector('#host').innerHTML = U.emptyState('Không có góp ý nào.', U.ghostLink('Xem danh sách người', '#/list')); });
    assert.equal((await page.locator('.rds-empty__title').textContent()).trim(), 'Không có góp ý nào.');
    const a = page.locator('.rds-empty .rds-btn--ghost');
    assert.equal(await a.count(), 1);
    assert.equal(await a.getAttribute('href'), '#/list');
    assert.deepEqual(errs, []);
  } finally { await ctx.close(); }
});

test('tag(): DS tones, chip toggle, removable filter, person chip, family crest kept', { skip }, async () => {
  const { ctx, page, errs } = await harness();
  try {
    const html = await page.evaluate(() => ({
      blue: U.tag('Mới', { tone: 'blue', sm: true }),
      chipOn: U.tag('Đang sống', { kind: 'chip', on: true, attrs: 'data-f="liv"' }),
      chipLink: U.tag('VN', { kind: 'chip', on: false, href: '#ho/x' }),
      remove: U.tag('Nam &amp; Nữ', { kind: 'remove', attrs: 'data-untag="sex"' }),
      person: U.tag('Trần B', { kind: 'person', x: true, attrs: 'data-pid="p1"' }),
      family: U.tag('Lê', { kind: 'family', lead: '<i class="crest"></i>' }),
    }));
    await page.evaluate((h) => { document.querySelector('#host').innerHTML = Object.values(h).join(''); }, html);
    assert.equal(await page.locator('.rds-tag--info.rds-tag--sm').count(), 1, 'blue -> info, sm');
    const on = page.locator('button.rds-tag--button[aria-pressed="true"][data-f="liv"]');
    assert.equal(await on.count(), 1, 'chip is a DS toggle button, pressed when on');
    assert.equal(await page.locator('a.rds-tag--button[aria-current="false"][href="#ho/x"]').count(), 1, 'chip with href is a link');
    const rm = page.locator('.rds-tag--removable');
    assert.equal(await rm.locator('button.rds-tag__remove[data-untag="sex"]').getAttribute('aria-label'), 'Bỏ lọc Nam & Nữ', 'remove has a plain aria label');
    assert.equal(await page.locator('.rds-tag--person button[data-pchip-x]').count(), 1, 'person chip has its × with data-pchip-x');
    assert.equal(await page.locator('[data-pid="p1"]').count(), 1, 'person attrs land on the chip');
    assert.equal(await page.locator('.tag.family .tag-n').textContent(), 'Lê', 'family crest kept');
    assert.deepEqual(errs, []);
  } finally { await ctx.close(); }
});

test('buttons: ltags clear, fpanel reset, toolbar filter with count, addBtn', { skip }, async () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const { ctx, page, errs } = await harness(viewport);
    try {
      await page.evaluate(() => {
        const h = U.ltags([['a', 'Nam'], ['b', 'Nữ']]) + U.toolbar({ id: 'q', ph: 'Tìm', active: 2, add: U.addBtn('data-add="list"', 'Thêm người') })
          + U.fpanel('<p>x</p>', '');
        document.querySelector('#host').innerHTML = h;
      });
      assert.equal(await page.locator('.ltags button[data-untag="*"].rds-btn--ghost.rds-btn--sm').count(), 1, 'clear all: ghost sm');
      assert.equal(await page.locator('.ltags .rds-tag--removable button[data-untag="a"]').count(), 1);
      const f = page.locator('button[data-fp].rds-btn--ghost.rds-btn--icon');
      assert.equal(await f.getAttribute('aria-label'), 'Bộ lọc (2 đang bật)');
      assert.equal((await page.locator('.rds-badge').first().textContent()).trim(), '2', 'filter count badge');
      assert.equal(await page.locator('button[data-add="list"].rds-btn--icon').count(), 1, 'addBtn: DS icon button, bare/valued attrs kept');
      assert.equal(await page.locator('.fp-reset button.rds-btn--tertiary[data-untag="*"]').count(), 1, 'filter sheet reset: tertiary');
      assert.deepEqual(errs, []);
    } finally { await ctx.close(); }
  }
});
