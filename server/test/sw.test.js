// Service worker: sw.js runs in a stub worker global. The install step must cache the shell without throwing: every
// listed path has to exist (the real cache.addAll rejects on a 404, which stops the worker from installing).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WEB = path.join(__dirname, '..', '..', 'web');
const SW = fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8');

// A Response whose body can be read once: clone() after the body is used throws, as the browser does.
function fakeResponse(body, { ok = true, type = 'basic' } = {}) {
  let used = false;
  const r = {
    ok, type,
    get bodyUsed() { return used; },
    text: async () => { if (used) throw new TypeError('body already used'); used = true; return body; },
    clone: () => { if (used) throw new TypeError("Failed to execute 'clone' on 'Response': Response body is already used"); return fakeResponse(body, { ok, type }); },
  };
  return r;
}

// Runs sw.js with stubs; returns the captured listeners, the cache calls and the shell.
// fetchImpl stands in for the network; puts records every cache.put(request-or-path, response).
function loadWorker(fetchImpl) {
  const listeners = {};
  const calls = { opened: [], added: null, skipWaiting: 0, puts: [] };
  const exists = (urlPath) => {
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
    return fs.existsSync(path.join(WEB, rel)) && fs.statSync(path.join(WEB, rel)).isFile();
  };
  const cache = {
    addAll: async (list) => {
      calls.added = list.slice();
      const missing = list.filter((p) => !exists(p));
      if (missing.length) throw new TypeError('Request failed: ' + missing.join(', ')); // as the real addAll
    },
    put: async (req, res) => { calls.puts.push({ req, res }); },
    match: async () => undefined,
  };
  const self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => { calls.skipWaiting++; return Promise.resolve(); },
    clients: { claim: () => Promise.resolve() },
  };
  // A real cache opens after I/O, i.e. after the page has already read the response: a macrotask later.
  const caches = {
    open: async (name) => { await new Promise((r) => setImmediate(r)); calls.opened.push(name); return cache; },
    keys: async () => [], delete: async () => true, match: async () => undefined,
  };
  const ctx = { self, caches, fetch: fetchImpl || (async () => { throw new TypeError('offline'); }), location: { origin: 'https://giapha.test' }, URL, Promise, console };
  vm.createContext(ctx);
  vm.runInContext(SW + '\n;globalThis.__SHELL = SHELL;', ctx);
  return { listeners, calls, shell: ctx.__SHELL, self, setCaches: (c) => { ctx.caches = c; } };
}

test('sw.js: the shell is a list of paths, and install caches it without throwing', async () => {
  const w = loadWorker();
  assert.ok(Array.isArray(w.shell) && w.shell.length > 10);
  assert.ok(w.shell.every((p) => typeof p === 'string' && p.startsWith('/')));
  let pending = null;
  w.listeners.install({ waitUntil: (p) => { pending = p; } });
  await pending; // rejects if any path is missing
  assert.deepStrictEqual(w.calls.opened, [/const V = '([^']+)'/.exec(SW)[1]], 'cache name is the version');
  assert.deepStrictEqual(w.calls.added, w.shell, 'addAll gets the whole shell');
  assert.strictEqual(w.calls.skipWaiting, 1, 'the new worker takes over');
});

test('sw.js: the shell lists every app module, stylesheet and page the app loads', () => {
  const { shell } = loadWorker();
  const jsFiles = fs.readdirSync(path.join(WEB, 'js')).filter((f) => f.endsWith('.js')).map((f) => '/js/' + f);
  for (const f of jsFiles) assert.ok(shell.includes(f), `missing from SHELL: ${f}`);
  const kinFiles = ['engine.js', 'index.js', ...fs.readdirSync(path.join(WEB, 'js', 'kin', 'packs')).map((f) => 'packs/' + f)].map((f) => '/js/kin/' + f);
  for (const f of kinFiles) assert.ok(shell.includes(f), `missing from SHELL: ${f}`);
  for (const f of ['/app.css', '/book.css', '/fields.css', '/index.html', '/book.html', '/manifest.webmanifest', '/icon.svg']) {
    assert.ok(shell.includes(f), `missing from SHELL: ${f}`);
  }
});

test('sw.js: every shell path exists on disk (a missing file would fail install)', () => {
  const { shell } = loadWorker();
  for (const p of shell) {
    const rel = p === '/' ? 'index.html' : p.replace(/^\//, '');
    assert.ok(fs.existsSync(path.join(WEB, rel)), `no such file: web/${rel}`);
  }
});

test('sw.js: skip-waiting message activates a waiting worker; a first install does not wait', async () => {
  const w = loadWorker();
  w.listeners.message({ data: { type: 'skip-waiting' } });
  assert.strictEqual(w.calls.skipWaiting, 1, 'the message calls skipWaiting');
  w.listeners.message({ data: 'other' });
  assert.strictEqual(w.calls.skipWaiting, 1, 'other messages are ignored');
});

test('sw.js: wipe-data (sign-out) drops every non-shell entry and every other cache, then answers on the port', async () => {
  const w = loadWorker();
  const V = /const V = '([^']+)'/.exec(SW)[1];
  const store = { [V]: ['/js/app.js', '/index.html', '/book', '/photos/p1.jpg', '/js/app.js?x=1', 'https://cdn.test/f.css'], 'other-cache': ['/a'] };
  const deleted = []; const dropped = [];
  const cache = (name) => ({ keys: async () => store[name].map((u) => ({ url: new URL(u, 'https://giapha.test').href })), delete: async (r) => { deleted.push(new URL(r.url).pathname + new URL(r.url).search + (new URL(r.url).origin !== 'https://giapha.test' ? '@x' : '')); return true; } });
  w.setCaches({ keys: async () => Object.keys(store), delete: async (k) => { dropped.push(k); return true; }, open: async (k) => cache(k) });
  let waited = null; let answered = null;
  w.listeners.message({ data: { type: 'wipe-data' }, ports: [{ postMessage: (m) => { answered = m; } }], waitUntil: (p) => { waited = p; } });
  await waited;
  assert.deepStrictEqual(dropped, ['other-cache'], 'other caches go');
  assert.deepStrictEqual(deleted.sort(), ['/f.css@x', '/js/app.js?x=1', '/photos/p1.jpg'], 'non-shell entries go; shell files stay');
  assert.strictEqual(answered, 'wiped', 'the page is told');
});

// The page reads the response as soon as the worker hands it over; the worker's cache copy must be cloned before that.
async function serve(url, mode, response) {
  const w = loadWorker(async () => response);
  let answer = null;
  w.listeners.fetch({ request: { url, method: 'GET', mode }, respondWith: (p) => { answer = p; } });
  const got = await answer; // rejects if the worker threw
  assert.strictEqual(got, response, 'the page gets the network response');
  assert.strictEqual(await got.text(), 'body', 'the page reads the body once');
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); // let the cache write finish
  return w;
}

test('sw.js: same-origin app file: the cache gets a copy made before the page reads the body', async () => {
  const resp = fakeResponse('body');
  const w = await serve('https://giapha.test/js/app.js', 'no-cors', resp);
  assert.strictEqual(w.calls.puts.length, 1, 'one cache.put');
  assert.strictEqual(w.calls.puts[0].res === resp, false, 'the cache holds a clone, not the page response');
  assert.strictEqual(await w.calls.puts[0].res.text(), 'body', 'the cached copy has the body');
});

test('sw.js: navigation: the cached page is cloned before the page reads the body', async () => {
  const resp = fakeResponse('body');
  const w = await serve('https://giapha.test/book.html', 'navigate', resp);
  assert.strictEqual(w.calls.puts.length, 1, 'one cache.put');
  assert.strictEqual(w.calls.puts[0].req, '/book', 'stored under the page key');
  assert.strictEqual(await w.calls.puts[0].res.text(), 'body', 'the cached copy has the body');
});
