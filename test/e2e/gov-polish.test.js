'use strict';
// Governance polish (mocked API, no database): (1) a review-queue row opens its thread ("Thảo luận" -> the profile's thread
// sug:<id>); (3) a family manager invites mediators on a thread (at most two; the third pick is refused before any request).
// Screenshots at 390 px light with GP_SHOT_DIR (scratch: scratchpad/polish/shots).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');

let srv, base = '';
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; base = w.base; setBase(w.base);
});
test.after(() => { srv?.close(); });

const shot = (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); return page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); } };
const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const inDays = (n) => new Date(Date.now() + n * 86400e3).toISOString();

test('review queue: "Thảo luận" on a row opens the thread sug:<id> on the profile', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'owner', path: '#review' });
    const suggestion = { id: 41, fam: 'duong', person_id: 'K2', person_name: 'Dương Văn Ba', is_new: false, status: 'pending', by_name: 'Khách',
      created_at: inDays(-1), note: 'Bổ sung ghi chú theo sổ gia phả.', rel_label: null, why: '',
      changes: [{ field: 'note', status: 'clean', current: 'Cũ', proposed: 'Bổ sung ghi chú', base: 'Cũ' }] };
    await s.page.route('**/api/suggestions?**', (route) => json(route, { items: [suggestion], counts: { pending: 1 } }));
    const opened = [];
    await s.page.route('**/api/persons/K2/threads**', (route) => { opened.push(route.request().postDataJSON()); return json(route, { ok: true, id: 55 }); });
    await s.page.route('**/api/persons/K2/gov**', (route) => json(route, { verified: false, locks: [], member: true, has_goc: false, can_direct: true,
      my_email: 'tester@test.local', motion: null, threads: [{ id: 55, key: 'sug:41', title: 'Góp ý', auto: false, count: 0 }] }));
    await s.page.route('**/api/threads/55**', (route) => json(route, {
      thread: { id: 55, person_id: 'K2', key: 'sug:41', title: 'Góp ý', auto: false },
      comments: [{ id: 1, name: 'Tester', mine: true, mediator: false, body: 'Đối chiếu sổ trước khi sửa.', withdrawn: false, hidden: false, edited: false, can_edit: true, created_at: inDays(-1) }],
      mediators: [], can_comment: true, can_invite: true, can_hide: true, me: 'tester@test.local', rate: { max: 6, minutes: 10 } }));
    await s.page.reload();
    await s.page.waitForSelector('[data-rvx]', { timeout: 15000 });
    await s.page.click('[data-rvx]');
    await s.page.waitForSelector('a[data-rv-thread="41"]', { timeout: 8000 });
    assert.match(await s.page.textContent('a[data-rv-thread="41"]'), /Thảo luận/);
    await shot(s.page, 'polish-queue-thread-390.png');
    await s.page.click('a[data-rv-thread="41"]');
    await s.page.waitForSelector('[data-g3-tid="55"]', { timeout: 15000 });
    assert.deepEqual(opened[0], { key: 'sug:41' }, 'the thread is got or made for the suggestion (sug:<id>)');
    assert.match(await s.page.textContent('[data-g3-tid="55"]'), /Đối chiếu sổ trước khi sửa/);
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('mediators: a family manager invites on a thread; at most two (the third is refused before any request)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'owner', path: '#person/K2' });
    const posts = [];
    await s.page.route('**/api/persons/K2/gov**', (route) => json(route, { verified: false, locks: [], member: true, has_goc: true, can_direct: true,
      my_email: 'tester@test.local', motion: null, threads: [{ id: 31, key: 'lock:birth_place', title: 'Mục bị khóa: birth_place', auto: true, count: 1 }] }));
    await s.page.route('**/api/threads/31**', (route) => json(route, {
      thread: { id: 31, person_id: 'K2', key: 'lock:birth_place', title: 'Mục bị khóa: birth_place', auto: true },
      comments: [{ id: 1, name: 'Thân Thị Ba', mine: false, mediator: false, body: 'Sổ gia phả ghi là Củ Chi.', withdrawn: false, hidden: false, edited: false, can_edit: false, created_at: inDays(-1) }],
      mediators: [], can_comment: true, can_invite: true, can_hide: true, me: 'tester@test.local', rate: { max: 6, minutes: 10 } }));
    await s.page.route('**/api/mediators**', (route) => json(route, { items: [
      { email: 'a.giai@example.test', name: 'Hòa giải A' }, { email: 'b.giai@example.test', name: 'Hòa giải B' }, { email: 'c.giai@example.test', name: 'Hòa giải C' }] }));
    await s.page.route('**/api/threads/31/mediators**', (route) => { posts.push(route.request().postDataJSON()); return json(route, { ok: true, invited: posts[posts.length - 1].emails }); });
    await s.page.reload();
    await s.page.waitForSelector('[data-g3-thread-id="31"]', { timeout: 15000 });
    await s.page.click('[data-g3-thread-id="31"]');
    await s.page.waitForSelector('[data-g3-invite]', { timeout: 8000 });
    await s.page.click('[data-g3-invite]');
    await s.page.waitForSelector('dialog [name="med"]', { timeout: 8000 });
    const boxes = await s.page.$$('dialog [name="med"]');
    assert.equal(boxes.length, 3);
    for (const b of boxes) await b.check();
    await s.page.click('dialog button[type="submit"]');
    await s.page.waitForTimeout(400);
    assert.equal(posts.length, 0, 'the third pick is refused before any request');
    await shot(s.page, 'polish-mediator-390.png');
    await boxes[2].uncheck();
    await s.page.click('dialog button[type="submit"]');
    await s.page.waitForTimeout(400);
    assert.equal(posts.length, 1, 'two picks are sent');
    assert.deepEqual(posts[0].emails.sort(), ['a.giai@example.test', 'b.giai@example.test']);
    await s.ctx.close();
  } finally { await browser.close(); }
});
