'use strict';
// Book extras (server side, pure): the book's config validation (zod), the reference list (sources, deduplicated and
// numbered), the editor list (Ban biên soạn) with the contact opt-in, the external contributors (name only) and the
// tree QR (SVG). Used by server.js (outline, book-config PATCH, QR route) and by test/book-extras.test.js.
const { z } = require('zod');
const QR = require('qrcode');

// The book config (families.book_config, presets and export files share this shape):
//   { schema: 'giapha.book-config', version: 1, sections: { <id>: { on?, order?, opts? } }, title?, subtitle?, qr?, ...unknown }
// Compatibility rules: a row without schema/version is v1. Migrations (MIGRATIONS[n] upgrades version n to n+1) run on read.
// Unknown top-level keys, unknown section ids and unknown option keys are KEPT on save and ignored at render. A version newer
// than this app is read best-effort (known fields only), never rejected, and flagged (newer_version). Missing fields take
// the registry defaults; ids renamed across versions are mapped by an alias map (the registry's aliases).
const BOOK_SCHEMA = 'giapha.book-config';
const BOOK_VERSION = 1;
const MAX_BYTES = 32 * 1024;
const MIGRATIONS = {}; // MIGRATIONS[n] = (cfg) => cfg at version n+1; none yet (v1 is the first)

const sectionSchema = z.object({ on: z.boolean().optional(), order: z.number().int().min(0).max(999).optional(), opts: z.record(z.string(), z.any()).optional() }).passthrough();
const envelopeSchema = z.object({
  schema: z.string().optional(),
  version: z.number().int().min(1).optional(),
  sections: z.record(z.string(), sectionSchema).optional(),
  title: z.string().max(200).nullable().optional(),
  subtitle: z.string().max(200).nullable().optional(),
  qr: z.boolean().optional(),
  // quick filters (Tùy chỉnh sách + the book's quick filter): Đời 1..N, and the people who have died only
  filters: z.object({ gen: z.number().int().min(0).max(8).optional(), status: z.enum(['all', 'living', 'dead']).optional() }).passthrough().optional(),
}).passthrough();
// Exported for tests: the strict-type schema of the known fields (unknown keys pass through).
function bookConfigSchema() { return envelopeSchema; }

// Upgrade a stored or uploaded config to BOOK_VERSION. Returns { value, from, newer }.
function migrateBookConfig(raw) {
  let v = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  const from = Number.isInteger(v.version) && v.version >= 1 ? v.version : 1;
  let ver = from;
  while (ver < BOOK_VERSION) { const f = MIGRATIONS[ver]; if (f) v = f(v); ver++; }
  return { value: v, from, newer: from > BOOK_VERSION };
}
// Renamed section ids: { oldId: newId } from the registry (the alias map). Applied before the section ids are checked.
function applyAliases(cfg, aliases = {}) {
  if (!cfg.sections || typeof cfg.sections !== 'object') return cfg;
  const out = { ...cfg.sections };
  for (const [oldId, newId] of Object.entries(aliases)) {
    if (oldId in out) { if (!(newId in out)) out[newId] = out[oldId]; delete out[oldId]; }
  }
  return { ...cfg, sections: out };
}
// Pure. parseBookConfig(body, ids, aliases) -> { value, warnings } or { error } (Vietnamese).
// ids: the registry section ids (known ids are the only ones rendered; the others are kept, not checked).
// A newer version is never an error: known fields are read best-effort, wrong types there are dropped.
function parseBookConfig(body, ids = [], aliases = {}) {
  if (body !== undefined && body !== null && (typeof body !== 'object' || Array.isArray(body))) return { error: 'Cấu hình sách không hợp lệ.' };
  const raw = body || {};
  if (raw.schema !== undefined && raw.schema !== BOOK_SCHEMA) return { error: 'Tệp này không phải cấu hình sách gia phả.' };
  if (JSON.stringify(raw).length > MAX_BYTES) return { error: 'Cấu hình sách quá lớn (tối đa 32 KB).' };
  const m = migrateBookConfig(raw);
  let cfg = applyAliases(m.value, aliases);
  let parsed;
  if (m.newer) {
    // best-effort: keep the known fields that have the right type, keep everything else as it is
    const known = {};
    if (typeof cfg.title === 'string' || cfg.title === null) known.title = cfg.title;
    if (typeof cfg.subtitle === 'string' || cfg.subtitle === null) known.subtitle = cfg.subtitle;
    if (typeof cfg.qr === 'boolean') known.qr = cfg.qr;
    const secs = {};
    for (const [id, s] of Object.entries(cfg.sections && typeof cfg.sections === 'object' ? cfg.sections : {})) {
      const r = sectionSchema.safeParse(s); if (r.success) secs[id] = r.data;
    }
    parsed = { ...cfg, ...known, sections: secs };
  } else {
    const r = envelopeSchema.safeParse(cfg);
    if (!r.success) return { error: 'Cấu hình sách không hợp lệ: ' + (r.error.issues[0]?.path.join('.') || 'dữ liệu') + ' sai kiểu.' };
    parsed = r.data;
  }
  const value = { ...parsed, schema: BOOK_SCHEMA, version: m.newer ? raw.version : BOOK_VERSION };
  for (const k of ['title', 'subtitle']) {
    if (value[k] === undefined) continue;
    if (typeof value[k] === 'string') value[k] = value[k].trim() || null;
    else if (value[k] !== null) delete value[k]; // newer version, wrong type: dropped, not rejected
  }
  const warnings = m.newer ? ['newer_version'] : [];
  const known = new Set(ids);
  const unknownIds = Object.keys(value.sections || {}).filter((id) => !known.has(id));
  if (unknownIds.length) warnings.push('unknown_sections:' + unknownIds.join(','));
  return { value, warnings, unknownIds };
}
// The config a page uses: the family default (families.book_config) with the viewer's own preset on top. Per key: the
// preset wins where it sets a key; section options merge per section. Registry defaults apply at render (planBook).
function effectiveConfig(fam, user) {
  const f = fam || {}; const u = user || {};
  const sections = {};
  for (const id of new Set([...Object.keys(f.sections || {}), ...Object.keys(u.sections || {})])) sections[id] = { ...(f.sections?.[id] || {}), ...(u.sections?.[id] || {}) };
  return { ...f, ...u, sections, filters: { ...(f.filters || {}), ...(u.filters || {}) } };
}
// A guest's preset rides on the URL (base64url JSON, ?pc=): decoded and validated like any config. Bad or too long -> none.
const PC_MAX = 8000;
function presetFromParam(pc, ids, aliases) {
  if (typeof pc !== 'string' || !pc || pc.length > PC_MAX) return null;
  try { const raw = JSON.parse(Buffer.from(pc, 'base64url').toString('utf8')); return parseBookConfig(raw, ids, aliases).value || null; } catch { return null; }
}
// Save a PATCH onto the stored config: stored unknown keys and section options survive unless the body sets them.
function mergeBookConfig(stored, incoming) {
  const s = stored || {}; const i = incoming || {};
  const sections = { ...(s.sections || {}) };
  for (const [id, v] of Object.entries(i.sections || {})) sections[id] = { ...(sections[id] || {}), ...v };
  return { ...s, ...i, sections };
}

// Sources cited in the tree: family sources (rows of the sources table) and the events' citations. A citation with a
// source_id is that source; one without is keyed by its title and url. Uses = distinct persons citing it (a private
// person counts, but no person id leaves this function). Returns numbered rows in title order.
function sourceRefs(srcRows, eventRows) {
  const byId = new Map((srcRows || []).map((s) => [s.id, s]));
  const map = new Map();
  for (const ev of eventRows || []) {
    for (const c of Array.isArray(ev.sources) ? ev.sources : []) {
      const lib = c && c.source_id ? byId.get(c.source_id) : null;
      const title = String((lib ? lib.title : c?.title) || '').trim();
      if (!title) continue;
      const url = String((lib ? lib.url : c?.url) || '').trim();
      const key = lib ? 'id:' + lib.id : 't:' + title.toLowerCase() + '|' + url.toLowerCase();
      if (!map.has(key)) map.set(key, { title, author: lib?.author ? String(lib.author) : '', year: lib?.year ?? null, url, persons: new Set() });
      map.get(key).persons.add(ev.person_id);
    }
  }
  const rows = [...map.values()].map((r) => ({ title: r.title, author: r.author, year: r.year == null ? null : Number(r.year), url: /^https?:\/\//i.test(r.url) ? r.url : '', uses: r.persons.size }));
  rows.sort((a, b) => a.title.localeCompare(b.title, 'vi') || (a.year ?? 0) - (b.year ?? 0));
  return rows.map((r, i) => ({ n: i + 1, ...r }));
}

// Editors (Ban biên soạn). members: active rows { email, name, first_name, last_name, role, show_contact, person_hidden,
// phone }. A person_hidden member (linked living/private profile) is counted only. Contact (email, phone) only when the
// member opted in. Names are not shown to a guest for members of a private tree (the caller passes full=false).
const ROLE_GROUP = { owner: 'lead', admin: 'lead', editor: 'editor', member: 'member' };
function editorGroups(members, { full = true } = {}) {
  const groups = { lead: [], editor: [], member: [] }; const hidden = { lead: 0, editor: 0, member: 0 };
  for (const m of members || []) {
    const g = ROLE_GROUP[m.role] || 'member';
    const name = String(m.name || [m.first_name, m.last_name].filter(Boolean).join(' ') || '').trim();
    if (m.person_hidden || !full) { hidden[g]++; continue; }
    const row = { name: name || 'Thành viên' };
    if (m.show_contact) {
      const c = {}; if (m.email) c.email = String(m.email); if (m.phone) c.phone = String(m.phone);
      if (Object.keys(c).length) row.contact = c;
    }
    groups[g].push(row);
  }
  for (const k of Object.keys(groups)) groups[k].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return { groups, hidden };
}
// Chủ họ / Quản trị who opted in to show contact: the "Liên hệ ban quản trị" list. Name, role and contact only.
function adminContacts(members) {
  return (members || []).filter((m) => ROLE_GROUP[m.role] === 'lead' && m.show_contact && !m.person_hidden)
    .map((m) => ({ name: String(m.name || [m.first_name, m.last_name].filter(Boolean).join(' ') || 'Quản trị').trim(), role: m.role === 'owner' ? 'Chủ họ' : 'Quản trị',
      contact: { ...(m.email ? { email: String(m.email) } : {}), ...(m.phone ? { phone: String(m.phone) } : {}) } }))
    .filter((x) => x.contact.email || x.contact.phone);
}

// External contributors: the names the senders of accepted góp ý gave (by_name). Never by_contact. Deduplicated.
function externalNames(rows) {
  const seen = new Set(); const out = [];
  for (const r of rows || []) {
    const n = String(r.by_name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase()); out.push(n);
  }
  return out.sort((a, b) => a.localeCompare(b, 'vi'));
}

// The permanent link of a tree: <site>/#/t/<first 12 hex of families.uid without dashes>. A printed QR
// encodes this link, so it never breaks when the slug changes. Needs the slug/uid PR (the /#/t/ route). One helper for all.
const PUBLIC_BASE = () => (process.env.PUBLIC_URL || '').replace(/\/+$/, ''); // the site is configuration, never a literal here
function permalinkOf(family, base = PUBLIC_BASE()) {
  const hex = String(family?.uid || '').replace(/-/g, '').slice(0, 12);
  return hex ? base + '/#/t/' + hex : '';
}
// The QR as an SVG string, built from the encoder's matrix: a white background (a rect), the dark modules as one path, a
// four-module quiet zone, and crispEdges so each module is drawn sharp at any print size. Pure and deterministic for a url.
const QUIET = 4;
function qrSvg(url) {
  const m = QR.create(String(url), { errorCorrectionLevel: 'M' }).modules;
  const n = m.size; const N = n + 2 * QUIET; let d = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!m.get(r, c)) { c++; continue; }
      const s0 = c; while (c < n && m.get(r, c)) c++;
      d += `M${s0 + QUIET} ${r + QUIET}h${c - s0}v1h-${c - s0}z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges" role="img" aria-label="Mã QR"><rect width="${N}" height="${N}" fill="#ffffff"/><path fill="#000000" d="${d}"/></svg>`;
}
async function qrSvgAsync(url) { return qrSvg(url); }

module.exports = { effectiveConfig, presetFromParam, PC_MAX, QUIET, permalinkOf, BOOK_SCHEMA, BOOK_VERSION, bookConfigSchema, migrateBookConfig, applyAliases, mergeBookConfig, parseBookConfig, sourceRefs, editorGroups, adminContacts, externalNames, qrSvg, qrSvgAsync, ROLE_GROUP };
