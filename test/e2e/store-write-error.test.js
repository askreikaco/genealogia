'use strict';
// A failed encrypted write still surfaces its error (store.js). Mocked API (no database).
// The person rows' IndexedDB put is made to throw. The names still draw from memory, and the failure is reported:
// - a full pull (pullFamily -> run): status.state 'error' and status.error, shown as the sync indicator's title
// - a cold person page (fetchFocus): console.warn 'person not loaded yet' with the error
const test = require('node:test');
const assert = require('node:assert');
const { skip, launch, startWeb } = require('./_e2e-harness');
const { PERSONS } = require('./_form-mock');

let srv, base;
test.before(async () => { if (skip) return; const w = await startWeb(); srv = w.srv; base = w.base; });
test.after(() => { srv?.close(); });

const ACCT = 'g-test';
const FAIL = 'injected put failure';
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await new Promise((r) => setTimeout(r, 100)); } };
const store = (page, fn) => page.evaluate(async (src) => { const S = await import('/js/store.js'); return new Function('S', `return (${src})(S)`)(S); }, fn.toString());

function mock(page) {
  return page.route('**/api/**', (route, req) => {
    const u = new URL(req.url()); const p = u.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/me') return json({ editor: null, role: 'editor', status: 'active', person_id: null, email: 'tester@test.local', name: 'Tester', google: false, roles: { duong: 'editor' }, acct: ACCT, accounts: 1, revoked: [] });
    if (p === '/api/accounts') return json({ max: 5, active: ACCT, items: [{ key: ACCT, kind: 'google', email: 'tester@test.local', name: 'Tester', initial: 'T', active: true, memberships: [{ role: 'editor', family: { id: 'duong', slug: 'duong', name: 'Họ Dương', han: '楊' } }] }] });
    if (p.startsWith('/api/families/')) return json({ id: 'duong', slug: 'duong', short_uid: '0123abcd1234', name: 'Họ Dương', visibility: 'public' });
    if (p === '/api/persons') {
      const since = Number(u.searchParams.get('since')) || 0; const items = PERSONS.filter((x) => (x.v || 1) > since);
      return json({ items, next_since: items.length ? Math.max(...items.map((x) => x.v || 1)) : since });
    }
    if (p === '/api/posts') return json({ posts: [], can_post: true, is_admin: true, posters: 'admin' });
    if (p === '/api/me/prefs') return json({ prefs: {} });
    if (p === '/api/me/claim') return json({ ok: true, matched: 0 });
    return json({});
  });
}

// Every put into a persons store throws (the encrypted write of person rows fails).
const FAIL_PERSON_PUTS = `(() => {
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...a) {
    if (/persons/.test(this.name)) throw new DOMException('${FAIL}', 'UnknownError');
    return put.apply(this, a);
  };
})();`;

async function open(browser, hashPath, warnings) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(FAIL_PERSON_PUTS);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') warnings.push(m.text()); });
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com)\//, (r) => r.abort());
  await mock(page);
  await page.goto(base + '/' + hashPath);
  await page.waitForFunction(() => { const m = document.querySelector('main'); return m && m.children.length && !m.querySelector('.skel'); }, null, { timeout: 10000 });
  return { ctx, page };
}

test('a failed encrypted person write: the full pull reports the error and the names still draw', { skip }, async () => {
  const browser = await launch();
  try {
    const warnings = [];
    const { ctx, page } = await open(browser, '#more', warnings);
    assert.ok(await waitFor(() => store(page, (S) => S.status.state === 'error')), 'the sync reports an error state');
    const err = await store(page, (S) => S.status.error);
    assert.match(String(err), /injected put failure/, 'the write error is kept in status.error');
    assert.match(await page.locator('#sync').getAttribute('title'), /injected put failure/, 'the sync indicator shows it');
    assert.ok(await store(page, (S) => !!S.get('PA')), 'the in-memory person is still there');
    await ctx.close();
  } finally { await browser.close(); }
});

test('a failed encrypted person write: a cold person page logs the error and the names still draw', { skip }, async () => {
  const browser = await launch();
  try {
    const warnings = [];
    const { ctx, page } = await open(browser, '#/t/0123abcd1234/person/PA', warnings);
    assert.ok(await waitFor(() => warnings.some((w) => w.includes('person not loaded yet'))), 'fetchFocus logs its write error');
    assert.ok(warnings.some((w) => w.includes('person not loaded yet') && w.includes(FAIL)), 'the logged error is the write error');
    assert.ok(await store(page, (S) => !!S.get('PA')), 'the in-memory person is drawn');
    await ctx.close();
  } finally { await browser.close(); }
});
