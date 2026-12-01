'use strict';
// G1 write gate (MASTER 2026-12-01): an account that never agreed to the Honor Code (/api/me pledge_required) is asked once
// at sign-in in one sheet. "Để sau" leaves it read-only with a quiet row to agree later; a write answered 428
// 'pledge_required' shows the same sheet and, once agreed, is sent again once. Screenshots at 390 px and 1280 px, light and
// dark, with GP_SHOT_DIR.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');

let srv;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; setBase(w.base); });
test.after(() => { srv?.close(); });

const shot = (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); return page.screenshot({ path: path.join(SHOTS, name) }); } };

// The server's answers for an account without the pledge: writes get 428 until POST /api/me/pledge.
async function mocks(page) {
  const st = { agreed: false, pledges: 0, writes: 0 };
  await page.route('**/api/**', (route, req) => {
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: 'Tester', role: 'owner', status: 'active', person_id: null, email: 'tester@test.local', name: 'Tester', google: false, roles: { duong: 'owner' }, acct: 'g-test', accounts: 1,
      pledged_at: st.agreed ? '2026-12-01T03:00:00.000Z' : null, pledged_how: st.agreed ? 'khi đăng nhập' : null, pledge_required: !st.agreed });
    if (p === '/api/me/pledge') { st.pledges++; st.agreed = true; return json({ ok: true, pledged_at: '2026-12-01T03:00:00.000Z', pledged_how: 'khi đăng nhập', pledge_required: false }); }
    if (p === '/api/persons/P1/watch') { st.writes++; return st.agreed ? json({ ok: true, watching: true }) : json({ error: 'pledge_required' }, 428); }
    return route.fallback();
  });
  return st;
}
const write = (page) => page.evaluate(async () => {
  const r = await fetch('/api/persons/P1/watch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) });
  return { status: r.status, body: await r.json() };
});

test('sign-in: the sheet asks once; Để sau leaves the quiet row; a 428 asks again and the write is retried once', { skip }, async () => {
  const browser = await launch();
  try {
    const { page } = await open(browser, { role: 'owner', path: '#/duong/tree' });
    const st = await mocks(page);
    await page.reload();
    await page.waitForSelector('dialog.dlg[open] [data-pledge-agree]', { timeout: 15000 });
    assert.match(await page.textContent('dialog.dlg[open]'), /Khi tiếp tục, bạn đồng ý với Cam kết đóng góp\./, 'the consent line');
    await page.click('dialog.dlg[open] [data-later]');
    await page.waitForSelector('[data-pledge-row]', { timeout: 15000 });
    assert.match(await page.textContent('[data-pledge-row]'), /Chưa đồng ý cam kết · Đồng ý/);
    assert.equal(await page.locator('.lbar [data-add="list"]').count(), 0, 'read-only: no "+" in the tree toolbar');
    await page.reload(); // same browser session: not asked again
    await page.waitForSelector('[data-pledge-row]', { timeout: 15000 });
    assert.equal(await page.locator('dialog.dlg[open] [data-pledge-agree]').count(), 0, 'asked once per session');
    // a write: 428, the sheet, Để sau: the caller gets the read-only message
    const later = write(page);
    await page.waitForSelector('dialog.dlg[open] [data-pledge-agree]', { timeout: 15000 });
    await page.click('dialog.dlg[open] [data-later]');
    const r1 = await later;
    assert.equal(r1.status, 428); assert.match(r1.body.error, /chỉ xem được/);
    assert.equal(st.pledges, 0, 'nothing agreed');
    // again: Đồng ý, the write is sent again once and goes through; the row is gone
    const agreed = write(page);
    await page.waitForSelector('dialog.dlg[open] [data-pledge-agree]', { timeout: 15000 });
    await page.click('dialog.dlg[open] [data-pledge-agree]');
    const r2 = await agreed;
    assert.equal(r2.status, 200); assert.equal(st.pledges, 1, 'one agreement'); assert.equal(st.writes, 3, 'two refused, one retry');
    await page.waitForSelector('[data-pledge-row]', { state: 'detached', timeout: 15000 });
    await page.waitForSelector('.lbar [data-add="list"]', { state: 'visible', timeout: 15000 }); // agreed: the "+" is back
    await page.context().close();
  } finally { await browser.close(); }
});

test('the row opens the sheet; screenshots 390 / 1280, light / dark', { skip }, async () => {
  const browser = await launch();
  try {
    for (const scheme of ['light', 'dark']) for (const width of [390, 1280]) {
      const { page } = await open(browser, { role: 'owner', path: '#/duong/tree', scheme, viewport: { width, height: width === 390 ? 844 : 900 } });
      const st = await mocks(page);
      await page.reload();
      await page.waitForSelector('dialog.dlg[open] [data-pledge-agree]', { timeout: 15000 });
      await page.waitForTimeout(300);
      await shot(page, `pledge-sheet-${width}-${scheme}.png`);
      await page.click('dialog.dlg[open] [data-later]');
      await page.waitForSelector('[data-pledge-row]', { timeout: 15000 });
      await shot(page, `pledge-row-${width}-${scheme}.png`);
      await page.click('[data-pledge-row] [data-pledge]');
      await page.click('dialog.dlg[open] [data-pledge-agree]');
      await page.waitForSelector('[data-pledge-row]', { state: 'detached', timeout: 15000 });
      assert.equal(st.pledges, 1);
      await page.context().close();
    }
  } finally { await browser.close(); }
});
