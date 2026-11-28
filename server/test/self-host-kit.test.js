// Self-host kit (docker/Dockerfile, docker/compose.yml, docker/env.example, docker/*.sh, docker/README.md): static checks, no Docker needed.
// Compose is read with a small subset reader (no YAML dependency). Every process.env name read by the server must be
// listed in docker/env.example; the secret check looks for values that look like a real random key.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const lines = (rel) => read(rel).split('\n');

// Names read by server code that are not app configuration: test-only ones and the shell's USER (one backfill script).
const NOT_CONFIG = new Set(['GP_TEST_DATABASE_URL', 'USER']);

// Top-level compose sections: { name, body } where body is the text under "name:" up to the next top-level key.
function composeSections(text) {
  const out = []; let cur = null;
  for (const line of text.split('\n')) {
    if (/^#/.test(line) || line.trim() === '') { if (cur) cur.body.push(line); continue; }
    const top = /^([a-z_]+):\s*(#.*)?$/.exec(line);
    if (top) { cur = { name: top[1], body: [] }; out.push(cur); continue; }
    if (/^\S/.test(line)) { cur = null; continue; } // e.g. "name: giapha" (inline value)
    if (cur) cur.body.push(line);
  }
  return out;
}
// Services: the two-space keys under services:, each with its own lines.
function services(text) {
  const sec = composeSections(text).find((s) => s.name === 'services');
  assert.ok(sec, 'compose has a services: section');
  const map = {}; let cur = null;
  for (const line of sec.body) {
    const svc = /^ {2}([a-z][a-z0-9_-]*):\s*$/.exec(line);
    if (svc) { cur = map[svc[1]] = []; continue; }
    if (cur) cur.push(line);
  }
  return map;
}

// Every env name the server reads (non-test code under server/).
function serverEnvNames() {
  const names = new Set();
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === 'node_modules' || ent.name === 'test') continue;
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.(c|m)?js$/.test(ent.name)) {
        const src = fs.readFileSync(p, 'utf8');
        for (const m of src.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) names.add(m[1]);
        for (const m of src.matchAll(/\benv\.([A-Z][A-Z0-9_]{2,})\b/g)) names.add(m[1]);
      }
    }
  };
  walk(path.join(ROOT, 'server'));
  return [...names].filter((n) => !NOT_CONFIG.has(n)).sort();
}

test('compose defines app, db and backup services', () => {
  const svcs = services(read('docker/compose.yml'));
  for (const name of ['app', 'db', 'backup']) assert.ok(svcs[name], `service ${name} exists`);
});

test('compose: db has a healthcheck, app waits for it, every service restarts', () => {
  const svcs = services(read('docker/compose.yml'));
  assert.match(svcs.db.join('\n'), /^ {4}healthcheck:/m, 'db healthcheck');
  assert.match(svcs.db.join('\n'), /pg_isready/, 'db healthcheck uses pg_isready');
  assert.match(svcs.app.join('\n'), /condition: service_healthy/, 'app waits for db healthy');
  assert.match(svcs.backup.join('\n'), /condition: service_healthy/, 'backup waits for db healthy');
  for (const name of ['app', 'db', 'backup']) assert.match(svcs[name].join('\n'), /restart: unless-stopped/, `${name} restarts`);
});

test('compose: no host bind mounts, every named volume is declared', () => {
  const text = read('docker/compose.yml');
  const hostPaths = lines('docker/compose.yml').filter((l) => /^\s*-\s*["']?(\.{1,2}\/|\/|~)/.test(l) && !/ports|"\$\{PORT/.test(l));
  assert.deepStrictEqual(hostPaths, [], 'no host paths in volumes');
  const declared = composeSections(text).find((s) => s.name === 'volumes').body
    .map((l) => /^ {2}([a-z][a-z0-9_-]*):\s*$/.exec(l)).filter(Boolean).map((m) => m[1]);
  const used = [];
  for (const body of Object.values(services(text))) {
    for (const l of body) { const m = /^\s{6}-\s*([a-z][a-z0-9_-]*):\//.exec(l); if (m) used.push(m[1]); }
  }
  assert.ok(used.length >= 2, 'services use named volumes');
  for (const v of used) assert.ok(declared.includes(v), `volume ${v} is declared`);
});

test('Dockerfile: non-root USER, HEALTHCHECK, production-only npm ci', () => {
  const df = read('docker/Dockerfile');
  const users = [...df.matchAll(/^USER\s+(\S+)/gm)].map((m) => m[1]);
  assert.ok(users.length > 0 && users[users.length - 1] !== 'root' && users[users.length - 1] !== '0', 'last USER is non-root');
  assert.match(df, /^HEALTHCHECK\s/m, 'HEALTHCHECK present');
  assert.match(df, /\/healthz/, 'HEALTHCHECK probes /healthz');
  assert.doesNotMatch(df, /^\s*RUN\s+.*npm install\b/m, 'no npm install');
  const ci = [...df.matchAll(/npm ci[^\n]*/g)].map((m) => m[0]);
  assert.ok(ci.length >= 1, 'npm ci present');
  for (const c of ci) assert.match(c, /--omit=dev/, `npm ci omits dev dependencies: ${c}`);
  assert.match(df, /^FROM node:22-alpine/m, 'node 22 alpine base');
  assert.match(df, /org\.opencontainers\.image\.licenses="AGPL-3\.0/, 'AGPL license label');
});

test('entrypoint runs migrations before the server, and stops on error', () => {
  const sh = read('docker/entrypoint.sh');
  assert.match(sh, /^set -e$/m, 'set -e');
  const mig = sh.indexOf('node scripts/migrate.js');
  const srv = sh.indexOf('node server.js');
  assert.ok(mig >= 0 && srv > mig, 'migrate runs before server start');
});

test('backup script: custom-format dump, keeps the newest dumps and prunes the rest', () => {
  const sh = read('docker/backup.sh');
  assert.match(sh, /pg_dump -Fc/, 'custom-format dump');
  assert.match(sh, /BACKUP_KEEP:-14/, 'keeps 14 by default');
  assert.match(sh, /tail -n \+/, 'prunes older dumps');
  assert.match(read('docker/compose.yml'), /docker\/backup\.sh|backup\.sh/, 'compose runs backup.sh');
});

test('docker/env.example lists every env name the server reads', () => {
  const example = read('docker/env.example');
  const missing = serverEnvNames().filter((n) => !new RegExp(`^#?\\s*${n}=`, 'm').test(example));
  assert.deepStrictEqual(missing, [], 'names missing from docker/env.example');
});

test('docker/env.example has placeholders only (no random-looking secret values)', () => {
  for (const raw of lines('docker/env.example')) {
    const m = /^#?\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(raw);
    if (!m) continue;
    const v = m[2].trim();
    const looksRandom = v.length > 20 && /^[A-Za-z0-9+/=_-]+$/.test(v) && /\d/.test(v) && /[A-Za-z]/.test(v);
    assert.ok(!looksRandom, `${m[1]} looks like a real secret`);
  }
});

test('compose and docs use only the shipped files (no private paths)', () => {
  for (const rel of ['docker/Dockerfile', 'docker/Dockerfile.dockerignore', 'docker/compose.yml', 'docker/env.example', 'docker/entrypoint.sh', 'docker/backup.sh', 'docker/README.md']) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} exists`);
  }
  assert.match(read('docker/Dockerfile.dockerignore'), /^\.env$/m, '.env stays out of the image');
  assert.match(read('docker/Dockerfile.dockerignore'), /^custom$/m, 'custom/ (private site config) stays out of the image');
});

test('self-host guide covers setup, backup/restore, update and move', () => {
  const doc = read('docker/README.md');
  for (const s of ['openssl rand -hex 32', 'docker compose up -d', 'pg_restore', 'docker compose up -d --build', '.zip', 'Caddy']) {
    assert.ok(doc.includes(s), `guide mentions ${s}`);
  }
});

test('self-host test is registered in the test map and the README links the guide', () => {
  const map = read('scripts/test-map.json');
  assert.ok(map.includes('server/test/self-host-kit.test.js'), 'test-map registers this test');
  assert.ok(read('README.md').includes('docker/README.md'), 'README links the guide');
  // the public mirror places public-files/* at the root, so the public README is README.md there
  const publicReadme = fs.existsSync(path.join(ROOT, 'public-files', 'README.md')) ? 'public-files/README.md' : 'README.md';
  assert.ok(read(publicReadme).includes('docker/README.md'), `${publicReadme} links the guide`);
});
