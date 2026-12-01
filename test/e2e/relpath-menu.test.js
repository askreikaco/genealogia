// E2E (mocked API, no database): "Quan hệ với…" moved from the Quan hệ card into the profile's ⋯ menu.
// (a) the Quan hệ card has no such button; (b) the ⋯ menu has it and choosing it opens the relationship picker
// (#relpath/PA, search box #rpq); (c) at 390 px the profile has no horizontal overflow. Labels come from relpath-vi.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', 'web');
const VI = JSON.parse(fs.readFileSync(path.join(WEB, 'js', 'relpath-vi.js'), 'utf8').match(/^export const VI = ([\s\S]*);\n$/)[1]);
let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const CHROME = process.env.GP_E2E_CHROME || '/usr/bin/google-chrome';
const skip = !chromium ? 'playwright not installed (NODE_PATH)' : false;
const SHOT = process.env.GP_SHOT_DIR || '';
const H = require('./_form-mock');
const http = require('http');

const PC = (id, parent, child, order) => ({ id, parent_id: parent, child_id: child, kind: 'ruot', birth_order: order, private: false });
const REL = { source: 'table', parent_child: [PC(1, 'PR', 'PA', 1), PC(2, 'PA', 'K1', 1), PC(3, 'PA', 'K2', 2)], couple: [] };
let srv, browser, base;
const shot = async (page, name) => { if (SHOT) await page.screenshot({ path: path.join(SHOT, name) }); };

test.before(async () => {
  if (skip) return;
  srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const pn = u.pathname === '/' ? '/index.html' : u.pathname;
    const f = path.join(WEB, pn);
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    const type = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  H.setBase(base);
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
test.after(async () => { if (skip) return; await browser?.close(); srv?.close(); });

// The profile of PA (a parent with two children), with the relation table, as an owner.
async function openProfile(viewport) {
  const { page, log } = await H.open(browser, { role: 'owner', path: '#person/PA', rel: REL, viewport, scheme: 'light' });
  await page.waitForSelector('section.relsec', { timeout: 10000 });
  return { page, log };
}

test('(a) the Quan hệ card has no "Quan hệ với…" button; the card keeps its content', { skip }, async () => {
  const { page } = await openProfile({ width: 390, height: 844 });
  try {
    const n = await page.locator('section[aria-label="Quan hệ"]', { hasText: VI.button }).count();
    assert.strictEqual(n, 0, 'no card text or button with the label');
    assert.ok(await page.locator('section[aria-label="Quan hệ"] #reltb').count(), 'toolbar still there');
    assert.ok(await page.locator('section[aria-label="Quan hệ"] input[placeholder="Tìm trong quan hệ"]').count(), 'search still there');
    assert.ok((await page.locator('section[aria-label="Quan hệ"]').innerText()).includes('Dương'), 'rows still there');
    const gaps = await page.locator('section[aria-label="Quan hệ"]').evaluate((card) => {
      const kids = [...card.children].filter((k) => k.offsetHeight > 0);
      const out = []; for (let i = 1; i < kids.length; i++) out.push(Math.round(kids[i].getBoundingClientRect().top - kids[i - 1].getBoundingClientRect().bottom));
      return { gap: getComputedStyle(card).rowGap, kids: kids.map((k) => k.tagName + '.' + k.className.toString().slice(0, 30)), out };
    });
    console.log('relsec gaps:', JSON.stringify(gaps));
    await shot(page, 'after-card-390-light.png');
  } finally { await page.context().close(); }
});

test('(b) the ⋯ menu has "Quan hệ với…"; choosing it opens the same relationship picker', { skip }, async () => {
  const { page } = await openProfile({ width: 390, height: 844 });
  try {
    await page.locator('button[data-menu="PA"][data-menu-ctx="prof"]').click();
    const item = page.getByText(VI.button, { exact: true });
    await item.waitFor({ timeout: 5000 });
    await shot(page, 'after-menu-390-light.png');
    await item.click();
    await page.waitForFunction(() => /#\/t\/[0-9a-f]{12}\/relpath\/PA/.test(location.hash), null, { timeout: 10000 });
    await page.waitForSelector('#rpq', { timeout: 10000 });
    assert.strictEqual((await page.locator('#cbtitle').textContent()).trim(), VI.page_title);
  } finally { await page.context().close(); }
});

test('(c) at 390 px the profile has no horizontal overflow', { skip }, async () => {
  const { page } = await openProfile({ width: 390, height: 844 });
  try {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 0, `horizontal overflow ${over}px`);
  } finally { await page.context().close(); }
});
