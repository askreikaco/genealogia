#!/usr/bin/env node
// Initial-JS budget (principle §5): for each entry route, the gzip size of the static import closure of its entry
// module must stay <= 300 KB. Static = `import ... from` / `export ... from` / bare `import '...'`; dynamic
// `import()` is a lazy chunk and is not counted. Size = sum of each file's gzip (each module is its own request).
//   node scripts/js-budget.mjs          print the table; exit 1 if a route is over
// Exports: ROUTES, BUDGET, closure(entry), routeSizes(). No dependencies (Node 22).
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
export const BUDGET = 300 * 1024;
// route -> entry module (web/-relative). The SPA serves home/tree, list and profile from one entry (app.js);
// profile is listed on its own so a later per-route entry keeps its budget. The book page boots book.js.
export const ROUTES = { home: 'js/app.js', profile: 'js/app.js', book: 'js/book.js' };

const STATIC = /(?:^|[;\n}])\s*(?:import|export)\s*(?:[\w*{}\s,$]+?\s*from\s*)?['"]([^'"]+)['"]/g;
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

export function staticDeps(file) {
  const src = stripComments(readFileSync(file, 'utf8'));
  const out = [];
  for (const m of src.matchAll(STATIC)) {
    if (!m[1].startsWith('.')) continue; // no bare/remote app imports exist; a URL import would be a CDN (not allowed)
    out.push(resolve(dirname(file), m[1]));
  }
  return out;
}

export function closure(entry) {
  const seen = new Set();
  const todo = [resolve(WEB, entry)];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    if (!existsSync(f)) throw new Error(`missing module: ${relative(ROOT, f)}`);
    seen.add(f);
    todo.push(...staticDeps(f));
  }
  return [...seen];
}

const gz = (f) => gzipSync(readFileSync(f), { level: 9 }).length;

export function routeSizes() {
  return Object.entries(ROUTES).map(([route, entry]) => {
    const files = closure(entry);
    const bytes = files.reduce((n, f) => n + gz(f), 0);
    return { route, entry, files: files.length, bytes, kb: Math.round(bytes / 102.4) / 10, ok: bytes <= BUDGET };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = routeSizes();
  for (const r of rows) console.log(`${r.ok ? 'ok  ' : 'OVER'} ${r.route.padEnd(8)} ${String(r.kb).padStart(6)} KB gz  ${r.files} files  (${r.entry})`);
  if (rows.some((r) => !r.ok)) { console.error(`initial JS over ${BUDGET / 1024} KB gz`); process.exit(1); }
}
