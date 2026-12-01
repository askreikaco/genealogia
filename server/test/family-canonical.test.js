// Every family address the app and the server build is the permanent form: #/t/<short uid>/<path>. A static scan of the
// sources (no browser, no database): no hand-built "#/<slug>/" or "#/${...}/" family link is left, and the only
// '#/' addresses are the All-families scope, the sign-in pages and the canonical builders themselves. The rendered nav and
// menus are checked in test/e2e/family-canonical.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const FILES = [
  ...fs.readdirSync(path.join(ROOT, 'web', 'js')).filter((f) => f.endsWith('.js')).map((f) => path.join(ROOT, 'web', 'js', f)),
  ...fs.readdirSync(path.join(ROOT, 'server')).filter((f) => f.endsWith('.js')).map((f) => path.join(ROOT, 'server', f)),
];
// A hand-built family address: "#/" followed by a family ref or an interpolation, other than the t/ form, tat-ca, login.
const BAD = /#\/(?!t\/|tat-ca|login|moi\/|\$\{S\.ALL_FAMS\}|\$\{ALL)(\$\{|[a-z0-9])/;
// The old hash-builder shapes: '#' + (fam === 'duong' ? ...), and `#${...}` used for a family address.
const BAD_BUILDER = /'#' \+ \((?!p\))|`#\$\{(?!S\.ALL_FAMS|anc\()/;
// The file that defines the canonical builders may mention the pattern.
const ALLOWED_FILES = new Set(['store.js', 'slug-core.js', 'slug-vi.js', 'fam-url.js', 'family-canonical.test.js']);

test('no family address is built by hand: every family link is #/t/<short uid>/…', () => {
  const offenders = [];
  for (const f of FILES) {
    if (ALLOWED_FILES.has(path.basename(f))) continue;
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/^\s*\/\//.test(line)) return; // a comment
      // the book's custom-URL copy is the one address that is meant to show the custom URL (the Share sheet)
      if (line.includes('`${location.origin}/#/${c}`')) return;
      if (BAD.test(line) || BAD_BUILDER.test(line)) offenders.push(`${path.relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test('the builders: store.js and fam-url.js emit the permanent form', () => {
  const store = fs.readFileSync(path.join(ROOT, 'web', 'js', 'store.js'), 'utf8');
  assert.match(store, /export const famHash = .*`#\/t\/\$\{famSeg\(ref\)\}\/\$\{path\}`/);
  const fu = require('../fam-url');
  assert.equal(fu.famPath('https://g.example', { uid: '0123abcd-1234-4321-8888-aabbccddeeff' }, 'tree'), 'https://g.example/#/t/0123abcd1234/tree');
  assert.equal(fu.famPath('', { uid: null }, 'tree'), '/#/');
});

test('the rules do not use the slug as an address: the server redirect and emails read the uid', () => {
  for (const f of ['claim-engine.js', 'decisions.js', 'news.js', 'trash.js', 'server.js']) {
    const src = fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
    assert.doesNotMatch(src, /publicUrl\(\)\}\/#\/\$\{[a-z.]*slug\}/, f);
  }
});
