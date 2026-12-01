// Family custom URL and permanent link, in the browser. Mocked /api, no database.
//   NODE_PATH=<dir with playwright> [GP_E2E_CHROME=/usr/bin/google-chrome] [GP_SHOT_DIR=<dir>] node --test test/e2e/family-slug.test.js
// Covers: the Đường dẫn tùy chỉnh field validates while typed (form rules at once, "taken" from the server) and saves through the
// confirm sheet; an old custom URL moves the address bar to the current one; the permanent /#/t/<short uid> opens the family.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');

const UID = '0123abcd-1234-4321-8888-aabbccddeeff';
const SHORT = '0123abcd1234';
const OLD = 'duong';
const NEW = 'ho-duong-phu-my';
const TAKEN = 'ho-da-co';
// The screenshots of the settings field come at GP_SLUG_W (390 for a phone, 1600 for desktop); the file names carry it.
const W = Number(process.env.GP_SLUG_W) || 390;

let base; let web;
test.before(async () => { if (skip) return; web = await startWeb(); base = web.base; });
test.after(() => { web?.srv?.close(); });

// One family in the mock; its old custom URL and its permanent ids resolve to it, as the server does.
function famFor(role) {
  return {
    id: 'duong', uid: UID, short_uid: SHORT, slug: NEW, name: 'Họ Dương', han: '楊', visibility: 'public', place: 'Phú Mỹ',
    people: 6, generations: 4, branch_gen: null, branch_order: null, short_name: null, origin_place: null, founder_person_id: null,
    living_visibility: 'private', custom_domain: null, domain_verified_at: null, my_role: role,
  };
}

async function open(browser, { role = 'admin', hash = '/duong/cai-dat-dong-ho?tab=thong-tin', log }) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: W, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  const roles = { duong: role };
  await page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'member', status: 'active', person_id: null, email: 't@test.local', name: 'Tester', google: false, roles });
    if (p === '/api/families') return json({ items: [{ ...famFor(role) }] });
    if (p.startsWith('/api/families/')) {
      const parts = p.split('/'); const ref = decodeURIComponent(parts[3]);
      const known = [famFor(role).id, famFor(role).uid, SHORT, NEW, OLD];
      if (!known.includes(ref) && ref !== TAKEN) return json({ error: 'Không tìm thấy dòng họ.' }, 404);
      if (parts[4] === 'slug-check') {
        const v = u.searchParams.get('slug');
        log.checks.push(v);
        if (v === TAKEN) return json({ ok: false, error: 'Đường dẫn này đã có dòng họ khác dùng.' });
        return json({ ok: true, allowance: { left: 2, free: false, next_change_at: null, blocked: null } });
      }
      if (req.method() === 'PATCH') {
        const b = JSON.parse(req.postData() || '{}'); log.patches.push(b);
        if (b.slug) { log.saved = b.slug; log.confirm = b.slug_confirm; }
        return json({ ok: true, family: { ...famFor(role), slug: log.saved || NEW } });
      }
      return json({ ...famFor(role), slug: NEW, my_role: role });
    }
    if (p.startsWith('/api/suggestions')) return json({ items: [], counts: { pending: 0 } });
    if (p === '/api/me/prefs') return json({ prefs: { follows_families: ['duong'] } });
    return json({});
  });
  await page.goto(base + '/#' + hash);
  return { ctx, page, errors };
}

test('admin: the custom URL field checks while typed and saves through the confirm sheet', { skip }, async (t) => {
  const b = await launch();
  try {
    const log = { patches: [], checks: [], saved: null };
    const s = await open(b, { role: 'admin', log });
    await s.page.waitForSelector('#fslug input[name=slug]', { timeout: 20000 });
    const inp = '#fslug input[name=slug]';
    const err = '#fslug-err';
    const go = '#fslug-go';

    await t.test('the form rules show at once, with the Vietnamese message', async () => {
      await s.page.fill(inp, 'ab');
      await s.page.waitForFunction(() => /ít nhất 3 ký tự/.test(document.querySelector('#fslug-err')?.textContent || ''));
      assert.equal(await s.page.isDisabled(go), true);
      await s.page.fill(inp, 'Ho Duong');
      await s.page.waitForFunction(() => /chỉ gồm chữ thường/.test(document.querySelector('#fslug-err')?.textContent || ''));
      await s.page.fill(inp, 'tat-ca');
      await s.page.waitForFunction(() => /dành cho một mục/.test(document.querySelector('#fslug-err')?.textContent || ''));
      assert.equal(await s.page.isDisabled(go), true);
    });

    await t.test('a free, valid one is checked with the server and can be saved; a taken one says so', async () => {
      await s.page.fill(inp, 'ho-duong-moi');
      await s.page.waitForFunction(() => !document.querySelector('#fslug-go')?.disabled);
      assert.equal(await s.page.textContent(err).then((x) => x.trim()), '');
      assert.match(await s.page.textContent('#fslug-url'), /ho-duong-moi$/);
      await s.page.fill(inp, TAKEN);
      await s.page.waitForFunction(() => /đã có dòng họ khác dùng/.test(document.querySelector('#fslug-err')?.textContent || ''));
      assert.equal(await s.page.isDisabled(go), true);
      if (SHOTS) {
        await s.page.fill(inp, 'ho-duong-moi');
        await s.page.waitForFunction(() => !document.querySelector('#fslug-go')?.disabled);
        await s.page.locator('#fslug').screenshot({ path: path.join(SHOTS, `slug-field-valid-${W}.png`) });
        await s.page.fill(inp, 'ab');
        await s.page.waitForFunction(() => /ít nhất 3/.test(document.querySelector('#fslug-err')?.textContent || ''));
        await s.page.locator('#fslug').screenshot({ path: path.join(SHOTS, `slug-field-invalid-${W}.png`) });
        await s.page.fill(inp, TAKEN);
        await s.page.waitForFunction(() => /đã có dòng họ khác/.test(document.querySelector('#fslug-err')?.textContent || ''));
        await s.page.locator('#fslug').screenshot({ path: path.join(SHOTS, `slug-field-taken-${W}.png`) });
      }
    });

    await t.test('saving asks first; the confirm sheet keeps the old link warning; Đổi saves and moves the page', async () => {
      await s.page.fill(inp, 'ho-duong-moi');
      await s.page.waitForFunction(() => !document.querySelector('#fslug-go')?.disabled);
      await s.page.click(go);
      await s.page.waitForFunction(() => /Đổi đường dẫn tùy chỉnh\?/.test(document.body.innerText));
      assert.match(await s.page.textContent('dialog[open]'), /Còn 2 lần đổi\./);
      assert.match(await s.page.textContent('dialog[open]'), /Đường dẫn cũ vẫn tự chuyển sang đường dẫn mới/);
      assert.equal(await s.page.isDisabled('#fslug-yes'), true, 'the save waits for the retyped name');
      await s.page.fill('dialog[open] input[name=confirm]', 'ho-duong-moi');
      if (SHOTS) await s.page.locator('dialog[open]').screenshot({ path: path.join(SHOTS, `slug-confirm-${W}.png`) });
      await s.page.click('#fslug-yes');
      await s.page.waitForFunction((sh) => location.hash.startsWith('#/t/' + sh + '/cai-dat-dong-ho'), SHORT);
      assert.deepEqual(log.patches.at(-1), { slug: 'ho-duong-moi', slug_confirm: 'ho-duong-moi' });
    });
    assert.deepEqual(s.errors, []);
    await s.ctx.close();
  } finally { await b.close(); }
});

test('an old custom URL moves the address bar to the current one; the permanent link opens the family', { skip }, async () => {
  const b = await launch();
  try {
    const log = { patches: [], checks: [] };
    const s = await open(b, { role: 'member', hash: `/${OLD}/tree`, log });
    await s.page.waitForFunction((n) => location.hash.startsWith('#/t/' + n + '/'), SHORT, { timeout: 20000 });
    assert.equal(await s.page.evaluate(() => location.hash.startsWith('#/duong/')), false, 'the old URL is replaced');
    await s.ctx.close();

    const s2 = await open(b, { role: 'member', hash: `/t/${SHORT}`, log });
    await s2.page.waitForFunction((n) => location.hash.startsWith('#/t/' + n), SHORT, { timeout: 20000 });
    assert.equal(await s2.page.evaluate((n) => location.hash.startsWith('#/t/' + n) && !location.hash.includes('ho-duong-phu-my'), SHORT), true, 'the permanent link stays the address');
    await s2.ctx.close();
  } finally { await b.close(); }
});
