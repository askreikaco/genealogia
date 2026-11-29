'use strict';
// Governance G3 in the browser (mocked API, no database): a verified profile shows the badge and the ⋯ "Xác minh hồ sơ"
// sheet (a passed status, an open vote that a member can answer); a locked field shows its notice on the profile; the
// "Thảo luận" tab lists the threads and shows a mediator's comment with the badge; Cài đặt has the mediator opt-in.
// Screenshots at 390 px light with GP_SHOT_DIR (scratch: scratchpad/g3/shots).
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

test('a verified profile: the badge, and the ⋯ "Đề nghị xác minh" sheet with an open vote a member answers', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#person/K2' });
    const votes = [];
    await s.page.route('**/api/persons/K2/gov**', (route) => json(route, { verified: true, verified_at: inDays(-30), locks: [], member: true, has_goc: true,
      can_direct: false, my_email: 'tester@test.local', threads: [],
      motion: { id: 7, kind: 'remove', vote_until: Date.now() + 9 * 86400e3, yes: 2, no: 1, my_vote: null, days: 14 } }));
    await s.page.route('**/api/gov/verify-motions/7/vote**', (route) => { votes.push(route.request().postDataJSON()); return json(route, { ok: true, choice: 'grant' }); });
    await s.page.reload();
    await s.page.waitForSelector('[data-g3-badge]', { timeout: 15000 });
    assert.match(await s.page.textContent('[data-g3-badge]'), /Đã xác minh/);
    await shot(s.page, 'g3-verified-390.png');
    await s.page.click('button[data-menu="K2"][data-menu-ctx="prof"]');
    await s.page.waitForSelector('[data-act="verify"]', { timeout: 8000 });
    assert.equal(await s.page.textContent('[data-act="verify"]'), 'Đề nghị xác minh');
    await s.page.click('[data-act="verify"]');
    await s.page.waitForSelector('dialog.g3[open] [data-g3-vote="yes"]', { timeout: 8000 });
    assert.match(await s.page.textContent('dialog.g3[open]'), /Đang biểu quyết đề nghị gỡ xác minh/);
    await s.page.click('dialog.g3[open] [data-g3-vote="yes"]');
    await s.page.waitForTimeout(300);
    assert.deepEqual(votes[0], { choice: 'yes' }, 'a member answers the open vote');
    await shot(s.page, 'g3-vote-390.png');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('a locked field shows its notice on the profile, with a way to the discussion', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'editor', path: '#person/K2' });
    await s.page.route('**/api/persons/K2/gov**', (route) => json(route, { verified: false, verified_at: null, member: true, has_goc: true,
      can_direct: false, my_email: 'tester@test.local', threads: [], motion: null,
      locks: [{ field: 'birth_place', until: inDays(14) }] }));
    await s.page.reload();
    await s.page.waitForSelector('.g3-lock', { timeout: 15000 });
    assert.match(await s.page.textContent('.g3-lock'), /Mục “Nơi sinh” đang bị khóa/);
    await shot(s.page, 'g3-locked-390.png');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('the Thảo luận tab: threads, a mediator comment with the badge; Cài đặt has the mediator opt-in', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#person/K2' });
    await s.page.route('**/api/persons/K2/gov**', (route) => json(route, { verified: false, locks: [], member: true, has_goc: true, can_direct: false,
      my_email: 'tester@test.local', motion: null, threads: [{ id: 31, key: 'lock:birth_place', title: 'Mục bị khóa: birth_place', auto: true, count: 2 }] }));
    await s.page.route('**/api/threads/31**', (route) => json(route, {
      thread: { id: 31, person_id: 'K2', key: 'lock:birth_place', title: 'Mục bị khóa: birth_place', auto: true },
      comments: [
        { id: 1, name: 'Thân Thị Ba', mine: false, mediator: false, body: 'Sổ gia phả ghi là Củ Chi.', withdrawn: false, hidden: false, edited: false, can_edit: false, created_at: inDays(-1) },
        { id: 2, name: 'Hòa giải viên Lê', mine: false, mediator: true, body: 'Mình đề nghị đối chiếu với bia mộ trước khi đổi.', withdrawn: false, hidden: false, edited: false, can_edit: false, created_at: inDays(-1) },
      ],
      mediators: [{ email: 'hoa.giai@example.test', name: 'Hòa giải viên Lê' }], can_comment: true, can_invite: true, can_hide: false, me: 'tester@test.local', rate: { max: 6, minutes: 10 } }));
    await s.page.route('**/api/me/mediator**', (route) => json(route, { signed_in: true, on: false }));
    await s.page.reload();
    await s.page.waitForSelector('[data-g3-thread-id="31"]', { timeout: 15000 });
    await s.page.click('[data-g3-thread-id="31"]');
    await s.page.waitForSelector('.g3-c .g3-med', { timeout: 8000 });
    assert.match(await s.page.textContent('.g3-c:has(.g3-med)'), /Mình đề nghị đối chiếu/);
    assert.match(await s.page.textContent('.g3-meds'), /không quyết định thay dòng họ/);
    await shot(s.page, 'g3-thread-390.png');
    await s.ctx.close();

    const st = await open(browser, { role: 'member', path: '#settings' });
    await st.page.route('**/api/me/mediator**', (route) => json(route, { signed_in: true, on: false }));
    await st.page.reload();
    await st.page.waitForSelector('#g3-med:not([disabled])', { timeout: 15000 });
    await st.page.click('#g3-med');
    await st.page.waitForTimeout(300);
    assert.match(await st.page.textContent('main'), /Tôi sẵn sàng làm hòa giải viên/);
    await shot(st.page, 'g3-mediator-390.png');
    await st.ctx.close();
  } finally { await browser.close(); }
});
