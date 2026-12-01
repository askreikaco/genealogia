'use strict';
// Per-person invite links in the browser (mocked API, no database): the + menu on Thành viên & quyền ("Mời qua email" or
// "Tạo liên kết mời"); the create sheet; the result with the link and a QR that DECODES to the link (jsqr + pngjs, the
// same encoder options as the server); the list with Thu hồi (confirm); the guest page #/moi/<token> (crest, name, the
// Google sign-in button: 48 px, full width on phone, capped at 320 px on desktop); the sign-in brings the link back and
// redeems it; expired; already a member. Screenshots (390 and 1600, dsf 2) with GP_SHOT_DIR.
// Run: NODE_PATH=<dir with node_modules/playwright> node --test test/e2e/invite-links.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { setBase, open } = require('./_form-mock');

// The server's own encoder and decoder dependencies (devDependencies of server/, same versions as the server's QR).
const SERVER = path.join(__dirname, '..', '..', 'server');
const QRCode = require(path.join(SERVER, 'node_modules', 'qrcode'));
const jsQR = require(path.join(SERVER, 'node_modules', 'jsqr'));
const { PNG } = require(path.join(SERVER, 'node_modules', 'pngjs'));
const INV = require(path.join(SERVER, 'invite-rules'));

const TOKEN = 'Qm9vdFRva2VuX2ZvclRlc3RzXzQzY2hhcmFjdGVyc18wMTIzNA';
const URL_ = `https://example.test/#/moi/${TOKEN}`;
const FAM = { id: 'duong', name: 'Họ Dương' };
const LINK = { id: 1, label: 'Chú Ba', role: 'member', created_by: 'Tester', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 864e5).toISOString(),
  max_uses: 1, uses: 0, revoked_at: null, revoked_by: null, status: 'active', status_label: 'Đang dùng' };
const PEEK = { fam: FAM.id, family: FAM.name, han: '', has_emblem: false, emblem_v: 0, slug: FAM.id, label: 'Chú Ba', role: 'member', status: 'active' };

let srv, base = '';
test.before(async () => {
  if (skip) return;
  const w = await startWeb(); srv = w.srv; base = w.base; setBase(w.base);
});
test.after(() => { srv?.close(); });

const shot = (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); return page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); } };
const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const membersMock = (page) => page.route('**/api/members**', (route) => json(route, { items: [], counts: { pending: 0 }, me: 'owner', family: 'duong' }));

test('admin: the + menu offers "Mời qua email" and "Tạo liên kết mời"; the search keeps its width; the create sheet makes a link', { skip }, async () => {
  const browser = await launch();
  try {
    const QR_SVG = await QRCode.toString(URL_, INV.QR_OPTS);
    for (const [w, h, tag] of [[390, 844, '390'], [1600, 900, '1600']]) {
      const s = await open(browser, { role: 'owner', path: '#members', viewport: { width: w, height: h } });
      const posted = [];
      await membersMock(s.page);
      await s.page.route('**/api/invites**', async (route) => {
        const req = route.request(); if (!req.url().includes('/api/invites?')) return route.fallback();
        if (req.method() === 'GET') return json(route, { items: [LINK], family: 'duong' });
        const body = req.postDataJSON(); posted.push(body);
        await json(route, { ok: true, id: 2, url: URL_, qr_svg: QR_SVG, invite: { ...LINK, id: 2, label: body.label } });
      });
      await s.page.reload();
      await s.page.waitForSelector('#minv', { timeout: 15000 });
      assert.equal(await s.page.$('#minvlink'), null, 'no second button in the toolbar');
      await s.page.waitForFunction(() => { const e = document.querySelector('#mq2'); return !!e && e.getBoundingClientRect().width > 0; }, null, { timeout: 8000 });
      const search = await s.page.evaluate(() => document.querySelector('#mq2').getBoundingClientRect().width);
      assert.ok(search >= 200, `the search keeps its width (${search}px at ${w})`);
      await s.page.click('#minv');
      await s.page.waitForSelector('text=Tạo liên kết mời', { timeout: 8000 });
      assert.ok(await s.page.$('text=Mời qua email'), 'the menu offers the email invite too');
      await shot(s.page, `invite-menu-${tag}.png`);
      await s.page.click('text=Tạo liên kết mời');
      await s.page.waitForSelector('dialog.dlg[open] input[name=label]', { timeout: 8000 });
      const sheet = await s.page.textContent('dialog.dlg[open]');
      for (const t of ['Tên gợi nhớ', 'Vai trò', 'Hết hạn sau', '7 ngày', '30 ngày', '90 ngày', 'Số lần dùng']) assert.ok(sheet.includes(t), `form has ${t}`);
      assert.equal(await s.page.$eval('dialog.dlg[open] input[name=max_uses]', (el) => el.value), '1', 'one use by default');
      assert.equal(await s.page.$eval('dialog.dlg[open] input[name=days][value="30"]', (el) => el.checked), true, '30 days by default');
      assert.equal(await s.page.$eval('dialog.dlg[open] select[name=role]', (el) => el.value), 'member', 'Thành viên by default');
      assert.deepEqual(await s.page.$$eval('dialog.dlg[open] select[name=role] option', (os) => os.map((o) => o.value)), ['member', 'editor'], 'never Quản trị');
      await shot(s.page, `invite-create-form-${tag}.png`);
      await s.page.fill('dialog.dlg[open] input[name=label]', 'Chú Ba');
      await s.page.click('dialog.dlg[open] form button:not([type])');
      await s.page.waitForSelector('#inv-link', { timeout: 8000 });
      assert.equal(await s.page.inputValue('#inv-link'), URL_);
      assert.match(await s.page.textContent('dialog.dlg[open]'), /Liên kết chỉ hiện một lần\. Ai có liên kết đều vào được — chỉ gửi riêng cho người này\./);
      assert.ok(await s.page.$('#inv-copy'), 'Sao chép');
      assert.deepEqual(posted[0], { label: 'Chú Ba', role: 'member', days: 30, max_uses: 1 });
      // The QR is decoded from a screenshot of the element: it must be the invite link.
      const png = await s.page.locator('.inv-qr').screenshot({ type: 'png' });
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `invite-qr-element-${tag}.png`), png); }
      const img = PNG.sync.read(png);
      const code = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
      assert.ok(code, 'the QR decodes');
      assert.equal(code.data, URL_, 'the QR is the invite link');
      assert.equal(await noOverflow(s.page), true, 'no horizontal scroll');
      await shot(s.page, `invite-result-qr-${tag}.png`);
      await s.ctx.close();
    }
  } finally { await browser.close(); }
});

test('admin: the list shows the link with its status; Thu hồi asks first, then the link is revoked', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'owner', path: '#members', viewport: { width: 390, height: 844 } });
    let items = [LINK]; const revoked = [];
    await membersMock(s.page);
    await s.page.route('**/api/invites**', (route) => {
      const req = route.request();
      if (req.url().includes('/api/invites/1/revoke')) { revoked.push(req.url()); items = [{ ...LINK, status: 'revoked', status_label: 'Đã thu hồi', revoked_at: new Date().toISOString() }]; return json(route, { ok: true }); }
      return req.url().includes('/api/invites?') && req.method() === 'GET' ? json(route, { items, family: 'duong' }) : route.fallback();
    });
    await s.page.reload();
    // the members tab shows one row with the count; the list opens in a sheet
    // the text is read in the step that sees the count (the row is painted again after the list loads)
    const rowText = await (await s.page.waitForFunction(() => { const t = document.querySelector('#minvrow')?.textContent || ''; return /Liên kết mời · 1/.test(t) ? t : false; }, null, { timeout: 15000 })).jsonValue();
    assert.equal(await s.page.locator('#invbox').count(), 0, 'no list box on the members tab');
    assert.match(rowText, /Liên kết mời · 1/); assert.match(rowText, /Mỗi người một liên kết riêng/);
    await s.page.click('#minvrow');
    await s.page.waitForSelector('[data-inv-revoke="1"]', { timeout: 15000 });
    // the sheet can repaint after the button appears: wait for its exact final text and read it in the same step
    const row = await (await s.page.waitForFunction(() => { const t = document.querySelector('dialog[open] #invsheet')?.textContent || ''; return t.includes('Liên kết mời · Họ Dương') && t.includes('Đã dùng 0/1') ? t : false; }, null, { timeout: 15000 })).jsonValue();
    assert.match(row, /Liên kết mời · Họ Dương/);
    assert.match(row, /Chú Ba/); assert.match(row, /Đang dùng/); assert.match(row, /Đã dùng 0\/1/);
    assert.match(row, /Liên kết chỉ hiện một lần khi tạo/);
    await shot(s.page, 'invite-list-390.png');
    await s.page.setViewportSize({ width: 1600, height: 900 });
    await shot(s.page, 'invite-list-1600.png');
    await s.page.setViewportSize({ width: 390, height: 844 });
    await s.page.click('[data-inv-revoke="1"]');
    await s.page.waitForSelector('dialog[open] button', { timeout: 8000 });
    assert.match(await s.page.locator('dialog[open]').last().textContent(), /Thu hồi liên kết “Chú Ba”/); // the confirm opens over the list sheet
    assert.equal(revoked.length, 0, 'nothing is sent before the confirm');
    await shot(s.page, 'invite-revoke-confirm-390.png');
    await s.page.locator('dialog[open] button', { hasText: 'Thu hồi' }).last().click();
    await s.page.waitForSelector('[data-inv-revoke]', { state: 'detached', timeout: 8000 });
    assert.equal(revoked.length, 1);
    assert.match(await s.page.textContent('dialog[open] #invsheet'), /Đã thu hồi/);
    assert.equal(await noOverflow(s.page), true);
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('guest: #/moi/<token> shows the crest, name, who is invited where, and the 48 px sign-in button (phone full width, desktop capped at 320)', { skip }, async () => {
  const browser = await launch();
  try {
    for (const [w, h, tag] of [[390, 844, '390'], [1600, 900, '1600']]) {
      const s = await open(browser, { role: 'guest', path: `#/moi/${TOKEN}`, viewport: { width: w, height: h } });
      const peeks = [];
      await s.page.route('**/api/invites/peek', (route) => { peeks.push(route.request().postDataJSON()); return json(route, PEEK); });
      await s.page.reload();
      await s.page.waitForSelector('#inv-login', { timeout: 15000 });
      // the button shows before the invite is read (peek): wait for the invite text and a laid-out button, then measure
      await s.page.waitForFunction(() => document.querySelector('main')?.textContent.includes('Chú Ba được mời') && !!document.querySelector('#inv-login')?.getBoundingClientRect().height, null, { timeout: 15000 });
      const text = await s.page.textContent('main');
      assert.match(text, /Chú Ba được mời vào Họ Dương với vai trò Thành viên\./);
      assert.match(await s.page.textContent('.inv-head'), /Họ Dương/, 'the family name above the text');
      assert.equal(await s.page.textContent('#inv-login'), 'Đăng nhập để nhận lời mời');
      assert.match(await s.page.getAttribute('#inv-login', 'href'), /\/api\/auth\/google\?next=moi$/);
      const box = await s.page.locator('#inv-login').boundingBox();
      assert.ok(Math.abs(box.height - 48) < 1, `48 px tall (${box.height})`);
      if (w === 390) assert.ok(box.width >= w - 40, `full width on phone (${box.width})`);
      else assert.ok(box.width <= 320.5 && box.width > 200, `capped at 320 on desktop (${box.width})`);
      assert.deepEqual(peeks[0], { token: TOKEN }, 'the token goes in a POST body, not in a URL');
      assert.ok(!(await s.page.evaluate(() => sessionStorage.getItem('gp-invite-token'))), 'nothing kept before the click');
      if (tag === '390') assert.equal(await noOverflow(s.page), true, 'no horizontal scroll at 390');
      await shot(s.page, `invite-guest-${tag}.png`);
      await s.page.route('**/api/auth/google**', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'sign-in (mocked)' })); // the redirect is stopped here
      await s.page.click('#inv-login');
      assert.equal(await s.page.evaluate(() => sessionStorage.getItem('gp-invite-token')), TOKEN, 'kept across the Google redirect');
      await s.ctx.close();
    }
  } finally { await browser.close(); }
});

test('after the Google sign-in the kept link is redeemed: the person is a member with the link role', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: '#moi', viewport: { width: 390, height: 844 }, init: `try { sessionStorage.setItem('gp-invite-token', '${TOKEN}'); } catch (e) {}` });
    const redeemed = [];
    await s.page.route('**/api/invites/peek', (route) => json(route, PEEK));
    await s.page.route('**/api/invites/redeem', (route) => { redeemed.push(route.request().postDataJSON()); return json(route, { ok: true, already: false, fam: FAM.id, family: FAM.name, slug: FAM.id, role: 'member', label: 'Chú Ba' }); });
    await s.page.reload();
    await s.page.waitForSelector('text=Chào mừng bạn', { timeout: 15000 });
    assert.deepEqual(redeemed[0], { token: TOKEN });
    assert.match(await s.page.textContent('main'), /Bạn đã vào Họ Dương với vai trò Thành viên\./);
    assert.equal(await s.page.evaluate(() => sessionStorage.getItem('gp-invite-token')), null, 'the kept link is used once');
    assert.equal(await noOverflow(s.page), true);
    await shot(s.page, 'invite-redeemed-390.png');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('expired: the message and Xin tham gia, linked through the family link helper (duong and another family)', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'guest', path: `#/moi/${TOKEN}`, viewport: { width: 390, height: 844 } });
    await s.page.route('**/api/invites/peek', (route) => json(route, { ...PEEK, status: 'expired' }));
    await s.page.reload();
    await s.page.waitForSelector('text=Liên kết mời không dùng được', { timeout: 15000 });
    assert.match(await s.page.textContent('main'), /Liên kết mời đã hết hạn hoặc bị thu hồi — xin ban quản trị gửi liên kết mới\./);
    assert.match(await s.page.getAttribute('a:has-text("Xin tham gia")', 'href'), /^#\/t\/[0-9a-f]{12}\/join$/, 'the family on screen: permanent address');
    assert.equal(await noOverflow(s.page), true);
    await shot(s.page, 'invite-expired-390.png');
    await s.page.setViewportSize({ width: 1600, height: 900 });
    await shot(s.page, 'invite-expired-1600.png');
    await s.ctx.close();
  } finally { await browser.close(); }
});

test('signed in, a direct visit: "Nhận lời mời"; an existing member sees "Bạn đã là thành viên" with no change', { skip }, async () => {
  const browser = await launch();
  try {
    const s = await open(browser, { role: 'member', path: `#/moi/${TOKEN}`, viewport: { width: 390, height: 844 } });
    await s.page.route('**/api/invites/peek', (route) => json(route, PEEK));
    await s.page.route('**/api/invites/redeem', (route) => json(route, { ok: true, already: true, fam: FAM.id, family: FAM.name, slug: FAM.id, role: 'member', label: 'Chú Ba' }));
    await s.page.reload();
    await s.page.waitForSelector('#inv-take', { timeout: 15000 });
    await s.page.click('#inv-take');
    await s.page.waitForSelector('text=Bạn đã là thành viên', { timeout: 8000 });
    assert.match(await s.page.textContent('main'), /Không có gì thay đổi\./);
    await s.ctx.close();
  } finally { await browser.close(); }
});
