// e2e: Nhận quản lý in web/js/claim.js against a mocked API (no database), community rules: the banner on an unclaimed
// tree, the claim sheet (checklist, sent with relation, evidence and file), the notice banner with Rút đơn, the join
// sheet (Kết nối cây của tôi: two pickers, one link sent), and the moderation screen (remove with a reason; no approve or
// reject control exists). Screenshots at 390 px, light and dark, into GP_SHOT_DIR when set.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { skip, harness } = require('./_claim-harness');

const UNOWNED = { state: 'unowned', owners: 0, can_claim: true, block: null, notice: null, my_claim: null, contest: null, trial: null, days: 90 };
const NOTICE = { state: 'unowned', owners: 0, can_claim: false, block: null,
  notice: { until: Date.now() + 12 * 86400e3, days_left: 12, abandoned: false, count: 1, id: 5 },
  my_claim: { id: 5, status: 'notice', notice_until: Date.now() + 12 * 86400e3, vote_until: null }, contest: null, trial: null, days: 90 };

test('unclaimed tree: the banner says the community holds it; the sheet is a checklist and sends relation, evidence and file', { skip }, async (t) => {
  for (const theme of ['light', 'dark']) {
    const h = await harness(t, { theme, api: (m, p) => {
      if (m === 'GET' && p.startsWith('/api/claims?')) return UNOWNED;
      if (m === 'POST' && p.startsWith('/api/claims?')) return { ok: true, id: 9, notice_until: Date.now() + 90 * 86400e3, abandoned: false };
      return {};
    } });
    await h.page.evaluate(() => CLM.decorate(document.getElementById('main'), { fam: 'duong' }));
    await h.page.waitForSelector('.claim-banner [data-claim-open]');
    const banner = await h.page.textContent('.claim-banner');
    assert.ok(banner.includes('Cây này đang được cộng đồng Gia Phả tạm giữ. Ai có đủ bằng chứng có thể nhận quản lý.'), 'community wording');
    assert.ok(!banner.includes('chỉ để xem') && !banner.includes('quản trị ứng dụng'), 'no app-admin wording');
    assert.ok(banner.includes('Kết nối cây của tôi'), 'join action shows for a signed-in person');
    await h.shot(`claim-banner-unowned-${theme}`);
    await h.page.click('[data-claim-open]');
    await h.page.waitForSelector('dialog.dlg[open]');
    assert.ok((await h.page.textContent('dialog.dlg')).includes('90 ngày'), 'the sheet says the notice is 90 days');
    await h.page.click('dialog.dlg button:has-text("Nộp đơn")');
    assert.strictEqual(h.calls.filter((c) => c.method === 'POST').length, 0, 'nothing sent while the checklist is not met');
    assert.match(await h.page.textContent('[data-err]'), /quan hệ/, 'the sheet says what is missing');
    await h.page.selectOption('dialog.dlg select[name=relation]', 'ho_hang');
    await h.page.fill('dialog.dlg textarea[name=evidence]', 'Sổ gia phả bản chép tay, trang 3, năm 1960 do ông nội viết lại.');
    await h.page.setInputFiles('dialog.dlg input[name=file]', { name: 'so.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 thử') });
    await h.page.click('dialog.dlg button:has-text("Nộp đơn")');
    await h.page.waitForFunction(() => !document.querySelector('dialog.dlg[open]'));
    const post = h.calls.find((c) => c.method === 'POST');
    assert.ok(post, 'a claim was sent');
    assert.match(post.search, /family=duong/);
    assert.strictEqual(post.body.relation, 'ho_hang');
    assert.strictEqual(post.body.relation_note, '');
    assert.match(post.body.evidence, /^Sổ gia phả/);
    assert.strictEqual(post.body.file.name, 'so.pdf');
    assert.strictEqual(post.body.file.type, 'application/pdf');
  }
});

test('notice banner: days left, the public notice, Rút đơn for the claimant (no claim button while open)', { skip }, async (t) => {
  for (const theme of ['light', 'dark']) {
    const h = await harness(t, { theme, api: (m, p) => {
      if (m === 'GET' && p.startsWith('/api/claims?')) return NOTICE;
      if (m === 'POST' && p.endsWith('/withdraw')) return { ok: true };
      return {};
    } });
    await h.page.evaluate(() => CLM.decorate(document.getElementById('main'), { fam: 'duong' }));
    await h.page.waitForSelector('.claim-banner [data-claim-withdraw]');
    const text = await h.page.textContent('.claim-banner');
    assert.ok(text.includes('Đơn đang được công khai góp ý') && text.includes('còn 12 ngày'), 'public notice with days left');
    assert.strictEqual(await h.page.locator('[data-claim-open]').count(), 0, 'no second claim while one is open');
    await h.shot(`claim-notice-banner-${theme}`);
    await h.page.click('[data-claim-withdraw]');
    await h.page.waitForFunction(() => document.body.textContent.includes('Đã rút đơn'));
    assert.ok(h.calls.some((c) => c.method === 'POST' && c.path === '/api/claims/5/withdraw'), 'withdraw posts to the claim');
  }
});

test('join sheet: pick a person of my tree and one of this tree, the link is sent with both', { skip }, async (t) => {
  const h = await harness(t, { theme: 'light', api: (m, p) => {
    if (m === 'GET' && p.startsWith('/api/claims?')) return UNOWNED;
    if (m === 'GET' && p.startsWith('/api/links/search')) return p.includes('family=mine-tree') ? { items: [{ id: 'P10', name: 'Hồ Thị Mai', years: '1950' }] } : { items: [{ id: 'P20', name: 'Hồ Thị Mai', years: '' }] };
    if (m === 'POST' && p === '/api/links') return { ok: true, id: 3, status: 'pending' };
    return {};
  } });
  await h.page.evaluate(() => CLM.decorate(document.getElementById('main'), { fam: 'duong' }));
  await h.page.waitForSelector('[data-join-open]');
  await h.page.click('[data-join-open]');
  await h.page.waitForSelector('dialog.dlg[open]');
  await h.page.fill('[data-pick="person"] [data-pick-q]', 'Mai');
  await h.page.click('[data-pick-id="P10"]');
  await h.page.fill('[data-pick="other_person"] [data-pick-q]', 'Mai');
  await h.page.click('[data-pick-id="P20"]');
  await h.shot('claim-join-sheet');
  await h.page.click('dialog.dlg button:has-text("Gửi đề nghị")');
  await h.page.waitForFunction(() => !document.querySelector('dialog.dlg[open]'));
  const post = h.calls.find((c) => c.method === 'POST' && c.path === '/api/links');
  assert.deepStrictEqual({ family: post.body.family, person: post.body.person, other_family: post.body.other_family, other_person: post.body.other_person },
    { family: 'mine-tree', person: 'P10', other_family: 'duong', other_person: 'P20' });
});

test('moderation: the screen has no approve or reject control; removing asks for a reason and sends it', { skip }, async (t) => {
  for (const theme of ['light', 'dark']) {
    const data = { now: Date.now(), links: [],
      claims: [
        { id: 1, family_id: 'duong', family_name: 'Họ Dương', claimant_name: 'Dương Văn An', claimant_email: 'an@x.t', evidence: 'Sổ gia phả bản chép tay, trang 3 và lời kể.',
          relation: 'con_chau', abandoned: false, status: 'notice', tree_state: 'unowned', created_ms: Date.now() - 25 * 86400e3, until: Date.now() + 65 * 86400e3, file: { name: 'so.pdf', mime: 'application/pdf', size: 900 } },
        { id: 2, family_id: 'vuong', family_name: 'Họ Vương', claimant_name: 'Vương Thị Bình', claimant_email: 'binh@x.t', evidence: 'Giấy báo tử của chủ họ cũ, năm 2019.',
          relation: 'ho_hang', abandoned: true, status: 'voting', tree_state: 'abandoned', created_ms: Date.now() - 5 * 86400e3, until: Date.now() + 25 * 86400e3, vote_until: Date.now() + 25 * 86400e3, file: null },
      ] };
    const h = await harness(t, { theme, api: (m, p) => {
      if (m === 'GET' && p === '/api/app/claims') return data;
      if (m === 'POST' && p.endsWith('/remove')) return { ok: true };
      return {};
    } });
    await h.page.evaluate(() => CLM.reviewPage(document.getElementById('main')));
    await h.page.waitForSelector('[data-mod-remove="1"]');
    assert.strictEqual(await h.page.locator('[data-admin-approve], [data-admin-reject], button:has-text("Duyệt làm"), button:has-text("Từ chối đơn")').count(), 0, 'no approve or reject control');
    await h.shot(`claim-moderation-${theme}`);
    await h.page.click('[data-mod-remove="1"]');
    await h.page.waitForSelector('dialog.dlg[open]');
    assert.strictEqual(h.calls.filter((c) => c.path === '/api/app/claims/1/remove').length, 0, 'nothing sent before the reason is confirmed');
    await h.page.click('dialog.dlg button:has-text("Tiếp tục")');
    await h.page.waitForSelector('dialog#dcf[open]');
    assert.match(await h.page.textContent('dialog#dcf'), /không còn hiện trên trang dòng họ/, 'the danger confirm says what is lost');
    await h.page.click('dialog#dcf button:has-text("Gỡ đơn")');
    await h.page.waitForFunction(() => !document.querySelector('dialog#dcf[open]'));
    const rm = h.calls.find((c) => c.path === '/api/app/claims/1/remove');
    assert.deepStrictEqual(rm.body, { reason: 'illegal', note: '' });
  }
});
