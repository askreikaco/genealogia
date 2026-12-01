'use strict';
// G1 (owner 2026-11-30): consent is given when an account is created, so no write is gated and no write dialog shows a
// notice. Three write dialogs (invite, role, reject) submit with no header and no notice. Screenshots with GP_SHOT_DIR.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');

const MEMBER = { id: 'M1', email: 'binh@example.com', name: 'Bình', role: 'member', status: 'active', fam: 'duong' };
const SUGGESTION = { id: 1, status: 'pending', person_id: 'K2', person_name: 'Dương Văn Hai', is_new: false, note: '', by_name: 'Khách', by_contact: '',
  created_at: '2026-11-30T03:00:00.000Z', fam: 'duong', why: 'Nghe bà kể', pledged: true,
  changes: [{ field: 'note', old: null, new: 'Góp ý thử', proposed: 'Góp ý thử', current: null, status: 'clean', edited: false, unknown_base: false }] };

let srv, base = '';
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; base = w.base; setBase(w.base);
});
test.after(() => { srv?.close(); });

const shot = (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); return page.screenshot({ path: path.join(SHOTS, name) }); } };
const waitUntil = async (fn, ms = 8000) => {
  const t = Date.now();
  while (!(await fn())) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 100)); }
};

// The mocked server: every write is accepted; the log keeps each write and whether it carried a consent header (none does).
async function gate(page, st) {
  await page.route('**/api/**', (route, req) => {
    const p = new URL(req.url()).pathname; const m = req.method();
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'owner', status: 'active', person_id: null, email: 'tester@test.local', name: 'Tester', google: false, roles: { duong: 'owner' }, acct: 'g-test', accounts: 1, pledged_at: '2026-11-30T03:00:00.000Z', pledged_how: 'khi tạo tài khoản' });
    if (p === '/api/members' && m === 'GET') return json({ items: [MEMBER] });
    if (p.startsWith('/api/suggestions') && m === 'GET') return json({ counts: { pending: 1 }, items: [SUGGESTION] });
    if (m === 'GET') return route.fallback();
    st.log.push({ path: p, method: m, via: req.headers()['x-gp-pledge'] || '' });
    return json({ ok: true });
  });
}
const newState = () => ({ log: [] });
const dlgOpen = (page, title, ms = 15000) => page.waitForSelector(`dialog[open] h2:has-text("${title}")`, { timeout: ms });
// The page repaints after a reload: a click can land before the surface is ready, so the open is tried again.
async function openDialog(page, s) {
  for (let i = 0; i < 4; i++) { await s.open(page); try { await dlgOpen(page, s.title, 3000); return; } catch {} }
  await dlgOpen(page, s.title);
}
const primary = 'dialog[open] form .row.end button:not(.gh)';

const SURFACES = [
  { name: 'invite', title: 'Mời thành viên', page: '#members', open: async (page) => { await page.waitForSelector('#minv', { timeout: 15000 }); for (let i = 0; i < 4; i++) { await page.locator('#minv').evaluate((el) => el.click()); try { await page.getByText('Mời qua email', { exact: true }).click({ timeout: 3000 }); return; } catch {} } }, fill: async (page) => { await page.fill('dialog[open] input[name=email]', 'moi@example.com'); }, path: '/api/members/invite' },
  { name: 'role', title: 'Đổi vai trò', page: '#members', open: async (page) => { await page.waitForSelector('[data-mmenu="M1"]', { timeout: 15000 }); for (let i = 0; i < 4; i++) { await page.locator('[data-mmenu="M1"]').evaluate((el) => el.click()); const it = page.locator('.rds-menu__item, [role=menuitem]', { hasText: 'Đổi vai trò' }).first(); try { await it.waitFor({ timeout: 2000 }); await it.evaluate((el) => el.click()); return; } catch {} } }, fill: async () => {}, path: '/api/members/M1/role' },
  { name: 'reject', title: 'Từ chối góp ý', page: '#review', open: async (page) => { await page.waitForSelector('[data-rv="reject"]', { timeout: 15000 }); await page.locator('[data-rv="reject"]').evaluate((el) => el.click()); }, fill: async () => {}, path: '/api/suggestions/1/reject' },
];

for (const vp of [{ width: 390, height: 844, tag: '390' }, { width: 1600, height: 1000, tag: '1600' }]) {
  test(`write dialogs (${vp.tag}px): no consent notice, the write goes through, no header is sent`, { skip }, async () => {
    const browser = await launch();
    browser.pledgeOff = true;
    try {
      for (const s of SURFACES) {
        const st = newState();
        const r = await open(browser, { role: 'owner', path: s.page, viewport: { width: vp.width, height: vp.height } });
        await gate(r.page, st);
        await r.page.reload();
        await openDialog(r.page, s);
        await s.fill(r.page);
        assert.equal(await r.page.locator('[data-pledge-note]').count(), 0, `${s.name}: no notice on a write dialog`);
        await shot(r.page, `${s.name}-dialog-${vp.tag}.png`);
        await r.page.locator(primary).evaluate((el) => el.click());
        await waitUntil(() => st.log.some((x) => x.path === s.path));
        assert.ok(st.log.every((x) => x.via === ''), `${s.name}: no consent header on the write`);
        await r.ctx.close();
      }
    } finally { await browser.close(); }
  });
}
