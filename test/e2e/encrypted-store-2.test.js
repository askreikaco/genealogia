'use strict';
// Encrypted store, part 2 (stacked on #262). Mocked API (no database).
// - the people cache, sync cursors, device data and queued suggestions live in the encrypted stores: the raw IndexedDB
//   bytes of those databases hold no person name and no unsent note
// - the old plain IndexedDB records move into the encrypted stores once (a second start moves nothing)
// - importEncrypted (window.giaphaImport): a wrong passphrase fails and changes nothing; the right one restores the
//   unsent change and the draft; a file of another account is refused
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { PERSONS, FAM } = require('./_form-mock');

let srv, base;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; base = w.base; });
test.after(() => { srv?.close(); });

const ready = (page) => page.waitForFunction(() => { const m = document.querySelector('main'); return m && m.children.length && !m.querySelector('.skel'); }, null, { timeout: 10000 });
const ACCT = 'g-test';
const DBN = 'giapha-' + ACCT; // the old plain database (read by the one-time move only)
const hash = (x) => require('crypto').createHash('sha256').update(x).digest('hex');
const SECDBN = 'reika-data:giapha-sec:' + hash(ACCT);
const CACHEDBN = 'reika-data:giapha-cache:' + hash(ACCT);
const PASS = 'pass-phrase-1';
const NAME = 'Tên Duy Nhất Kiểm Thử';   // a person's name: must not appear in any raw bytes
const NOTE = 'ghi chú chưa gửi duy nhất'; // an unsent note: must not appear in any raw bytes

function mock(page, st) {
  st.log = { ops: [] };
  return page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const inn = st.signedIn;
    if (p === '/api/me') return json({ editor: null, role: inn ? 'editor' : 'guest', status: inn ? 'active' : null, person_id: null, email: inn ? 'tester@test.local' : null, name: 'Tester', google: false, roles: inn ? { duong: st.role || 'editor' } : {}, acct: inn ? ACCT : null, accounts: inn ? 1 : 0, revoked: [] });
    if (p === '/api/accounts') return json({ max: 5, active: inn ? ACCT : null, items: inn ? [{ key: ACCT, kind: 'google', email: 'tester@test.local', name: 'Tester', initial: 'T', active: true, memberships: [{ role: 'editor', family: { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊' } }] }] : [] });
    if (p.startsWith('/api/families/')) return json(FAM);
    if (p === '/api/persons') {
      const rows = st.persons || PERSONS; const since = Number(u.searchParams.get('since')) || 0; const items = rows.filter((x) => (x.v || 1) > since);
      return json({ items, next_since: items.length ? Math.max(...items.map((x) => x.v || 1)) : since });
    }
    if (p === '/api/ops') { if (st.offline) return route.abort('internetdisconnected'); const b = req.postDataJSON(); st.log.ops.push(...b.ops); return json({ applied: b.ops.map((o) => o.op_id), rejected: [] }); }
    if (p === '/api/posts') return json({ posts: [], can_post: true, is_admin: true, posters: 'admin' });
    if (p === '/api/me/prefs') return json({ prefs: {} });
    if (p === '/api/me/claim') return json({ ok: true, matched: 0 });
    return json({});
  });
}
async function openApp(browser, st, { hashPath = '#more' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await mock(page, st);
  await page.goto(base + '/' + hashPath);
  await ready(page);
  return { ctx, page, errors };
}
const dbs = (page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
const store = (page, fn, ...args) => page.evaluate(async ([src, a]) => { const S = await import('/js/store.js'); return new Function('S', 'a', `return (${src})(S, ...a)`)(S, a); }, [fn.toString(), args]);
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await new Promise((r) => setTimeout(r, 100)); } };
const pending = (page) => store(page, (S) => S.pendingFor('g-test'));

// Every value in the account's encrypted databases, as bytes: how many hold `needle`, and how many rows there are.
const rawHits = (page, needle) => page.evaluate(async ([needle, names]) => {
  const enc = new TextEncoder().encode(needle);
  const has = (buf) => { const b = new Uint8Array(buf); outer: for (let i = 0; i + enc.length <= b.length; i++) { for (let j = 0; j < enc.length; j++) if (b[i + j] !== enc[j]) continue outer; return true; } return false; };
  const walk = (v) => {
    if (v instanceof ArrayBuffer) return has(v) ? 1 : 0;
    if (ArrayBuffer.isView(v)) return has(v.buffer) ? 1 : 0;
    if (typeof v === 'string') return v.includes(needle) ? 1 : 0;
    if (v && typeof v === 'object') return Object.values(v).reduce((t, x) => t + walk(x), 0);
    return 0;
  };
  let found = 0, rows = 0, dbsSeen = 0;
  for (const n of (await indexedDB.databases()).map((d) => d.name).filter((x) => names.includes(x))) {
    dbsSeen++;
    const db = await new Promise((ok, bad) => { const r = indexedDB.open(n); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
    for (const s of [...db.objectStoreNames]) {
      const list = await new Promise((ok, bad) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); });
      rows += list.length; found += walk(list);
    }
    db.close();
  }
  return { found, rows, dbsSeen };
}, [needle, [SECDBN, CACHEDBN]]);
// Rows still in the old plain database (0 once moved).
const oldRows = (page) => page.evaluate((name) => new Promise((ok, bad) => {
  const r = indexedDB.open(name, 2); r.onerror = () => bad(r.error);
  r.onsuccess = () => {
    const d = r.result; const names = ['persons', 'outbox', 'meta', 'device'].filter((n) => d.objectStoreNames.contains(n));
    if (!names.length) { d.close(); return ok(0); }
    const t = d.transaction(names); let n = 0;
    for (const s of names) t.objectStore(s).count().onsuccess = (e) => { n += e.target.result; };
    t.oncomplete = () => { d.close(); ok(n); }; t.onerror = () => bad(t.error);
  };
}), DBN);

test('the raw bytes of the encrypted stores hold no person name and no unsent note', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true, persons: PERSONS.concat([{ id: 'K-SEC', deleted: false, v: 90, data: { name: NAME, gen: 3 } }]) };
    const { ctx, page, errors } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    assert.ok(await waitFor(() => store(page, (S) => !!S.get('K-SEC'))), 'the person is pulled into the cache');
    await store(page, (S) => S.edit('K-SEC', { note: 'ghi chú chưa gửi duy nhất' }, 'duong'));
    assert.ok(await waitFor(async () => (await pending(page)).outbox === 1), 'the note waits in the outbox');
    const name = await rawHits(page, NAME), note = await rawHits(page, NOTE);
    assert.equal(name.dbsSeen, 2, 'both encrypted stores are open');
    assert.ok(name.rows >= 2, `the stores hold the rows (${name.rows})`);
    assert.equal(name.found, 0, 'no person name in the raw bytes');
    assert.equal(note.found, 0, 'no unsent note in the raw bytes');
    assert.equal(await page.evaluate((n) => indexedDB.databases().then((ds) => ds.some((d) => d.name === n))), false, 'no plain database for the account');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});

test('the old plain records move into the encrypted stores once; a second start moves nothing', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true };
    const { ctx, page } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    // the old layout: a person, an outbox op, the sync cursors, the preferences and a draft in the account's plain database
    await page.evaluate((name) => new Promise((ok, bad) => {
      const r = indexedDB.open(name, 2); r.onerror = () => bad(r.error);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('persons', { keyPath: 'id' }); d.createObjectStore('outbox', { keyPath: 'op_id' }); d.createObjectStore('meta'); d.createObjectStore('device'); };
      r.onsuccess = () => {
        const d = r.result; const t = d.transaction(['persons', 'outbox', 'meta', 'device'], 'readwrite');
        t.objectStore('persons').put({ id: 'K-OLD', v: 4, deleted: false, fam: 'duong', data: { name: 'Người Cũ Chuyển Kho' } });
        t.objectStore('outbox').put({ op_id: 'mig-2', id: 'K7', fields: { note: 'cũ' }, ts: Date.now(), family: 'duong' });
        t.objectStore('meta').put({ duong: 4 }, 'cursors');
        t.objectStore('device').put({ theme: 'dark', follows: [], follows_families: ['duong'], default_family: '', filters: {} }, 'prefs');
        t.objectStore('device').put({ mode: 'edit', personId: 'K7', saved: Date.now() }, 'draft:duong|edit|K7');
        t.oncomplete = () => { d.close(); ok(); }; t.onerror = () => bad(t.error);
      };
    }), DBN);
    await page.reload(); await ready(page);
    assert.ok(await waitFor(async () => { const p = await pending(page); return p.outbox === 1 && p.drafts === 1; }), 'one op and one draft moved');
    assert.equal(await store(page, (S) => S.get('K-OLD')?.data?.name), 'Người Cũ Chuyển Kho', 'the person moved');
    assert.equal(await store(page, (S) => S.getPrefs().theme), 'dark', 'the preferences moved');
    assert.equal(await oldRows(page), 0, 'the old plain records are removed');
    assert.equal(await store(page, (S) => S.draftGet('duong|edit|K7').then((v) => v && v.mode)), 'edit');
    // the old copy is gone: a deleted draft does not come back on the next start
    await store(page, (S) => S.draftDelete('duong|edit|K7'));
    await page.reload(); await ready(page);
    assert.ok(await waitFor(async () => (await pending(page)).outbox === 1), 'the op is still there');
    assert.equal((await pending(page)).drafts, 0, 'the second start moves nothing again');
    await ctx.close();
  } finally { await browser.close(); }
});

test('importEncrypted: a wrong passphrase fails; the right one restores 1 op and 1 draft; another account is refused', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true };
    const { ctx, page } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    await store(page, (S) => S.edit('K8', { note: 'nhập lại' }, 'duong'));
    await store(page, (S) => S.draftSave('duong|edit|K8', { mode: 'edit', personId: 'K8', changed: { note: 'nháp' } }));
    assert.ok(await waitFor(async () => { const p = await pending(page); return p.outbox === 1 && p.drafts === 1; }));
    // the export of the unsent work, as the sign-out "Tải về" makes it
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(async (pass) => { const S = await import('/js/store.js'); return S.exportPending(['g-test'], pass); }, PASS),
    ]);
    const raw = fs.readFileSync(await dl.path(), 'utf8');
    assert.ok(!raw.includes('nhập lại'), 'the file holds no plaintext');
    // the account's data goes (a wipe), then the file comes back in
    await store(page, (S) => S.wipeAccount('g-test'));
    assert.deepEqual(await pending(page), { outbox: 0, queued: 0, drafts: 0, receipts: 0 }, 'nothing left on the device');
    const imp = (txt, pass) => page.evaluate(async ([t, p]) => {
      const S = await import('/js/store.js');
      try { return { ok: await S.importEncrypted(new File([t], 'giapha.json'), p) }; } catch (e) { return { err: e.message }; }
    }, [txt, pass]);
    const bad = await imp(raw, 'wrong-pass-1');
    assert.match(bad.err || '', /wrong passphrase/, 'a wrong passphrase fails');
    assert.deepEqual(await pending(page), { outbox: 0, queued: 0, drafts: 0, receipts: 0 }, 'and restores nothing');
    const good = await imp(raw, PASS);
    assert.equal(good.err, undefined, `the right passphrase restores (${good.err})`);
    assert.equal(good.ok.queued, 1); assert.equal(good.ok.drafts, 1);
    const after = await pending(page);
    assert.equal(after.outbox, 1, 'one unsent op');
    assert.equal(after.drafts, 1, 'one draft');
    assert.equal(await store(page, (S) => S.draftGet('duong|edit|K8').then((v) => v && v.mode)), 'edit', 'the draft reads back');
    // a file of another account is refused and changes nothing
    const j = JSON.parse(raw); j.accounts[0].account = 'g-other';
    const other = await imp(JSON.stringify(j), PASS);
    assert.match(other.err || '', /tài khoản khác/, 'another account is refused');
    assert.deepEqual(await pending(page), after, 'nothing changed by the refused file');
    await ctx.close();
  } finally { await browser.close(); }
});

test('a news draft is restored after a reload; its text is not in the raw bytes; no tin-draft key in localStorage', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true, role: 'owner' };
    const { ctx, page } = await openApp(browser, st, { hashPath: '#/t/0123abcd1234/tin-sua?kind=notice' });
    await page.waitForSelector('#tinf [name=title]');
    await page.fill('#tinf [name=title]', 'Tin nháp thử');
    await page.fill('#tinf [name=body]', 'Nội dung nháp duy nhất ZZQ');
    assert.ok(await waitFor(async () => (await pending(page)).drafts >= 1), 'the draft is in the store');
    const txt = await rawHits(page, 'Nội dung nháp duy nhất ZZQ');
    assert.equal(txt.found, 0, 'the draft text is not in the raw bytes');
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('tin-draft:'))), false, 'no tin-draft key in localStorage');
    await page.reload();
    await page.waitForSelector('#tinf [name=title]');
    assert.ok(await waitFor(async () => (await page.inputValue('#tinf [name=title]')) === 'Tin nháp thử'), 'the title is restored after the reload');
    assert.equal(await page.inputValue('#tinf [name=body]'), 'Nội dung nháp duy nhất ZZQ', 'the body is restored');
    await ctx.close();
  } finally { await browser.close(); }
});

test('old localStorage data moves once: news drafts and federation receipts into the stores; calendar links are removed', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true, offline: true };
    const { ctx, page } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    await page.evaluate(() => {
      localStorage.setItem('tin-draft:duong:new', JSON.stringify({ title: 'Nháp cũ', body: 'x' }));
      localStorage.setItem('gp.fedsent', JSON.stringify([{ origin_id: 'o-old', receipt: 'r'.repeat(32) }]));
      localStorage.setItem('calurl:duong', 'https://old/cal/t.ics');
    });
    await page.reload(); await ready(page);
    assert.ok(await waitFor(async () => (await store(page, (S) => S.newsDraftGet('tin-draft:duong:new')))?.title === 'Nháp cũ'), 'the news draft moved');
    assert.ok(await waitFor(async () => (await store(page, (S) => S.fedReceipts())).some((r) => r.origin_id === 'o-old')), 'the receipt moved');
    const left = await page.evaluate(() => Object.keys(localStorage));
    assert.ok(!left.some((k) => k.startsWith('tin-draft:')), 'no tin-draft key left');
    assert.ok(!left.includes('gp.fedsent'), 'no federation key left');
    assert.ok(!left.some((k) => k.startsWith('calurl:')), 'no calurl key after boot');
    await page.reload(); await ready(page);
    assert.equal((await store(page, (S) => S.fedReceipts())).filter((r) => r.origin_id === 'o-old').length, 1, 'the second start moves nothing again');
    await ctx.close();
  } finally { await browser.close(); }
});

test('gp_me holds no name or email; the name survives a reload, offline too; an old gp_me is rewritten', { skip }, async () => {
  const browser = await launch();
  try {
    const st = { signedIn: true };
    const { ctx, page, errors } = await openApp(browser, st);
    await page.waitForSelector('main #logout');
    const named = () => store(page, (S) => S.myAccount().name === 'Tester');
    assert.ok(await waitFor(named), 'the name is loaded');
    const leaks = () => page.evaluate(() => Object.entries(localStorage).filter(([, v]) => /tester@test\.local|Tester/.test(v)).map(([k]) => k));
    assert.deepEqual(await leaks(), [], 'no name or email in any localStorage value');
    await page.reload(); await ready(page);
    assert.deepEqual(await leaks(), [], 'no name or email after a reload');
    assert.ok(await waitFor(named), 'the name is still shown after a reload');
    // offline boot: the account's cache gives the name
    await page.route('**/api/me', (r) => r.abort());
    await page.route('**/api/accounts', (r) => r.abort());
    await page.reload(); await ready(page);
    assert.ok(await waitFor(named), 'the name is shown after an offline boot');
    assert.deepEqual(await leaks(), [], 'still no name or email offline');
    // an old gp_me that holds the name and email: rewritten at start, and its name kept in the cache
    await page.unroute('**/api/me'); await page.unroute('**/api/accounts');
    await page.evaluate(() => localStorage.setItem('gp_me', JSON.stringify({ acct: 'g-test', name: 'Tester', email: 'tester@test.local', role: 'editor', status: 'active', roles: { duong: 'editor' } })));
    await page.reload(); await ready(page);
    assert.deepEqual(await leaks(), [], 'the old copy is rewritten without name and email');
    assert.ok(await waitFor(named));
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); }
});
