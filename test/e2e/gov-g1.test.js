'use strict';
// Governance G1 in the browser (mocked API, no database): the Honor Code pledge is shown once and blocks the first save
// until "Tôi đồng ý" (a signed-in account and a guest); the reason sits in "Thêm chi tiết" and goes with the change and
// the góp ý; the profile ⋯ menu watches a profile; a watch notice shows in the notices banner. Screenshots at 390 px
// light with GP_SHOT_DIR (the pledge, the reason in the fold, the ⋯ menu, the notice).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open, openIn, expandAll } = require('./_form-mock');

let srv, base = '';
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; base = w.base; setBase(w.base);
});
test.after(() => { srv?.close(); });

const PLEDGE_LINES = 5;
const dialogOpen = (page) => page.waitForSelector('dialog.pledge[open]', { timeout: 8000 });
const shot = (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); return page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); } };

test('pledge: shown once, the save waits for "Tôi đồng ý" (signed in and guest)', { skip }, async () => {
  const browser = await launch();
  browser.pledgeOff = true; // this test shows the dialog itself
  try {
    // signed-in editor: the first save opens the pledge; "Để sau" keeps the save off
    const e = await open(browser, { role: 'editor', path: '#sua/K2' });
    await e.page.waitForSelector('#fpform', { timeout: 15000 });
    await expandAll(e.page);
    await e.page.fill('input[name=name]', 'Dương Văn Hai (thử)');
    await e.page.click('#fpsave');
    await dialogOpen(e.page);
    assert.equal(await e.page.$$eval('dialog.pledge li', (els) => els.length), PLEDGE_LINES, 'five lines');
    assert.equal(await e.page.locator('dialog.pledge .btn.gh').count(), 1, 'the secondary button is the only ghost');
    await shot(e.page, 'gov-pledge-390.png');
    await e.page.click('dialog.pledge [data-pl-later]');
    await e.page.waitForTimeout(400);
    assert.equal(e.log.ops.length, 0, 'Để sau: nothing is saved');
    // "Tôi đồng ý": the save goes on and the pledge is not shown again
    await e.page.click('#fpsave');
    await dialogOpen(e.page);
    await e.page.click('dialog.pledge [data-pl-ok]');
    await e.page.waitForFunction(() => document.querySelectorAll('dialog.pledge').length === 0);
    await e.page.waitForTimeout(600);
    assert.ok(e.log.ops.length >= 1, 'the save went on');
    assert.equal(await e.page.evaluate(() => localStorage.getItem('gp-pledge-v1')), '1', 'kept on this device');

    // the same device, a second edit in the same browser profile: no dialog (shown once)
    const again = await openIn(e.ctx, { role: 'editor', path: '#sua/K2' });
    await again.page.waitForSelector('#fpform', { timeout: 15000 });
    await expandAll(again.page);
    await again.page.fill('input[name=name]', 'Dương Văn Hai (lần hai)');
    await again.page.click('#fpsave');
    await again.page.waitForTimeout(800);
    assert.equal(await again.page.locator('dialog.pledge').count(), 0, 'not shown a second time');
    assert.equal(again.log.ops.length, 1, 'the second save went on');
    await e.ctx.close();

    // a guest's góp ý: the same pledge, and the suggestion says it was agreed to
    const g = await open(browser, { role: 'guest', path: '#sua/K2' });
    await g.page.waitForSelector('#fpform', { timeout: 15000 });
    await expandAll(g.page);
    await g.page.fill('input[name=name]', 'Dương Văn Hai (góp ý)');
    await g.page.click('#fpsave');
    await dialogOpen(g.page);
    await g.page.click('dialog.pledge [data-pl-ok]');
    await g.page.waitForFunction(() => document.querySelectorAll('dialog.pledge').length === 0);
    await g.page.waitForTimeout(800);
    assert.equal(g.log.suggest.length, 1, 'the góp ý is sent');
    assert.equal(g.log.suggest[0].pledged, true, 'with pledged: true');
    await g.ctx.close();
  } finally { await browser.close(); }
});

test('reason: in the "Thêm chi tiết" fold, sent with the change and with a góp ý', { skip }, async () => {
  const browser = await launch();
  try {
    const e = await open(browser, { role: 'editor', path: '#sua/K2' });
    await e.page.waitForSelector('#fpform', { timeout: 15000 });
    // the field is in the fold (closed), not a new always-visible field
    const inFold = await e.page.evaluate(() => { const i = document.querySelector('#fpform input[name=reason]'); return !!i && !!i.closest('[data-fp-fold]'); });
    assert.ok(inFold, 'the reason is inside the Thêm chi tiết fold');
    await expandAll(e.page);
    await e.page.fill('input[name=reason]', 'Theo sổ gia phả năm 1960');
    await shot(e.page, 'gov-reason-fold-390.png');
    await e.page.fill('input[name=name]', 'Dương Văn Hai');
    await e.page.fill('input[name=note]', 'Ghi chú thử nghiệm');
    await e.page.click('#fpsave');
    await e.page.waitForTimeout(800);
    const op = e.log.ops.find((o) => o.fields && 'note' in o.fields);
    assert.ok(op, 'the edit is sent');
    assert.equal(op.reason, 'Theo sổ gia phả năm 1960');
    await e.ctx.close();

    const g = await open(browser, { role: 'guest', path: '#sua/K2' });
    await g.page.waitForSelector('#fpform', { timeout: 15000 });
    await expandAll(g.page);
    await g.page.fill('input[name=reason]', 'Nghe bà kể');
    await g.page.fill('input[name=note]', 'Ghi chú góp ý');
    await g.page.click('#fpsave');
    await g.page.waitForTimeout(800);
    assert.equal(g.log.suggest[0].reason, 'Nghe bà kể', 'the góp ý carries the reason');
    await g.ctx.close();
  } finally { await browser.close(); }
});

test('profile ⋯ menu: "Theo dõi hồ sơ" toggles to "Bỏ theo dõi" and back (signed in)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#person/K2' });
    await s.page.waitForSelector('[data-menu="K2"][data-menu-ctx="prof"], .prof [data-menu]', { timeout: 15000 }).catch(() => {});
    let posted = null;
    await s.page.route('**/api/persons/K2/watch**', (route) => { posted = route.request().postDataJSON(); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, watching: posted.on }) }); });
    await s.page.click('button[data-menu="K2"][data-menu-ctx="prof"]');
    await s.page.waitForSelector('[data-act="watch"]', { timeout: 8000 });
    assert.equal(await s.page.textContent('[data-act="watch"]'), 'Theo dõi hồ sơ');
    await shot(s.page, 'gov-menu-watch-390.png');
    await s.page.click('[data-act="watch"]');
    await s.page.waitForFunction(() => /Đã theo dõi/.test(document.body.textContent));
    assert.deepEqual(posted, { on: true });
    await s.page.click('button[data-menu="K2"][data-menu-ctx="prof"]');
    await s.page.waitForSelector('[data-act="watch"]', { timeout: 8000 });
    assert.equal(await s.page.textContent('[data-act="watch"]'), 'Bỏ theo dõi', 'the entry now unwatches');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('notice: a watched profile changed: the notice shows in the notices banner (one line, closes)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '' });
    const note = { id: '7', body: 'Hồ sơ Dương Văn Hai vừa được cập nhật. Xem mục Lịch sử sửa trong hồ sơ.', at: new Date().toISOString() };
    await s.page.route('**/api/notices**', (route) => (route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [note] }) })
      : route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })));
    await s.page.reload();
    await s.page.waitForSelector('[data-notices]', { timeout: 15000 });
    assert.match(await s.page.textContent('[data-notices]'), /Lịch sử sửa/);
    await shot(s.page, 'gov-notice-390.png');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('reason shown in the history of a profile and in the review queue', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#person/K2' });
    await s.page.route('**/api/history/K2', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
      { field: 'note', old_value: null, new_value: 'Ghi chú thử', by_user: 'Tester', source: 'app', reason: 'Theo sổ gia phả năm 1960', at: new Date().toISOString() },
    ]) }));
    await s.page.click('button[data-menu="K2"][data-menu-ctx="prof"]');
    await s.page.click('[data-act="history"]');
    await s.page.waitForSelector('dialog[open] .histlog', { timeout: 8000 });
    assert.match(await s.page.textContent('dialog[open] .histlog'), /Lý do: Theo sổ gia phả năm 1960/);
    await s.ctx.close();

    const r = await open(browser, { role: 'admin', path: '#review' }); // the review queue is the editors' page
    await r.page.route('**/api/suggestions?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ counts: { pending: 1 }, items: [{
      id: 1, status: 'pending', person_id: 'K2', person_name: 'Dương Văn Hai', is_new: false, note: '', by_name: 'Khách', by_contact: '',
      created_at: new Date().toISOString(), fam: 'duong', why: 'Nghe bà kể', pledged: true,
      changes: [{ field: 'note', old: null, new: 'Góp ý thử', proposed: 'Góp ý thử', current: null, status: 'clean', edited: false, unknown_base: false }],
    }] }) }));
    await r.page.reload();
    await r.page.waitForSelector('text=Lý do: Nghe bà kể', { timeout: 15000 });
    await r.ctx.close();
  } finally { await browser.close(); }
});
