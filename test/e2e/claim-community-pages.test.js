// e2e: Nhận quản lý community states in web/js/claim.js against a mocked API (no database): the claim checklist ticking
// as each part is met (no relation note field unless Khác), the claim status sheet with an objection (the claimant sees
// the vote), the stakeholder vote panel (only the votes a viewer may cast are in the page), a stranger's view (no vote
// or file controls), and the trial notice on a tree with a manager. Screenshots at 390 px light (and 1280 px dark for the
// vote panel) into GP_SHOT_DIR when set. Hidden controls are checked: a control the viewer may not use is not in the DOM.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { skip, harness } = require('./_claim-harness');

const DAY = 86400e3;
const now = Date.now();
const CLAIM = { id: 5, status: 'voting', claimant_name: 'Dương Văn An', relation: 'con_chau', relation_note: '', abandoned: false,
  notice_until: now - 60 * DAY, vote_until: now + 25 * DAY, trial_until: null, granted: false, removed: null,
  evidence: 'Sổ gia phả bản chép tay, trang 3, năm 1960 do ông nội viết lại.',
  file: { name: 'so-gia-pha.pdf', mime: 'application/pdf', size: 1200 },
  objections: [{ id: 1, name: 'Dương Thị Cúc', evidence: 'Sổ nhà tôi ghi người này là con nuôi, không thuộc chi trưởng của dòng họ.', created_ms: now - 3 * DAY,
    file: { name: 'ban-khai.pdf', mime: 'application/pdf', size: 800 } }],
  votes: { grant: 1, reject: 1, quorum: 3 },
  timeline: [{ at: now - 60 * DAY, rule: 'open', note: 'con_chau' }, { at: now - 3 * DAY, rule: 'objection', note: 'góp ý: Dương Thị Cúc' }],
  me: { signed_in: true, stakeholder: true, member: false, claimant: true, objector: false, my_vote: null, can_object: false,
    object_block: 'Bạn là người nộp đơn.', can_vote: true, vote_block: null } };
const withMe = (me, extra = {}) => ({ ...CLAIM, ...extra, me: { ...CLAIM.me, ...me } });
const BANNER_VOTE = { state: 'unowned', owners: 0, can_claim: false, block: null, notice: null, my_claim: null,
  contest: { id: 5, vote_until: now + 25 * DAY }, trial: null, days: 90 };

test('the checklist ticks as each part is met; the relation note appears only for Khác; nothing sent until all three', { skip }, async (t) => {
  const h = await harness(t, { theme: 'light', api: (m, p) => {
    if (m === 'GET' && p.startsWith('/api/claims?')) return { state: 'unowned', owners: 0, can_claim: true, block: null, notice: null, my_claim: null, contest: null, trial: null, days: 90 };
    return {};
  } });
  await h.page.evaluate(() => CLM.decorate(document.getElementById('main'), { fam: 'duong' }));
  await h.page.click('[data-claim-open]');
  await h.page.waitForSelector('dialog.dlg[open] [data-checks]');
  const done = () => h.page.$$eval('[data-checks] li', (els) => els.map((e) => e.dataset.done === '1'));
  assert.deepStrictEqual(await done(), [false, false, false], 'all three to do at first');
  assert.strictEqual(await h.page.locator('dialog.dlg input[name=relation_note]').count(), 0, 'no note field unless Khác');
  await h.page.selectOption('dialog.dlg select[name=relation]', 'khac');
  assert.strictEqual(await h.page.locator('dialog.dlg input[name=relation_note]').count(), 1, 'Khác shows its note field');
  assert.strictEqual((await done())[0], false, 'Khác needs its words');
  await h.page.fill('dialog.dlg input[name=relation_note]', 'Người cùng chi');
  assert.strictEqual((await done())[0], true, 'relation is met');
  const short = 'Sổ gia phả bản chép tay, trang 3';
  assert.ok(short.length < 40, 'a short text');
  await h.page.fill('dialog.dlg textarea[name=evidence]', short);
  assert.strictEqual((await done())[1], false, 'under 40 characters: not yet');
  assert.match(await h.page.textContent('[data-checks] [data-k="evidence"] [data-count]'), new RegExp(`${short.length}/40`), 'live counter');
  await h.page.fill('dialog.dlg textarea[name=evidence]', 'Sổ gia phả bản chép tay, trang 3, năm 1960.');
  assert.strictEqual((await done())[1], true, '40+ characters: met');
  await h.shot('claim-form-checklist-390-light');
  await h.page.selectOption('dialog.dlg select[name=relation]', 'con_chau');
  assert.strictEqual(await h.page.locator('dialog.dlg input[name=relation_note]').count(), 0, 'the note field leaves the page when not Khác');
  await h.page.click('dialog.dlg button:has-text("Nộp đơn")');
  assert.strictEqual(h.calls.filter((c) => c.method === 'POST').length, 0, 'no file yet: nothing sent');
  assert.match(await h.page.textContent('[data-err]'), /đính kèm/);
});

test('a claim with an objection: the claimant sees the objection and the vote, without a withdraw control once voting', { skip }, async (t) => {
  const h = await harness(t, { theme: 'light', api: (m, p) => {
    if (m === 'GET' && p.startsWith('/api/claims?')) return BANNER_VOTE;
    if (m === 'GET' && p === '/api/claims/5') return CLAIM;
    return {};
  } });
  await h.page.evaluate(() => CLM.decorate(document.getElementById('main'), { fam: 'duong' }));
  await h.page.click('[data-claim-view="5"]');
  await h.page.waitForSelector('dialog.dlg[open] .cl-obj');
  const text = await h.page.textContent('dialog.dlg');
  assert.ok(text.includes('Đang bỏ phiếu') && text.includes('Dương Thị Cúc') && text.includes('con nuôi'), 'the objection is listed with its evidence');
  assert.ok(text.includes('Tải tệp: so-gia-pha.pdf'), 'the claimant sees the claim file');
  assert.strictEqual(await h.page.locator('dialog.dlg [data-vote]').count(), 2, 'the claimant may vote: both choices');
  assert.strictEqual(await h.page.locator('dialog.dlg [data-object-open]').count(), 0, 'the claimant cannot object to its own claim');
  assert.strictEqual(await h.page.locator('dialog.dlg [data-claim-withdraw]').count(), 0, 'no withdraw once the vote runs');
  await h.shot('claim-notice-objection-390-light');
});

test('the stakeholder vote panel: a member sees the counts and the two choices, the one already cast is marked', { skip }, async (t) => {
  for (const [theme, width, height, name] of [['light', 390, 844, 'claim-vote-panel-390-light'], ['dark', 1280, 900, 'claim-vote-panel-1280-dark']]) {
    const member = withMe({ member: true, claimant: false, my_vote: 'grant', can_object: true, object_block: null }, { votes: { grant: 2, reject: 1, quorum: 3 } });
    const h = await harness(t, { theme, width, height, api: (m, p) => {
      if (m === 'GET' && p.startsWith('/api/claims?')) return BANNER_VOTE;
      if (m === 'GET' && p === '/api/claims/5') return member;
      if (m === 'POST' && p === '/api/claims/5/vote') return { ok: true, choice: 'reject' };
      return {};
    } });
    await h.page.evaluate(() => CLM.decorate(document.getElementById('main'), { fam: 'duong' }));
    await h.page.click('[data-claim-view="5"]');
    await h.page.waitForSelector('dialog.dlg[open] [data-vote="grant"]');
    const txt = await h.page.textContent('dialog.dlg');
    assert.ok(txt.includes('Đồng ý giao quản lý: 2. Không đồng ý: 1. Cần 3 phiếu'), 'the counts and the quorum');
    assert.strictEqual(await h.page.getAttribute('dialog.dlg [data-vote="grant"]', 'aria-pressed'), 'true', 'my vote is marked');
    assert.strictEqual(await h.page.getAttribute('dialog.dlg [data-vote="reject"]', 'aria-pressed'), 'false');
    assert.strictEqual(await h.page.locator('dialog.dlg [data-object-open]').count(), 1, 'a member may object');
    await h.shot(name);
    await h.page.click('dialog.dlg [data-vote="reject"]');
    await h.page.waitForFunction(() => document.body.textContent.includes('Đã ghi phiếu của bạn'));
    const vote = h.calls.find((c) => c.method === 'POST' && c.path === '/api/claims/5/vote');
    assert.deepStrictEqual(vote.body, { choice: 'reject' });
  }
});

test('a stranger sees the claim but none of the vote, file or withdraw controls', { skip }, async (t) => {
  const stranger = withMe({ stakeholder: false, member: false, claimant: false, my_vote: null, can_object: true, object_block: null, can_vote: false,
    vote_block: 'Chỉ thành viên dòng họ, người nộp đơn và người góp ý mới bỏ phiếu.' }, { file: null, objections: [{ id: 1, name: 'Dương Thị Cúc', evidence: 'Sổ nhà tôi ghi khác.'.padEnd(50, '.'), created_ms: now, file: null }] });
  const h = await harness(t, { theme: 'light', api: (m, p) => {
    if (m === 'GET' && p.startsWith('/api/claims?')) return BANNER_VOTE;
    if (m === 'GET' && p === '/api/claims/5') return stranger;
    return {};
  } });
  await h.page.evaluate(() => CLM.decorate(document.getElementById('main'), { fam: 'duong' }));
  await h.page.click('[data-claim-view="5"]');
  await h.page.waitForSelector('dialog.dlg[open] .cl-obj');
  assert.strictEqual(await h.page.locator('dialog.dlg [data-vote]').count(), 0, 'no vote buttons');
  assert.strictEqual(await h.page.locator('dialog.dlg a[href*="/file"]').count(), 0, 'no file link');
  assert.strictEqual(await h.page.locator('dialog.dlg [data-claim-withdraw]').count(), 0, 'no withdraw');
  assert.strictEqual(await h.page.locator('dialog.dlg [data-object-open]').count(), 1, 'a signed-in stranger may object');
});

test('trial: a tree with a manager in its trial shows the trial date on the tree page', { skip }, async (t) => {
  const until = now + 340 * DAY;
  for (const [theme, width] of [['light', 390], ['dark', 1280]]) {
    const h = await harness(t, { theme, width, height: 800, api: (m, p) => {
      if (m === 'GET' && p.startsWith('/api/claims?')) return { state: 'owned', owners: 1, can_claim: false, block: 'Đã có Người quản lý', notice: null, my_claim: null, contest: null,
        trial: { name: 'Dương Văn An', until }, days: 90 };
      return {};
    } });
    await h.page.evaluate(() => CLM.decorate(document.getElementById('main'), { fam: 'duong' }));
    await h.page.waitForSelector('.claim-banner');
    const text = await h.page.textContent('.claim-banner');
    const d = new Date(until).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
    assert.ok(text.includes(`Đang quản lý thử đến ${d}.`), 'the trial date is shown');
    assert.strictEqual(await h.page.locator('[data-claim-open]').count(), 0, 'no claim button on a managed tree');
    await h.shot(`claim-trial-${theme}-${width}`);
  }
});
