'use strict';
// Sign-out wipe (principles §4), the calendar link out of storage and the sync backoff. Mocked API (no database).
// - sign-out deletes the account's IndexedDB, its localStorage keys and the non-app caches
// - unsent work holds the sign-out: the sheet (Gửi ngay · Tải về rồi đăng xuất · Huỷ); Huỷ keeps everything; Tải về asks
//   a passphrase (min 8), downloads an encrypted file (@reika-ds/data exportEncrypted) and then signs out and wipes;
//   screenshots 390 and 1280 with GP_SHOT_DIR (signout-pending-*.png)
// - unsent changes and drafts live in the encrypted store (giapha-sec*): the raw IndexedDB bytes hold no plaintext
// - changes and drafts written before the encrypted store move into it once (old IndexedDB records are removed)
// - a remote revoke (/api/me revoked) wipes at once on the next start
// - the calendar feed link is never stored (calurl:* gone at start, none after making a link)
// - background sync backs off 60 s -> 10 min while nothing changes; a change or a key press resets it (fake clock)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb, SHOTS } = require('./_e2e-harness');
const { PERSONS, FAM } = require('./_form-mock');

let srv, base;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; base = w.base; });
test.after(() => { srv?.close(); });

// a page is drawn: main holds more than the loading skeleton
const ready = (page) => page.waitForFunction(() => { const m = document.querySelector('main'); return m && m.children.length && !m.querySelector('.skel'); }, null, { timeout: 10000 });
const ACCT = 'g-test';
const DBN = 'giapha-' + ACCT;
// the encrypted store's database: reika-data:giapha-sec:<sha256(account key)>
const SECDBN = 'reika-data:giapha-sec:' + require('crypto').createHash('sha256').update(ACCT).digest('hex');
// the local cache (people, cursors, device data): reika-data:giapha-cache:<sha256(account key)>
const CACHEDBN = 'reika-data:giapha-cache:' + require('crypto').createHash('sha256').update(ACCT).digest('hex');
// the account's databases (the encrypted stores; the old plain one is only read by the one-time move)
const acctDbs = async (page) => (await dbs(page)).filter((n) => n === SECDBN || n === CACHEDBN);
// state: { signedIn, revoked, offline, persons, log }
function mock(page, st) {
  st.log = { signout: 0, ops: [], persons: 0, calPost: 0 };
  return page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const inn = st.signedIn;
    if (p === '/api/me') return json({ editor: null, role: inn ? 'editor' : 'guest', status: inn ? 'active' : null, person_id: null, email: inn ? 'tester@test.local' : null, name: 'Tester', google: false, roles: inn ? { duong: 'editor' } : {}, acct: inn ? ACCT : null, accounts: inn ? 1 : 0, revoked: st.revoked ? [ACCT] : [] });
    if (p === '/api/accounts') return json({ max: 5, active: inn ? ACCT : null, items: inn ? [{ key: ACCT, kind: 'google', email: 'tester@test.local', name: 'Tester', initial: 'T', active: true, memberships: [{ role: 'editor', family: { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊' } }] }] : [] });
    if (p === '/api/accounts/signout') { st.log.signout++; st.signedIn = false; return json({ ok: true, active: null, accounts: 0 }); }
    if (p.startsWith('/api/families/')) return json(FAM);
    if (p === '/api/persons') {
      st.log.persons++;
      const rows = st.persons || PERSONS; const since = Number(u.searchParams.get('since')) || 0; const items = rows.filter((x) => (x.v || 1) > since);
      return json({ items, next_since: items.length ? Math.max(...items.map((x) => x.v || 1)) : since });
    }
    if (p === '/api/ops') { if (st.offline) return route.abort('internetdisconnected'); const b = req.postDataJSON(); st.log.ops.push(...b.ops); return json({ applied: b.ops.map((o) => o.op_id), rejected: [] }); }
    if (p === '/api/cal-token') { if (req.method() === 'POST') { st.log.calPost++; return json({ url: 'https://giapha.test/cal/secret-token.ics' }); } return json({ exists: st.log.calPost > 0, subscribed: false }); }
    if (p === '/api/me/prefs') return json({ prefs: {} });
    if (p === '/api/me/claim') return json({ ok: true, matched: 0 });
    if (p.startsWith('/api/posts')) return json({ posts: [] });
    return json({});
  });
}
async function openApp(browser, st, { hash = '#more', viewport = { width: 390, height: 844 }, init, clock = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport, deviceScaleFactor: 1, acceptDownloads: true });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await mock(page, st);
  if (clock) await page.clock.install();
  await page.goto(base + '/' + hash);
  await ready(page);
  return { ctx, page, errors };
}
const dbs = (page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
const keys = (page) => page.evaluate(() => Object.keys(localStorage));
const store = (page, fn, ...args) => page.evaluate(async ([src, a]) => { const S = await import('/js/store.js'); return new Function('S', 'a', `return (${src})(S, ...a)`)(S, a); }, [fn.toString(), args]);
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await new Promise((r) => setTimeout(r, 100)); } };
const PASS = 'pass-phrase-1';
// Decrypts an export file with the package's own decryptExport (web/vendor/reika-ds-data/crypto.js has no imports).
async function decryptFile(raw, pass) {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'vendor', 'reika-ds-data', 'crypto.js'));
  const { decryptExport } = await import('data:text/javascript;base64,' + src.toString('base64'));
  const file = JSON.parse(raw);
  return decryptExport(new Uint8Array(Buffer.from(file.accounts[0].data, 'base64')), pass);
}
// Bytes of the encrypted store's IndexedDB records (values and keys, not the store's own key): how many hold `needle`.
const rawHits = (page, needle) => page.evaluate(async (needle) => {
  const enc = new TextEncoder().encode(needle);
  const has = (buf) => { const b = new Uint8Array(buf); outer: for (let i = 0; i + enc.length <= b.length; i++) { for (let j = 0; j < enc.length; j++) if (b[i + j] !== enc[j]) continue outer; return true; } return false; };
  const walk = (v) => {
    if (v instanceof ArrayBuffer) return has(v) ? 1 : 0;
    if (ArrayBuffer.isView(v)) return has(v.buffer) ? 1 : 0;
    if (typeof v === 'string') return v.includes(needle) ? 1 : 0;
    if (v && typeof v === 'object') return Object.values(v).reduce((t, x) => t + walk(x), 0);
    return 0;
  };
  let found = 0, rows = 0;
  for (const n of (await indexedDB.databases()).map((d) => d.name).filter((x) => x.startsWith('reika-data:giapha-'))) {
    const db = await new Promise((ok, bad) => { const r = indexedDB.open(n); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
    for (const s of [...db.objectStoreNames].filter((x) => x !== 'meta')) {
      const list = await new Promise((ok, bad) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); });
      rows += list.length; found += walk(list);
    }
    db.close();
  }
  return { found, rows };
}, needle);
const oldOutboxCount = (page) => page.evaluate((name) => new Promise((ok, bad) => {
  const r = indexedDB.open(name, 2); r.onerror = () => bad(r.error);
  r.onsuccess = () => { const d = r.result; const q = d.transaction('outbox').objectStore('outbox').count(); q.onsuccess = () => { d.close(); ok(q.result); }; };
}), DBN);
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name) }); };

test('sign-out wipes the account: its IndexedDB, its localStorage keys and the non-app caches', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true };
    const { ctx, page, errors } = await openApp(browser, st);
    assert.ok(await waitFor(async () => (await acctDbs(page)).length === 2), 'the account databases are open');
    await page.waitForSelector('main #logout');
    await page.evaluate(async (acct) => {
      localStorage.setItem('gp_dev_' + acct + '_prefs', '{}'); localStorage.setItem('calurl:duong', 'https://x/cal/t.ics');
      const c = await caches.open('photos'); await c.put('/photos/p1.jpg', new Response('img'));
    }, ACCT);
    assert.ok((await keys(page)).includes('gp_acct'), 'gp_acct is set while signed in');
    await page.click('main #logout');
    await page.waitForSelector('dialog#cfm');
    await Promise.all([page.waitForEvent('load'), page.click('[data-rds-confirm]')]);
    assert.equal(st.log.signout, 1);
    await ready(page);
    assert.deepEqual(await acctDbs(page), [], 'the encrypted stores are deleted');
    const left = await keys(page);
    for (const k of ['gp_acct', 'calurl:duong', `gp_dev_${ACCT}_prefs`]) assert.ok(!left.includes(k), `${k} is removed`);
    const meNow = await page.evaluate(() => JSON.parse(localStorage.getItem('gp_me') || '{}'));
    assert.ok(!meNow.acct && !meNow.email, 'the cached /api/me is the guest one now');
    assert.deepEqual(await page.evaluate(() => caches.keys()), [], 'the non-app cache is deleted');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('unsent work holds the sign-out: the sheet; Huỷ keeps it, Tải về downloads it then signs out and wipes', { skip }, async () => {
  const browser = await launch();
  try {
    for (const [w, h] of [[390, 844], [1280, 900]]) {
      const st = { signedIn: true, offline: true };
      const { ctx, page } = await openApp(browser, st, { viewport: { width: w, height: h } });
      await page.waitForSelector('main #logout');
      await store(page, (S) => S.edit('K1', { note: 'chưa gửi' }, 'duong'));
      assert.ok(await waitFor(() => store(page, (S) => S.pendingFor('g-test').then((p) => p.outbox === 1))), 'one change waits in the outbox');
      await page.click('main #logout');
      await page.waitForSelector('dialog#pendsh[open]');
      assert.equal(await page.textContent('#pendsh h2'), 'Còn dữ liệu chưa gửi');
      assert.match(await page.textContent('#pendsh'), /1 thay đổi chưa gửi/);
      assert.deepEqual(await page.$$eval('#pendsh footer button', (bs) => bs.map((b) => b.textContent.trim())), ['Gửi ngay', 'Tải về rồi đăng xuất', 'Huỷ']);
      assert.equal(await page.locator('dialog#cfm').count(), 0, 'no plain sign-out confirm');
      assert.equal(st.log.signout, 0, 'not signed out');
      await shot(page, `signout-pending-${w}.png`);
      // the store itself refuses too
      assert.equal(await store(page, (S) => S.signOutAccounts({ email: 'tester@test.local' }).then(() => 'out', (e) => e.constructor.name)), 'SignOutPending');
      await page.click('#pendsh footer button:has-text("Huỷ")');
      await page.waitForSelector('dialog#pendsh', { state: 'detached' });
      assert.equal(st.log.signout, 0, 'Huỷ keeps the session');
      assert.ok((await acctDbs(page)).length === 2, 'Huỷ keeps the data');
      if (w === 1280) {
        await page.click('main #logout');
        await page.waitForSelector('dialog#pendsh[open]');
        await page.click('#pendsh [data-pw="export"]'); // the first press asks for the passphrase
        await page.fill('#pw-exp-in', 'abc');
        await page.click('#pendsh [data-pw="export"]');
        assert.match(await page.textContent('#pendsh .err'), /8 ký tự/, 'a short passphrase is refused');
        assert.equal(st.log.signout, 0, 'still not signed out');
        await page.fill('#pw-exp-in', PASS);
        const [dl] = await Promise.all([page.waitForEvent('download'), page.waitForEvent('load'), page.click('#pendsh [data-pw="export"]')]);
        const raw = fs.readFileSync(await dl.path(), 'utf8');
        assert.equal(JSON.parse(raw).kind, 'giapha-unsynced');
        assert.ok(!raw.includes('chưa gửi'), 'the file holds no plaintext');
        const payload = await decryptFile(raw, PASS);
        assert.match(JSON.stringify(payload), /chưa gửi/, 'the encrypted export holds the unsent change');
        await assert.rejects(decryptFile(raw, 'wrong-pass-1'), 'a wrong passphrase does not open the file');
        assert.equal(st.log.signout, 1, 'signed out after the download');
        await ready(page);
        assert.deepEqual(await acctDbs(page), [], 'and wiped');
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
});

test('Gửi ngay sends the outbox, then signs out and wipes', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true };
    const { ctx, page } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    await store(page, (S) => S.edit('K2', { note: 'gửi ngay' }, 'duong'));
    assert.ok(await waitFor(() => store(page, (S) => S.pendingFor('g-test').then((p) => p.outbox === 1))));
    await page.click('main #logout');
    await page.waitForSelector('dialog#pendsh[open]');
    st.offline = false;
    await Promise.all([page.waitForEvent('load'), page.click('#pendsh [data-pw="sync"]')]);
    assert.equal(st.log.ops.length, 1, 'the change was sent'); assert.equal(st.log.signout, 1);
    await ready(page);
    assert.deepEqual(await acctDbs(page), []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('a remote revoke wipes the account on the next start, with no question', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true };
    const { ctx, page } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    await store(page, (S) => S.edit('K3', { note: 'mất' }, 'duong'));
    assert.ok(await waitFor(async () => (await acctDbs(page)).length > 0));
    st.signedIn = false; st.revoked = true;
    await page.reload();
    await ready(page);
    assert.ok(await waitFor(async () => (await acctDbs(page)).length === 0), 'revoked: wiped although a change was unsent');
    assert.equal(await page.locator('dialog#pendsh').count(), 0, 'no sheet');
    assert.ok(!(await keys(page)).includes('gp_acct'));
    await ctx.close();
  } finally { await browser.close(); }
});

test('an expired session with unsent work asks first (Để sau keeps it)', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true };
    const { ctx, page } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    await store(page, (S) => S.edit('K3', { note: 'hết phiên' }, 'duong'));
    assert.ok(await waitFor(async () => (await acctDbs(page)).length > 0));
    st.signedIn = false;
    await page.reload();
    await page.waitForSelector('dialog#pendsh[open]', { timeout: 10000 });
    assert.equal(await page.textContent('#pendsh h2'), 'Phiên đăng nhập đã hết');
    await page.click('#pendsh footer button:has-text("Để sau")');
    assert.ok((await acctDbs(page)).length > 0, 'kept');
    assert.equal(await page.evaluate(() => localStorage.getItem('gp_gone')), ACCT, 'asked again on the next start');
    await ctx.close();
  } finally { await browser.close(); }
});

test('calendar link: never in localStorage (old calurl:* removed at start)', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true };
    const { ctx, page } = await openApp(browser, st, { hash: '#lich', init: "try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('calurl:duong', 'https://old/cal/t.ics'); sessionStorage.setItem('seeded', '1'); } } catch (e) {}" });
    await page.waitForSelector('#calcard [data-cal-new]', { timeout: 10000 });
    assert.ok(!(await keys(page)).some((k) => k.startsWith('calurl:')), 'the old link is removed at start');
    await page.click('#calcard [data-cal-new]');
    await page.waitForSelector('#calcard a:has-text("Google Calendar")');
    assert.match(await page.getAttribute('#calcard a:has-text("Google Calendar")', 'href'), /secret-token/, 'the link shows in this page');
    assert.ok(!(await keys(page)).some((k) => k.startsWith('calurl:')), 'and is not stored');
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('secret-token'), 'nowhere in localStorage');
    await ctx.close();
  } finally { await browser.close(); }
});

test('background sync backs off 60 s -> 10 min while nothing changes; a change or a key press resets it', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: false, persons: PERSONS.slice() };
    const { ctx, page } = await openApp(browser, st, { hash: '#list', clock: true });
    // the first pull (a full one: since=0) and the start-up syncs settle before the timer is measured
    for (let i = 0; i < 20; i++) { await page.clock.runFor(1000); await page.waitForTimeout(50); }
    const delay = () => store(page, (S) => S.pollDelay());
    assert.equal(await delay(), 60_000);
    const pulls = async (ms) => { const n = st.log.persons; await page.clock.runFor(ms); await page.waitForTimeout(150); await page.clock.runFor(10); return st.log.persons - n; };
    const seen = [];
    for (let i = 0; i < 6; i++) { const d = await delay(); assert.equal(await pulls(d + 100), 1, `one pull after ${d} ms`); seen.push(d); }
    assert.deepEqual(seen, [60_000, 120_000, 240_000, 480_000, 600_000, 600_000], 'doubles up to 10 min');
    assert.equal(await pulls(300_000), 0, 'no pull before the 10 min are up');
    // a change on the server resets the wait to 60 s
    st.persons.push({ id: 'K9', deleted: false, v: 2, data: { name: 'Mới', gen: 7 } });
    await pulls(300_100);
    assert.equal(await delay(), 60_000, 'a pull with changes resets to 60 s');
    await pulls(60_100); await pulls(120_100);
    assert.equal(await delay(), 240_000);
    await page.keyboard.press('Shift');
    assert.equal(await delay(), 60_000, 'a user action resets to 60 s');
    await ctx.close();
  } finally { await browser.close(); }
});

test('an unsent change is stored encrypted: the raw IndexedDB bytes hold no name and no note', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true };
    const { ctx, page } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    await store(page, (S) => S.edit('K5', { name: 'Trần Thị Bảo Ngọc', note: 'chưa gửi' }, 'duong'));
    assert.ok(await waitFor(() => store(page, (S) => S.pendingFor('g-test').then((p) => p.outbox === 1))), 'the change waits in the outbox');
    const name = await rawHits(page, 'Bảo Ngọc'), note = await rawHits(page, 'chưa gửi');
    assert.ok(name.rows >= 2, `the encrypted store holds the op (${name.rows} rows)`);
    assert.equal(name.found, 0, 'the name is not in the raw bytes');
    assert.equal(note.found, 0, 'the note is not in the raw bytes');
    await ctx.close();
  } finally { await browser.close(); }
});

test('changes and drafts from before the encrypted store move into it, once', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true };
    const { ctx, page } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    // the old layout: an outbox op in the account's IndexedDB, and a draft in its device store
    await page.evaluate((name) => new Promise((ok, bad) => {
      const r = indexedDB.open(name, 2); r.onerror = () => bad(r.error);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('persons', { keyPath: 'id' }); d.createObjectStore('outbox', { keyPath: 'op_id' }); d.createObjectStore('meta'); d.createObjectStore('device'); };
      r.onsuccess = () => {
        const d = r.result; const t = d.transaction(['outbox', 'device'], 'readwrite');
        t.objectStore('outbox').put({ op_id: 'mig-1', id: 'K7', fields: { note: 'cũ' }, ts: Date.now(), family: 'duong' });
        t.objectStore('device').put({ mode: 'edit', personId: 'K7', saved: Date.now() }, 'draft:duong|edit|K7');
        t.oncomplete = () => { d.close(); ok(); }; t.onerror = () => bad(t.error);
      };
    }), DBN);
    await page.reload(); await ready(page);
    assert.ok(await waitFor(() => store(page, (S) => S.pendingFor('g-test').then((p) => p.outbox === 1 && p.drafts === 1))), 'one op and one draft in the encrypted store');
    assert.equal(await oldOutboxCount(page), 0, 'the old outbox record is removed');
    assert.equal(await store(page, (S) => S.draftGet('duong|edit|K7').then((v) => v && v.mode)), 'edit', 'the draft reads back from the store');
    await page.reload(); await ready(page);
    assert.ok(await waitFor(() => store(page, (S) => S.pendingFor('g-test').then((p) => p.outbox === 1 && p.drafts === 1))), 'the second start moves nothing again');
    await ctx.close();
  } finally { await browser.close(); }
});
