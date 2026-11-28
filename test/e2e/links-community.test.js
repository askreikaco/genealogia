// E2E (PR B2): a join link under the community rule, on a mocked API (no database). The profile shows the 30-day public
// notice with an "Góp ý" button to a signed-in member of either tree; the objection sheet refuses a short reason, sends a
// long one, and then the notice says an objection is on it. No hidden interactive element in the DOM (AUDIT).
// Screenshots into GP_SHOT_DIR when set: 390 light (profile with the notice, the objection form).
//   NODE_PATH=<dir with playwright> node --test test/e2e/links-community.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { AUDIT } = require('./_hidden-mock');

const STUB = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/listui.css"></head>
<body><main id="main" tabindex="-1"><section id="prof" style="padding:16px"></section></main><script type="module">
import * as LK from '/js/links.js';
window.LK = LK;
const draw = () => { document.getElementById('prof').innerHTML = '<h2>Đỗ Thị Hạnh</h2>' + LK.linesHtml('duong', 'P1'); };
window.draw = draw;
LK.setOnChange(draw); LK.wire({ render: draw });
LK.ensure('duong', true);
</script></body></html>`;

const NOTICE_END = new Date(Date.now() + 20 * 86400e3).toISOString();
const item = (over = {}) => ({ id: 7, status: 'pending', stage: 'notice', person: 'P1', other_family: 'mine', other_label: 'Họ Đỗ Thử',
  other_person: 'Q1', other_name: 'Đỗ Thị Hạnh', other_years: '1968', incoming: true, can_decide: false, reason: null, proposed_by: 'ed',
  notice_until: NOTICE_END, objections: 0, my_objection: false, objectable: true, hidden: false, ...over });

async function harness(t, state) {
  const { base, srv } = await startWeb();
  t.after(() => srv.close());
  const browser = await launch();
  t.after(() => browser.close());
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const posts = [];
  await page.route(`${base}/links-stub.html`, (r) => r.fulfill({ contentType: 'text/html', body: STUB }));
  await page.route('**/api/**', async (r) => {
    const req = r.request(); const u = new URL(req.url());
    if (req.method() === 'POST' && /\/api\/links\/\d+\/object$/.test(u.pathname)) {
      const body = JSON.parse(req.postData() || '{}'); posts.push(body);
      state.items = state.items.map((x) => ({ ...x, objections: 1, my_objection: true, objectable: false, stage: 'objected' }));
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, objections: 1 }) });
    }
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: state.items }) });
  });
  await page.goto(`${base}/links-stub.html`);
  await page.waitForFunction(() => window.LK);
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); };
  return { page, posts, shot };
}

test('the profile shows the public notice with an objection button; no hidden control', { skip }, async (t) => {
  const state = { items: [item()] };
  const { page, shot } = await harness(t, state);
  await page.waitForSelector('.xl-notice button[data-xl-object="7"]');
  const text = await page.textContent('.xl-notice');
  assert.match(text, /Cây Họ Đỗ Thử đề nghị: cùng một người với Đỗ Thị Hạnh/);
  assert.match(text, /Góp ý được đến \d{2}\/\d{2}\/\d{4}/);
  assert.deepStrictEqual(await page.evaluate(AUDIT), [], 'no hidden interactive element in the DOM');
  await shot('profile-notice-390-light');
});

test('the objection form refuses a short reason, sends a long one; the notice then shows the objection', { skip }, async (t) => {
  const state = { items: [item()] };
  const { page, posts, shot } = await harness(t, state);
  await page.waitForSelector('.xl-notice button[data-xl-object="7"]');
  await page.click('.xl-notice button[data-xl-object="7"]');
  await page.waitForSelector('dialog.xlink-sheet[open] textarea[name=reason]');
  await page.fill('textarea[name=reason]', 'quá ngắn');
  await page.click('dialog.xlink-sheet[open] button:not([data-cancel]):has-text("Gửi góp ý")');
  await page.waitForSelector('dialog.xlink-sheet[open] .err:has-text("ít nhất 20 ký tự")');
  assert.equal(posts.length, 0, 'a short reason is not sent');
  await page.fill('textarea[name=reason]', 'Cùng tên nhưng cha mẹ trong sổ cũ khác, nên không phải một người.');
  assert.deepStrictEqual(await page.evaluate(AUDIT), [], 'no hidden interactive element in the sheet');
  await shot('objection-form-390-light');
  await page.click('dialog.xlink-sheet[open] button:not([data-cancel]):has-text("Gửi góp ý")');
  await page.waitForSelector('.xl-notice :text("Đã có góp ý")');
  assert.equal(posts.length, 1); assert.match(posts[0].reason, /cha mẹ trong sổ cũ/);
  assert.equal(await page.locator('.xl-notice button[data-xl-object]').count(), 0, 'one objection per person: the button goes');
  assert.match(await page.textContent('.xl-notice'), /Bạn đã góp ý liên kết này/);
});
