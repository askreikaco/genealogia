'use strict';
// Shared by the claim e2e tests: a stub page that loads web/js/claim.js and a mocked API (no database). The harness
// records every call and screenshots into GP_SHOT_DIR when it is set. Used by claim-pages and claim-community-pages.
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');

const STUB = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/listui.css"></head>
<body><main id="main" tabindex="-1"></main><script type="module">
import * as CLM from '/js/claim.js';
window.CLM = CLM;
const S = { familyName: (f) => (f === 'duong' ? 'Họ Dương' : 'Họ Thử'), followedFams: () => ['duong', 'mine-tree'], roleIn: (f) => (f === 'mine-tree' ? 'owner' : 'guest'), signedIn: () => true };
window.dialog = (html, onSubmit) => {
  document.querySelectorAll('dialog.dlg').forEach((x) => { x.close(); x.remove(); });
  const d = document.createElement('dialog'); d.className = 'dlg';
  d.innerHTML = '<form method="dialog" class="form-stack">' + html + '<p class="err" data-err></p></form>';
  document.body.append(d); d.showModal();
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try { await onSubmit(new FormData(e.target), d); d.close(); d.remove(); }
    catch (err) { d.querySelector('[data-err]').textContent = err.message; }
  };
  d.querySelector('[data-cancel]')?.addEventListener('click', () => { d.close(); d.remove(); });
  return d;
};
CLM.init({ render: () => {}, S, dialog: window.dialog }); CLM.wire();
</script></body></html>`;

// viewport: { width, height, scheme } (390 light by default). api(method, pathAndSearch, body) returns the JSON reply.
async function harness(t, { theme = 'light', width = 390, height = 844, api }) {
  const { base, srv } = await startWeb();
  t.after(() => srv.close());
  const browser = await launch();
  t.after(() => browser.close());
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: theme });
  const page = await ctx.newPage();
  const calls = [];
  await page.route(`${base}/claim-stub.html`, (r) => r.fulfill({ contentType: 'text/html', body: STUB }));
  await page.route('**/api/**', async (r) => {
    const req = r.request(); const u = new URL(req.url());
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    calls.push({ method: req.method(), path: u.pathname, search: u.search, body });
    const out = api(req.method(), u.pathname + u.search, body);
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(out) });
  });
  await page.goto(`${base}/claim-stub.html`);
  await page.waitForFunction(() => window.CLM);
  return { page, calls, shot: async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); } };
}

module.exports = { skip, harness, STUB };
