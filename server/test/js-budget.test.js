// Initial JS budget (principle §5): every entry route's static import closure stays <= 300 KB gzip
// (scripts/js-budget.mjs). Route code is loaded with import() on first use (CHUNKS in web/js/app.js), so it does not
// count. Also: no third-party CDN for app code, and the vendored MapLibre matches its pin.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const budget = () => import(path.join(ROOT, 'scripts', 'js-budget.mjs'));

test('js budget: each entry route loads <= 300 KB gzip of JS on first paint', async (t) => {
  const { routeSizes, BUDGET } = await budget();
  const rows = routeSizes();
  assert.deepStrictEqual(rows.map((r) => r.route), ['home', 'profile', 'book']);
  for (const r of rows) {
    t.diagnostic(`${r.route}: ${r.kb} KB gz, ${r.files} files`);
    assert.ok(r.bytes <= BUDGET, `${r.route} (${r.entry}) is ${r.kb} KB gz, over ${BUDGET / 1024} KB: load route code with import() (CHUNKS in app.js)`);
  }
});

test('js budget: static imports are followed, import() is not (a lazy chunk does not count)', async () => {
  const { staticDeps } = await budget();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jsb-'));
  const f = path.join(dir, 'entry.js');
  fs.writeFileSync(f, [
    "import * as A from './a.js';",
    "import { b } from './b.js'; // trailing note",
    "import './c.js';",
    "export { d } from './d.js';",
    "// import { x } from './commented.js';",
    "const lazy = () => import('./lazy.js');",
    "const s = \"import { q } from './in-string.js'\";",
  ].join('\n'));
  const deps = staticDeps(f).map((p) => path.basename(p)).sort();
  assert.deepStrictEqual(deps, ['a.js', 'b.js', 'c.js', 'd.js']);
});

test('js budget: the home entry does not statically import route chunks', async () => {
  const { closure } = await budget();
  const files = closure('js/app.js').map((p) => path.relative(path.join(ROOT, 'web'), p));
  for (const f of ['js/book.js', 'js/app-form.js', 'js/app-map.js', 'js/app-settings.js', 'js/app-members.js', 'js/fan.js', 'js/news.js', 'js/yearmap.js']) {
    assert.ok(!files.includes(f), `${f} is in the first-paint closure of app.js`);
  }
});

test('no third-party CDN for app code: pages load scripts and MapLibre from this origin', () => {
  for (const page of ['index.html', 'book.html']) {
    const html = fs.readFileSync(path.join(ROOT, 'web', page), 'utf8');
    for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) assert.ok(m[1].startsWith('/'), `${page}: script from ${m[1]}`);
    assert.ok(!/unpkg\.com|jsdelivr|cdnjs/.test(html), `${page}: a CDN reference`);
  }
  const js = fs.readdirSync(path.join(ROOT, 'web', 'js')).filter((f) => f.endsWith('.js'));
  for (const f of js) assert.ok(!/unpkg\.com|cdn\.jsdelivr|cdnjs/.test(fs.readFileSync(path.join(ROOT, 'web', 'js', f), 'utf8')), `web/js/${f}: a CDN reference`);
});

test('vendored MapLibre matches scripts/maplibre.pin.json (version and sha256)', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'maplibre.pin.json'), 'utf8'));
  assert.strictEqual(pin.package, 'maplibre-gl');
  assert.match(pin.version, /^\d+\.\d+\.\d+$/);
  for (const [rel, sha] of Object.entries(pin.files)) {
    const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
    assert.strictEqual(got, sha, `${rel}: sha256 differs from the pin`);
  }
  const loader = fs.readFileSync(path.join(ROOT, 'web', 'js', 'maplibre-load.js'), 'utf8');
  assert.match(loader, /\/vendor\/maplibre\//, 'the loader reads the vendored copy');
});
