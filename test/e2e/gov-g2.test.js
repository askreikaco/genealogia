'use strict';
// Governance G2 in the browser (mocked API, no database): the profile ⋯ "Người tin cậy" sheet (managers only: the entry shows
// when the claim state says so; the sheet lists and adds members); "Góp ý của tôi" shows the person's own reputation line;
// the curator vote page ("Người hiệu đính") shows the open vote, the result of a tie, and a vote is sent; the members page
// shows the manager's suggestion to invite a member as Biên tập viên. Screenshots at 390 px light with GP_SHOT_DIR.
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

test('profile ⋯ "Người tin cậy": a manager sees the entry, the sheet lists members and adds one', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'admin', path: '#person/K2' });
    const posted = [];
    await s.page.route('**/api/persons/K2/claim**', (route) => json(route, { person_id: 'K2', kind: 'self', can_claim: false, managed_by_me: false, can_trust: true, managers_count: 0, pending_suggestions: 0 }));
    await s.page.route('**/api/persons/K2/trusted**', (route) => {
      if (route.request().method() === 'GET') return json(route, { items: [{ email: 'tin.cay@example.test', name: 'Thân Thị Tin' }] });
      posted.push(route.request().postDataJSON()); return json(route, { ok: true, email: posted.at(-1).email, on: posted.at(-1).on });
    });
    await s.page.reload(); // the claim state is read when the profile opens: the routes above answer that read
    await s.page.waitForSelector('button[data-menu="K2"][data-menu-ctx="prof"]', { timeout: 15000 });
    await s.page.waitForTimeout(500);
    await s.page.click('button[data-menu="K2"][data-menu-ctx="prof"]');
    await s.page.waitForSelector('[data-act="trusted"]', { timeout: 8000 });
    assert.equal(await s.page.textContent('[data-act="trusted"]'), 'Người tin cậy');
    await s.page.click('[data-act="trusted"]');
    await s.page.waitForSelector('dialog.trust[open] #trustlist li', { timeout: 8000 });
    assert.match(await s.page.textContent('dialog.trust[open]'), /Thân Thị Tin/);
    await s.page.fill('dialog.trust[open] input[name=email]', 'moi.vao@example.test');
    await s.page.click('dialog.trust[open] button[type=submit]');
    await s.page.waitForTimeout(400);
    assert.deepEqual(posted[0], { email: 'moi.vao@example.test', on: true }, 'the add is sent for this profile');
    await shot(s.page, 'g2-trusted-390.png');
    await s.ctx.close();

    // a plain member does not get the entry (the claim state says no)
    const m = await open(browser, { role: 'member', path: '#person/K2' });
    await m.page.route('**/api/persons/K2/claim**', (route) => json(route, { person_id: 'K2', kind: 'self', can_claim: false, managed_by_me: false, can_trust: false, managers_count: 0, pending_suggestions: 0 }));
    await m.page.reload();
    await m.page.waitForSelector('button[data-menu="K2"][data-menu-ctx="prof"]', { timeout: 15000 });
    await m.page.waitForTimeout(500);
    await m.page.click('button[data-menu="K2"][data-menu-ctx="prof"]');
    await m.page.waitForSelector('[data-act="watch"]', { timeout: 8000 });
    assert.equal(await m.page.locator('[data-act="trusted"]').count(), 0, 'no entry for a plain member');
    await m.ctx.close();
  } finally { await browser.close(); }
});

test('Góp ý của tôi: the person\'s own reputation line (signed in only)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#mine' });
    await s.page.route('**/api/me/reputation**', (route) => json(route, { signed_in: true, score: 10, accepted: 12, rejected: 1, days: 365 }));
    await s.page.reload();
    await s.page.waitForSelector('.g2-rep', { timeout: 15000 });
    assert.match(await s.page.textContent('.g2-rep'), /Đóng góp được nhận: 10/);
    assert.match(await s.page.textContent('.g2-rep'), /Chỉ bạn thấy số này/);
    await shot(s.page, 'g2-reputation-390.png');
    await s.ctx.close();
    const g = await open(browser, { role: 'guest', path: '#mine' });
    await g.page.route('**/api/me/reputation**', (route) => json(route, { signed_in: false }));
    await g.page.reload();
    await g.page.waitForTimeout(800);
    assert.equal(await g.page.locator('.g2-rep').count(), 0, 'a guest has no reputation line');
    await g.ctx.close();
  } finally { await browser.close(); }
});

test('Người hiệu đính: the open vote shows its counts; a vote is sent; a tie is shown as kept', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#nguoi-hieu-dinh' });
    const votes = [];
    const motions = [
      { id: 3, kind: 'grant', email: 'cand@example.test', name: 'Dương Văn Ba', status: 'voting', rule: null, vote_until: inDays(9), yes: 3, no: 1, my_vote: null, proposed_by: 'Lê Thị Hiệu' },
      { id: 2, kind: 'remove', email: 'cur@example.test', name: 'Trần Văn Bốn', status: 'rejected', rule: 'vote_tie', vote_until: inDays(-2), yes: 2, no: 2, my_vote: 'grant', proposed_by: 'Tester' },
    ];
    await s.page.route('**/api/gov/curators**', (route) => (route.request().method() === 'GET'
      ? json(route, { curators: [{ email: 'cur@example.test', name: 'Trần Văn Bốn' }], motions, my_email: 'tester@test.local', can_propose: true, days: 14 })
      : json(route, { ok: true })));
    await s.page.route('**/api/gov/motions/3/vote**', (route) => { votes.push(route.request().postDataJSON()); return json(route, { ok: true, choice: votes.at(-1).choice }); });
    await s.page.reload();
    await s.page.waitForSelector('[data-vote-card][data-motion="3"]', { timeout: 15000 });
    assert.match(await s.page.textContent('[data-vote-card][data-motion="3"]'), /Đề nghị làm Người hiệu đính: Dương Văn Ba/);
    assert.match(await s.page.textContent('[data-vote-card][data-motion="3"]'), /3 đồng ý · 1 không đồng ý · cần 3 phiếu/);
    // read the text in the same step that sees it (the page may repaint the card between two reads)
    const tieText = await (await s.page.waitForFunction(() => {
      const t = document.querySelector('#g2cur')?.textContent || '';
      return /hòa phiếu, giữ nguyên/.test(t) ? t : false;
    }, null, { timeout: 8000 })).jsonValue();
    assert.match(tieText, /hòa phiếu, giữ nguyên/, 'the tie is shown as kept');
    await shot(s.page, 'g2-curator-vote-390.png');
    await s.page.click('[data-g2-vote="3"][data-choice="grant"]');
    await s.page.waitForTimeout(500);
    assert.deepEqual(votes[0], { choice: 'grant' }, 'the vote is sent');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Thành viên & quyền: the suggestion is a sub-line on the member row and an item in its ⋯ menu; the thresholds live in Cài đặt dòng họ', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'admin', path: '#members' });
    const roleCalls = [];
    await s.page.route('**/api/members?**', (route) => json(route, { items: [
      { id: 7, email: 'mem@example.test', name: 'Trần Văn Mười', role: 'member', status: 'active', created_at: inDays(-100), editor_suggest: true },
    ], counts: { pending: 0 }, me: 'admin', family: 'duong', thresholds: { editor_at: 10, curator_at: 50 } }));
    await s.page.route('**/api/gov/settings**', (route) => json(route, { editor_at: 10, curator_at: 50 }));
    await s.page.route('**/api/members/7/role**', (route) => { roleCalls.push(route.request().postDataJSON()); return json(route, { ok: true }); });
    await s.page.reload();
    await s.page.waitForSelector('.g2-sug', { timeout: 15000 });
    assert.equal(await s.page.textContent('.g2-sug'), 'Gợi ý: Biên tập viên', 'a sub-line on the member row');
    assert.equal(await s.page.locator('.mrow .g2-sug').count(), 1, 'the sub-line is inside the member row');
    assert.equal(await s.page.locator('#g2thr').count(), 0, 'no thresholds on the members tab');
    assert.equal(await s.page.locator('.msec, [data-g2-promote]').count(), 0, 'no separate block or button for the suggestion');
    assert.doesNotMatch(await s.page.textContent('main'), /Đây chỉ là gợi ý/, 'the separate note is gone');
    await s.page.click('[data-mmenu="7"]');
    await s.page.locator('text=Mời làm Biên tập viên').click();
    await s.page.waitForTimeout(500);
    assert.deepEqual(roleCalls[0], { role: 'editor' }, 'a manager decides: the menu item sends the role');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Cài đặt dòng họ › Thành viên: the thresholds are there, the value is kept', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'admin', path: '#/duong/cai-dat-dong-ho?tab=thanh-vien' });
    await s.page.route('**/api/gov/settings**', (route) => json(route, { editor_at: 10, curator_at: 50 }));
    await s.page.reload(); // the thresholds are read on the tab's first paint: read them again with the mock in place
    // location and value are read in the same step that sees them: the settings page can repaint after the form is drawn
    const seen = await (await s.page.waitForFunction(() => {
      const i = document.querySelector('#mthr #g2thr input[name=editor_at]');
      return i && i.value === '10' ? { inPanel: !!document.querySelector('#fset-panel #mthr #g2thr'), value: i.value } : false;
    }, null, { timeout: 15000 })).jsonValue();
    assert.deepStrictEqual(seen, { inPanel: true, value: '10' }, 'the form sits in the Thành viên panel with the saved value');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('Người hiệu đính: the same vote card, finished motions are dense rows with a result tag, one "Đề nghị" opens the proposal sheet', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#nguoi-hieu-dinh' });
    const proposed = [];
    const motions = [
      { id: 3, kind: 'grant', email: 'cand@example.test', name: 'Dương Văn Ba', status: 'voting', rule: null, vote_until: inDays(9), yes: 3, no: 1, my_vote: null, proposed_by: 'Lê Thị Hiệu' },
      { id: 4, kind: 'remove', email: 'old@example.test', name: 'Võ Văn Bảy', status: 'voting', rule: null, vote_until: inDays(2), yes: 1, no: 0, my_vote: 'grant', proposed_by: 'Tester' },
      { id: 5, kind: 'grant', email: 'ok@example.test', name: 'Đinh Văn Tám', status: 'granted', rule: null, vote_until: inDays(-5), decided_at: inDays(-5), yes: 4, no: 0, my_vote: null, proposed_by: 'Lê Thị Hiệu' },
      { id: 2, kind: 'grant', email: 'no@example.test', name: 'Hồ Văn Chín', status: 'rejected', rule: 'vote_tie', vote_until: inDays(-12), decided_at: inDays(-12), yes: 2, no: 2, my_vote: null, proposed_by: 'Tester' },
    ];
    await s.page.route('**/api/gov/curators**', (route) => json(route, { curators: [{ email: 'cur@example.test', name: 'Trần Văn Bốn' }], motions, my_email: 'tester@test.local', can_propose: true, days: 14 }));
    await s.page.route('**/api/gov/motions**', (route) => { proposed.push(route.request().postDataJSON()); return json(route, { ok: true }); });
    await s.page.reload();
    // read in the same step that sees the painted list: the Thành viên hub can repaint #g2cur ("Đang tải…") between two reads
    const info = await (await s.page.waitForFunction(() => {
      const box = document.getElementById('g2cur');
      if (!box || !box.querySelector('[data-vote-card][data-motion="3"]') || !box.querySelector('.vdone')) return false;
      return {
        cards: [...box.querySelectorAll('[data-vote-card][data-motion]')].map((c) => ({ cls: c.className, h: c.querySelector('.vc-h')?.tagName, meta: !!c.querySelector('.vc-meta'), rowN: c.querySelectorAll('.vc-row .vc-ch').length })),
        done: [...box.querySelectorAll('.vdone')].map((d) => d.querySelector('.vdone-m .rds-tag, .vdone-m .tag')?.textContent || ''),
        btns: box.querySelectorAll('.btn').length,
        heads: [...box.querySelectorAll('h2.mg-h')].map((x) => x.textContent),
        text: box.innerText,
      };
    }, null, { timeout: 15000 })).jsonValue();
    assert.deepEqual(info.cards.map((c) => c.cls), ['vcard', 'vcard'], 'the shared card class');
    assert.ok(info.cards.every((c) => c.h === 'H3' && c.meta && c.rowN === 2), 'title, meta line and two equal choices');
    assert.deepEqual(info.done, ['Đã thông qua', 'Không thông qua']);
    assert.deepEqual(info.heads, ['Người hiệu đính · 1', 'Đang biểu quyết · 2', 'Đã kết thúc · 2']);
    assert.equal(info.btns, 1, 'the one primary on the tab is Đề nghị');
    assert.ok(!/undefined|NaN|null/.test(info.text), 'no "undefined" text');
    assert.equal(await s.page.locator('dialog#g2prop[open]').count(), 0);
    await s.page.click('[data-g2-propose]');
    await s.page.waitForSelector('dialog#g2prop[open] input[name=email]');
    await s.page.fill('dialog#g2prop input[name=email]', 'moi@example.test');
    await s.page.selectOption('dialog#g2prop select[name=kind]', 'remove');
    await s.page.click('dialog#g2prop button[type=submit]');
    await s.page.waitForFunction(() => !document.querySelector('dialog#g2prop[open]'));
    assert.deepEqual(proposed[0], { email: 'moi@example.test', kind: 'remove' }, 'the proposal is sent from the sheet');
    await s.ctx.close();
  } finally { await browser.close(); }
});
