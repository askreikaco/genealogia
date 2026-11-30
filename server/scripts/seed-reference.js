// Seed PUBLIC REFERENCE TREES (tham khảo) from a spec JSON: families, persons and relations, all owned by one
// reference account. A re-run matches persons by their ref: a Wikidata QID (persons.data.ext.wikidata) or a book
// source key (persons.data.ext.src_ref, 'src:<a-z0-9->'), so nothing is duplicated. Links may mix both kinds.
// Usage (from server/): node scripts/seed-reference.js <spec.json> [--apply]
// Dry run (default) prints the plan and writes nothing. --apply writes in ONE transaction; a tree with a conflict is
// skipped as a whole. Never modifies a person that lacks the matching QID, never touches a non-reference family.
// A field written in the spec overwrites the person's value; a field left out of the spec is never cleared.
// Spec: { "trees": [ { slug, name, surname, han, country, visibility, tags, source, persons: [...], links: [...] } ] }
//   person: { ref (QID or src:<key>), name, alt_names: [], sex ('m'|'f'|''), gen (integer 1-60, the generation), born, died, note, source_url,
//             living ('dead' only, optional), tags: [string] (merged with the tree tags),
//             ext: { branch, as_written, book_gen } (optional; no other keys) }
//             QID -> ext.wikidata; src key -> ext.src_ref. Book people carry no dates.
//   link:   { parent, child } (parent-child, by ref) | { a, b, kind: 'couple' } (spouses, by ref)
//   emblem (optional): a PNG file next to the spec (family_emblems, the app's emblem image; PNG only, 256 KB at most)
//   event (optional, person.events): { key, type, date_text, date_cal?, place?, description, source_url }
//             key: unique per person, a-z0-9- (2-60). Stored as events.legacy_key 'seed:<key>'. The date is read
//             from date_text by the app's own rules (web/js/events.js parseEventDate). Born/died are NOT events here:
//             the app derives them from the person's born and died.
//   story (optional, person.stories): { key, title, body, source_url, kind? ('tom_tat' | 'chuyen', default 'chuyen') }
//             key as for events (stories.legacy_key 'seed:<key>'). body is plain text (no HTML tags).
//   A re-run matches a seeded row by (person, key): a changed spec field updates it, otherwise it is skipped. Rows
//   without a seed key, or written by hand, are never touched or deleted. Both carry history (by 'seed-reference').
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { Pool } = require('pg');

const REF_EMAIL = 'reference@giapha.invalid'; // reserved .invalid domain: no person can sign in as it
const REF_NAME = 'Tài khoản tham khảo (Wikidata)';
const WHO = 'seed-reference';
const QID = /^Q\d+$/;
const SRC = /^src:[a-z0-9-]{3,80}$/;
const EXT_KEYS = ['branch', 'as_written', 'book_gen']; // the only ext keys a book person may carry
const refKey = (ref) => (QID.test(ref) ? 'wikidata' : 'src_ref'); // ext field that holds a person's ref
const SLUG = /^ref-[a-z0-9-]{3,60}$/;
const EMBLEM_MAX = 256 * 1024;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

if (!process.env.DATABASE_URL) { // read only DATABASE_URL from the repo-root .env (never printed)
  const envFile = path.resolve(__dirname, '..', '..', '.env');
  const line = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL=')) : null;
  if (line) process.env.DATABASE_URL = line.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
}

// ---- spec ----------------------------------------------------------------------------------------------------------
function loadSpec(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(raw.trees) || !raw.trees.length) throw new Error('spec needs "trees": [ ... ]');
  const allRefs = new Set();
  for (const t of raw.trees) {
    if (!SLUG.test(t.slug || '')) throw new Error(`bad slug "${t.slug}": use ref-<a-z0-9->`);
    if (!t.name) throw new Error(`${t.slug}: name missing`);
    if (t.visibility !== 'public') throw new Error(`${t.slug}: visibility must be 'public'`);
    if (t.emblem) { // read here, once: a PNG (magic checked, as the server does), 256 KB at most
      const buf = fs.readFileSync(path.resolve(path.dirname(file), t.emblem));
      if (buf.length > EMBLEM_MAX || !buf.subarray(0, 8).equals(PNG_SIG)) throw new Error(`${t.slug}: emblem must be a PNG of at most 256 KB`);
      t.emblemData = buf;
    }
    if (!Array.isArray(t.persons) || !t.persons.length) throw new Error(`${t.slug}: no persons`);
    const refs = new Set();
    for (const p of t.persons) {
      const ref = p.ref || '';
      if (!QID.test(ref) && !SRC.test(ref)) throw new Error(`${t.slug}: bad ref "${p.ref}" (a QID, or src:<a-z0-9->)`);
      if (refs.has(ref) || allRefs.has(ref)) throw new Error(`${t.slug}: duplicate ref ${ref} (one person, one tree)`);
      if (!p.name) throw new Error(`${t.slug}: ${ref} has no name`);
      if (p.order !== undefined && !Number.isInteger(p.order)) throw new Error(`${t.slug}: ${ref} order must be an integer`);
      if (p.living !== undefined && p.living !== 'dead') throw new Error(`${t.slug}: ${ref} living must be 'dead'`);
      if (p.note !== undefined && typeof p.note !== 'string') throw new Error(`${t.slug}: ${ref} note must be a string`);
      if (p.gen !== undefined && (!Number.isInteger(p.gen) || p.gen < 1 || p.gen > 60)) throw new Error(`${t.slug}: ${ref} gen must be an integer from 1 to 60`);
      if (p.tags !== undefined && (!Array.isArray(p.tags) || p.tags.some((x) => typeof x !== 'string' || !x))) throw new Error(`${t.slug}: ${ref} tags must be a string array`);
      if (p.ext !== undefined) {
        if (!p.ext || typeof p.ext !== 'object' || Array.isArray(p.ext)) throw new Error(`${t.slug}: ${ref} ext must be an object`);
        const bad = Object.keys(p.ext).filter((k) => !EXT_KEYS.includes(k));
        if (bad.length) throw new Error(`${t.slug}: ${ref} ext key not allowed: ${bad.join(', ')}`);
        if (p.ext.branch !== undefined && typeof p.ext.branch !== 'string') throw new Error(`${t.slug}: ${ref} ext.branch must be a string`);
        if (p.ext.as_written !== undefined && typeof p.ext.as_written !== 'string') throw new Error(`${t.slug}: ${ref} ext.as_written must be a string`);
        if (p.ext.book_gen !== undefined && !Number.isInteger(p.ext.book_gen)) throw new Error(`${t.slug}: ${ref} ext.book_gen must be an integer`);
      }
      checkSeedItems(`${t.slug}: ${ref}`, p.events, 'event');
      checkSeedItems(`${t.slug}: ${ref}`, p.stories, 'story');
      refs.add(ref); allRefs.add(ref);
    }
    for (const l of t.links || []) {
      const ends = l.kind === 'couple' ? [l.a, l.b] : [l.parent, l.child];
      if (!ends.every((q) => refs.has(q))) throw new Error(`${t.slug}: link ${JSON.stringify(l)} names a person outside the tree`);
      if (ends[0] === ends[1]) throw new Error(`${t.slug}: link to self ${JSON.stringify(l)}`);
    }
  }
  return raw.trees;
}

// ---- events and stories (sourced, per person) ----------------------------------------------------------------------
// The app's own rules (web/js/events.js) check each event and story: loaded once, as ESM, from the repo.
let RULES = null;
const rules = async () => RULES || (RULES = await import(pathToFileURL(path.resolve(__dirname, '..', '..', 'web', 'js', 'events.js')).href));
const DATE_CALS = ['vn-lunar', 'cn-lunar', 'japanese', 'hebrew', 'islamic-umalqura', 'text']; // as server/events.js DATE_CALS
const SEED_KEY = /^[a-z0-9][a-z0-9-]{1,59}$/;
const HTTPS_URL = /^https:\/\/\S{3,2000}$/;
const TAG_LIKE = /<\/?[a-zA-Z!][^>]*>/; // a story body is plain text
const SITE_NAME = { 'www.wikidata.org': 'Wikidata', 'vi.wikipedia.org': 'Wikipedia tiếng Việt' };
const legacyKey = (key) => `seed:${key}`; // events.legacy_key / stories.legacy_key of a row the seed wrote
const itemId = (letter, slug, personId, key) => letter + crypto.createHash('sha1').update(`${slug}|${personId}|${key}`).digest('hex').slice(0, 12);

function checkSeedItems(where, list, kind) {
  if (list === undefined) return;
  if (!Array.isArray(list) || list.length > 50) throw new Error(`${where}: ${kind}s must be an array of at most 50`);
  const seen = new Set();
  for (const it of list) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) throw new Error(`${where}: each ${kind} must be an object`);
    if (!SEED_KEY.test(it.key || '')) throw new Error(`${where}: ${kind} key "${it.key}" must be a-z 0-9 - (2 to 60 characters)`);
    if (seen.has(it.key)) throw new Error(`${where}: ${kind} key ${it.key} is repeated`);
    seen.add(it.key);
    if (!HTTPS_URL.test(it.source_url || '')) throw new Error(`${where}: ${kind} ${it.key} source_url must be an https link`);
  }
}
const citation = (url) => { const host = new URL(url).host; return { title: SITE_NAME[host] || host, url }; };

// An event as the app stores it (the same fields and checks as POST /api/events). Throws with the reason.
function buildEvent(R, e, where) {
  const pr = R.parseEventDate(e.date_text || '');
  if (!e.date_text || pr.error || !pr.kind) throw new Error(`${where}: date_text "${e.date_text || ''}" is not a date the app reads`);
  if (!R.EVENT_TYPE_KEYS.includes(e.type)) throw new Error(`${where}: type "${e.type}" is not an event type`);
  if (typeof e.description !== 'string' || !e.description.trim()) throw new Error(`${where}: description missing`);
  if (e.date_cal !== undefined && e.date_cal !== null && e.date_cal !== '' && !DATE_CALS.includes(e.date_cal)) throw new Error(`${where}: date_cal "${e.date_cal}" not allowed`);
  const item = { type: e.type, title: null, date_text: e.date_text.trim(), date_kind: pr.kind, date_from: pr.from, date_to: pr.to || null,
    lunar: '', date_cal: e.date_cal || null, place: (e.place || '').trim(), place_new: '', description: e.description.trim(),
    people: [], sources: [citation(e.source_url)], photos: [], is_preferred: true };
  const err = R.validateEvent(item);
  if (err) throw new Error(`${where}: ${err}`);
  return item;
}
// A story as the app stores it (the same checks as POST /api/stories), plain text body.
function buildStory(R, s, where) {
  const kind = s.kind === undefined ? 'chuyen' : s.kind;
  if (!['chuyen', 'tom_tat'].includes(kind)) throw new Error(`${where}: kind must be chuyen or tom_tat`);
  const title = (s.title || '').trim(); const body = (s.body || '').trim();
  if (!title) throw new Error(`${where}: title missing`);
  if (!body) throw new Error(`${where}: body missing`);
  if (TAG_LIKE.test(body) || TAG_LIKE.test(title)) throw new Error(`${where}: body and title are plain text (no HTML tags)`);
  const item = { kind, title, body, photos: [], people: [], sources: [citation(s.source_url)] };
  const err = R.validateStory(item);
  if (err) throw new Error(`${where}: ${err}`);
  return item;
}
// All events and stories of the spec pass the app's checks before any database read (main and the tests call it).
async function checkSeedContent(trees) {
  const R = await rules();
  for (const t of trees) for (const p of t.persons) {
    const where = `${t.slug}: ${p.ref}`;
    for (const e of p.events || []) buildEvent(R, e, `${where}: event ${e.key}`);
    for (const s of p.stories || []) buildStory(R, s, `${where}: story ${s.key}`);
    if ((p.stories || []).filter((s) => s.kind === 'tom_tat').length > 1) throw new Error(`${where}: one tom_tat (summary) per person`);
  }
}

// ---- ids and data --------------------------------------------------------------------------------------------------
// jsonb returns object keys in its own order: compare with sorted keys, or every re-run looks like a change.
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
    : JSON.stringify(v));
// Stable person id: N + ref part + short hash of the tree slug (fits the app's id rule, ^N[0-9a-z-]{6,40}$).
// A QID gives its lower-case form; a src key gives 'src' + a hash of the key (the colon is not allowed in an id).
const personId = (ref, slug) => {
  const part = QID.test(ref) ? ref.toLowerCase() : `src${crypto.createHash('sha1').update(ref).digest('hex').slice(0, 12)}`;
  return `N${part}-${crypto.createHash('sha1').update(slug).digest('hex').slice(0, 8)}`;
};

function personData(p, t) {
  const key = refKey(p.ref);
  const tags = [...new Set([...(t.tags || []), ...(p.tags || [])])];
  const d = { name: p.name, living: 'dead', source: p.source_url || (key === 'wikidata' ? `https://www.wikidata.org/wiki/${p.ref}` : `book:${p.ref}`),
    ext: { [key]: p.ref, tree: t.slug, tags, ...(p.group ? { group: p.group } : {}), ...(Number.isInteger(p.order) ? { order: p.order } : {}),
      ...(p.ext || {}) } };
  if (p.alt_names && p.alt_names.length) d.alias = p.alt_names.join(' · ');
  if (p.sex) d.sex = p.sex;
  if (Number.isInteger(p.gen)) d.gen = p.gen;
  if (p.born) d.born = p.born;
  if (p.died) d.died = p.died;
  if (p.note) d.note = p.note;
  return d;
}

// An existing person keeps everything the spec does not set: ext keys (group, order, ...), gen and source stay, tags are a
// set union (existing first). A spec that gives only {ref, name} changes nothing. A gen in the spec overwrites data.gen.
function mergeExisting(cur, data, p) {
  const d = { ...cur };
  for (const k of Object.keys(data)) if (k !== 'ext' && k !== 'source') d[k] = data[k];
  if (p.source_url) d.source = data.source;
  const tags = [...new Set([...((cur.ext && cur.ext.tags) || []), ...((data.ext && data.ext.tags) || [])])];
  d.ext = { ...(cur.ext || {}), ...data.ext, tags };
  return d;
}

// ---- database reads (plan) -----------------------------------------------------------------------------------------
async function accountPlan(q) {
  const { rows } = await q.query("select account_id from identities where type = 'email' and value_norm = $1 and provider_sub is null", [REF_EMAIL]);
  if (!rows.length) return { action: 'create', id: null };
  const id = rows[0].account_id;
  const others = (await q.query("select count(*)::int n from identities where account_id = $1 and not (type = 'email' and value_norm = $2)", [id, REF_EMAIL])).rows[0].n;
  if (others) throw new Error('refusing: the reference account has other sign-in methods (not a reference account)');
  return { action: 'exists', id };
}

async function hasCountryColumn(q) {
  return (await q.query("select 1 from information_schema.columns where table_name = 'families' and column_name = 'country'")).rowCount > 0;
}

// Cycle check on the parent-child graph of one tree (a loop would make the tree unreadable).
function hasCycle(pairs) {
  const kids = new Map();
  for (const [p, c] of pairs) kids.set(p, [...(kids.get(p) || []), c]);
  const state = new Map();
  const visit = (n) => {
    if (state.get(n) === 1) return true;
    if (state.get(n) === 2) return false;
    state.set(n, 1);
    for (const k of kids.get(n) || []) if (visit(k)) return true;
    state.set(n, 2);
    return false;
  };
  return [...kids.keys()].some((n) => visit(n));
}

async function planTree(q, t, hasCountry) {
  const plan = { slug: t.slug, name: t.name, country: t.country || null, conflicts: [], warnings: [], family: null, emblem: null, persons: [], pc: [], cp: [], ids: new Map() };
  const f = (await q.query('select id, name, han from families where id = $1 or slug = $1', [t.slug])).rows[0];
  if (f) {
    const own = (await q.query("select 1 from members where family_id = $1 and email = $2 and role = 'owner' and status = 'active'", [t.slug, REF_EMAIL])).rowCount;
    if (!own) plan.conflicts.push(`family ${t.slug} exists and is not owned by the reference account`);
    const same = f.name === t.name && (f.han || null) === (t.han || null);
    plan.family = { action: same ? 'skip' : 'update' };
  } else {
    plan.family = { action: 'create' };
  }
  if (!hasCountry && t.country) plan.warnings.push(`families.country column missing: ${t.country} not stored`);
  if (t.emblemData) {
    const cur = (await q.query("select encode(sha256(data), 'hex') h from family_emblems where family_id = $1", [t.slug])).rows[0];
    const want = crypto.createHash('sha256').update(t.emblemData).digest('hex');
    plan.emblem = { action: !cur ? 'create' : cur.h === want ? 'skip' : 'update' };
  }

  for (const p of t.persons) {
    const data = personData(p, t);
    const hits = (await q.query(`select id, family_id, data, deleted from persons where data->'ext'->>'${refKey(p.ref)}' = $1`, [p.ref])).rows;
    const other = hits.find((h) => h.family_id !== t.slug);
    if (other) { plan.conflicts.push(`${p.ref} is in family ${other.family_id} (${other.id}): not touched`); plan.persons.push({ action: 'conflict', qid: p.ref }); continue; }
    const here = hits.filter((h) => h.family_id === t.slug);
    if (here.length > 1) { plan.conflicts.push(`${p.ref} appears ${here.length} times in ${t.slug}`); plan.persons.push({ action: 'conflict', qid: p.ref }); continue; }
    if (here.length === 1) {
      const h = here[0];
      if (h.deleted) { plan.conflicts.push(`${p.ref} (${h.id}) is deleted: not restored`); plan.persons.push({ action: 'conflict', qid: p.ref }); continue; }
      const merged = mergeExisting(h.data, data, p);
      const changed = Object.keys(merged).filter((k) => canon(h.data[k]) !== canon(merged[k]));
      plan.ids.set(p.ref, h.id);
      plan.persons.push({ action: changed.length ? 'update' : 'skip', qid: p.ref, id: h.id, before: h.data, data: merged, changed });
      continue;
    }
    const id = personId(p.ref, t.slug);
    if ((await q.query('select 1 from persons where id = $1', [id])).rowCount) { plan.conflicts.push(`id ${id} already used`); plan.persons.push({ action: 'conflict', qid: p.ref }); continue; }
    plan.ids.set(p.ref, id);
    plan.persons.push({ action: 'create', qid: p.ref, id, data });
  }

  const pairs = [];
  for (const l of t.links || []) {
    if (l.kind === 'couple') {
      const a = plan.ids.get(l.a); const b = plan.ids.get(l.b);
      if (!a || !b) continue; // an endpoint is in conflict: already reported
      const exists = (await q.query('select 1 from couple where family_id = $1 and ((a_id = $2 and b_id = $3) or (a_id = $3 and b_id = $2))', [t.slug, a, b])).rowCount;
      plan.cp.push({ action: exists ? 'skip' : 'create', a, b });
    } else {
      const p = plan.ids.get(l.parent); const c = plan.ids.get(l.child);
      if (!p || !c) continue;
      pairs.push([l.parent, l.child]);
      const exists = (await q.query('select 1 from parent_child where family_id = $1 and parent_id = $2 and child_id = $3', [t.slug, p, c])).rowCount;
      plan.pc.push({ action: exists ? 'skip' : 'create', p, c });
    }
  }
  if (hasCycle(pairs)) plan.conflicts.push('parent-child links form a loop: check the source data');

  // events and stories: matched by (person, key) through legacy_key; a person in conflict has none planned
  const R = await rules();
  plan.events = []; plan.stories = [];
  for (const p of t.persons) {
    const pid = plan.ids.get(p.ref);
    if (!pid) continue;
    for (const e of p.events || []) {
      const want = buildEvent(R, e, `${t.slug}: ${p.ref}: event ${e.key}`);
      const cur = (await q.query('select * from events where person_id = $1 and family_id = $2 and legacy_key = $3', [pid, t.slug, legacyKey(e.key)])).rows[0];
      if (cur) {
        const changed = EVENT_COLS.filter((k) => canon(cur[k] ?? null) !== canon(want[k] ?? null));
        plan.events.push({ action: changed.length ? 'update' : 'skip', id: cur.id, personId: pid, key: e.key, want, before: cur });
      } else {
        const id = itemId('E', t.slug, pid, e.key);
        if ((await q.query('select 1 from events where id = $1', [id])).rowCount) plan.conflicts.push(`event ${e.key} of ${p.ref}: id ${id} already used`);
        plan.events.push({ action: 'create', id, personId: pid, key: e.key, want });
      }
    }
    for (const s of p.stories || []) {
      const want = buildStory(R, s, `${t.slug}: ${p.ref}: story ${s.key}`);
      const cur = (await q.query('select * from stories where person_id = $1 and family_id = $2 and legacy_key = $3', [pid, t.slug, legacyKey(s.key)])).rows[0];
      if (cur) {
        const changed = STORY_COLS.filter((k) => canon(cur[k] ?? null) !== canon(want[k] ?? null));
        plan.stories.push({ action: changed.length ? 'update' : 'skip', id: cur.id, personId: pid, key: s.key, want, before: cur });
      } else {
        if (want.kind === 'tom_tat' && (await q.query("select 1 from stories where person_id = $1 and family_id = $2 and kind = 'tom_tat' and legacy_key is null", [pid, t.slug])).rowCount) {
          plan.conflicts.push(`${p.ref} has a summary (tom_tat) not written by the seed: not touched`);
        }
        const id = itemId('S', t.slug, pid, s.key);
        if ((await q.query('select 1 from stories where id = $1', [id])).rowCount) plan.conflicts.push(`story ${s.key} of ${p.ref}: id ${id} already used`);
        plan.stories.push({ action: 'create', id, personId: pid, key: s.key, want });
      }
    }
  }
  return plan;
}
const EVENT_COLS = ['type', 'title', 'date_text', 'date_kind', 'date_from', 'date_to', 'lunar', 'date_cal', 'place', 'place_new', 'description', 'people', 'sources', 'photos', 'is_preferred'];
const STORY_COLS = ['kind', 'title', 'body', 'sources'];
const evSummary = (r) => ({ type: r.type, title: r.title || '', date_text: r.date_text || '', place: r.place || '', description: (r.description || '').slice(0, 200) });
const storySummary = (r) => ({ kind: r.kind, title: r.title || '' });

// ---- writes (apply) ------------------------------------------------------------------------------------------------
async function ensureAccount(c, plan) {
  if (plan.action === 'exists') return plan.id;
  const { rows } = await c.query('insert into accounts (name) values ($1) returning id', [REF_NAME]);
  await c.query("insert into pledge_audit (account_id, note) values ($1, 'đồng ý cam kết qua system')", [rows[0].id]); // G1: consent with the account
  await c.query("insert into identities (account_id, type, value_norm, verified_at, is_primary) values ($1, 'email', $2, now(), true)", [rows[0].id, REF_EMAIL]);
  return rows[0].id;
}

async function applyTree(c, plan, t, accountId, hasCountry) {
  if (plan.family.action === 'create') {
    await c.query('insert into families (id, slug, name, han, visibility) values ($1, $1, $2, $3, $4)', [t.slug, t.name, t.han || null, 'public']);
    await c.query("insert into members (email, name, role, status, approved_by, approved_at, family_id, account_id) values ($1, $2, 'owner', 'active', $3, now(), $4, $5) on conflict do nothing",
      [REF_EMAIL, REF_NAME, WHO, t.slug, accountId]);
    // a new family keeps its relations in the relation tables (same as the app's family create)
    await c.query("insert into relation_migrations (family_id, migrated_by, counts) values ($1, $2, $3) on conflict do nothing", [t.slug, WHO, { note: 'reference seed, table mode' }]);
  } else if (plan.family.action === 'update') {
    await c.query('update families set name = $2, han = $3, updated_at = now() where id = $1', [t.slug, t.name, t.han || null]);
  }
  if (hasCountry && t.country) await c.query('update families set country = $2 where id = $1', [t.slug, t.country]);
  if (plan.emblem && plan.emblem.action !== 'skip') {
    await c.query(`insert into family_emblems (family_id, mime, data, updated_at) values ($1, 'image/png', $2, now())
      on conflict (family_id) do update set mime = excluded.mime, data = excluded.data, updated_at = now()`, [t.slug, t.emblemData]);
  }

  for (const p of plan.persons) {
    if (p.action === 'create') {
      await c.query('insert into persons (id, data, updated_by, family_id) values ($1, $2, $3, $4)', [p.id, p.data, WHO, t.slug]);
      await c.query("insert into history (person_id, field, old_value, new_value, by_user, source) values ($1, '*', null, $2, $3, 'seed')", [p.id, JSON.stringify(p.data), WHO]);
    } else if (p.action === 'update') {
      const ts = Object.fromEntries(p.changed.map((k) => [k, Date.now()]));
      await c.query("update persons set data = $2, field_ts = field_ts || $3::jsonb, updated_by = $4, updated_at = now(), version = nextval('persons_version') where id = $1",
        [p.id, p.data, JSON.stringify(ts), WHO]);
      for (const k of p.changed) { // one history row per changed field, old value from the plan's read
        await c.query("insert into history (person_id, field, old_value, new_value, by_user, source) values ($1, $2, $3, $4, $5, 'seed')",
          [p.id, k, JSON.stringify(p.before[k] ?? null), JSON.stringify(p.data[k]), WHO]);
      }
    }
  }
  // events and stories: the rows the app writes (one history row each, by the seed); a sourced row keeps its key
  for (const e of plan.events) {
    const w = e.want;
    if (e.action === 'create') {
      await c.query(`insert into events (id, family_id, person_id, type, title, date_text, date_kind, date_from, date_to, lunar, date_cal, place, place_new, description, people, sources, photos, is_preferred, legacy_key, created_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      [e.id, t.slug, e.personId, w.type, w.title, w.date_text, w.date_kind, w.date_from, w.date_to, w.lunar, w.date_cal, w.place, w.place_new, w.description,
        JSON.stringify(w.people), JSON.stringify(w.sources), JSON.stringify(w.photos), w.is_preferred, legacyKey(e.key), WHO]);
      await c.query("insert into history (person_id, field, old_value, new_value, by_user, source) values ($1, 'su_kien', null, $2, $3, 'seed')", [e.personId, JSON.stringify(evSummary(w)), WHO]);
    } else if (e.action === 'update') {
      await c.query(`update events set type=$2, title=$3, date_text=$4, date_kind=$5, date_from=$6, date_to=$7, lunar=$8, date_cal=$9, place=$10, place_new=$11,
        description=$12, people=$13, sources=$14, photos=$15, is_preferred=$16, updated_at=now() where id=$1`,
      [e.id, w.type, w.title, w.date_text, w.date_kind, w.date_from, w.date_to, w.lunar, w.date_cal, w.place, w.place_new, w.description,
        JSON.stringify(w.people), JSON.stringify(w.sources), JSON.stringify(w.photos), w.is_preferred]);
      await c.query("insert into history (person_id, field, old_value, new_value, by_user, source) values ($1, 'su_kien', $2, $3, $4, 'seed')",
        [e.personId, JSON.stringify(evSummary(e.before)), JSON.stringify(evSummary(w)), WHO]);
    }
  }
  for (const s of plan.stories) {
    const w = s.want;
    if (s.action === 'create') {
      await c.query('insert into stories (id, family_id, person_id, kind, title, body, photos, people, sources, legacy_key, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [s.id, t.slug, s.personId, w.kind, w.title, w.body, JSON.stringify(w.photos), JSON.stringify(w.people), JSON.stringify(w.sources), legacyKey(s.key), WHO]);
      await c.query("insert into history (person_id, field, old_value, new_value, by_user, source) values ($1, 'cau_chuyen', null, $2, $3, 'seed')", [s.personId, JSON.stringify(storySummary(w)), WHO]);
    } else if (s.action === 'update') {
      await c.query('update stories set kind=$2, title=$3, body=$4, sources=$5, updated_at=now() where id=$1', [s.id, w.kind, w.title, w.body, JSON.stringify(w.sources)]);
      await c.query("insert into history (person_id, field, old_value, new_value, by_user, source) values ($1, 'cau_chuyen', $2, $3, $4, 'seed')",
        [s.personId, JSON.stringify(storySummary(s.before)), JSON.stringify(storySummary(w)), WHO]);
    }
  }
  for (const r of plan.pc) {
    if (r.action !== 'create') continue;
    await c.query("insert into parent_child (family_id, parent_id, child_id, kind, created_by) values ($1, $2, $3, 'ruot', $4) on conflict do nothing", [t.slug, r.p, r.c, WHO]);
  }
  for (const r of plan.cp) {
    if (r.action !== 'create') continue;
    await c.query("insert into couple (family_id, a_id, b_id, kind, note, created_by) values ($1, $2, $3, 'khac', 'Wikidata P26 (vợ/chồng)', $4) on conflict do nothing", [t.slug, r.a, r.b, WHO]);
  }
}

// ---- main ----------------------------------------------------------------------------------------------------------
async function main() {
  const [file, flag] = process.argv.slice(2);
  if (!file) { console.error('usage: node scripts/seed-reference.js <spec.json> [--apply]'); process.exit(2); }
  const apply = flag === '--apply';
  const trees = loadSpec(file);
  await checkSeedContent(trees);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const c = await pool.connect();
  const tot = { create: 0, update: 0, skip: 0, conflict: 0 };
  try {
    console.log(`reference seed: ${trees.length} tree(s), mode ${apply ? 'APPLY' : 'DRY RUN'}`);
    const acc = await accountPlan(c);
    console.log(`account ${REF_EMAIL}: ${acc.action === 'create' ? 'would create' : 'exists'}`);
    const hasCountry = await hasCountryColumn(c);
    const plans = [];
    for (const t of trees) plans.push({ t, plan: await planTree(c, t, hasCountry) });

    for (const { t, plan } of plans) {
      const count = (arr) => ({ create: arr.filter((x) => x.action === 'create').length, update: arr.filter((x) => x.action === 'update').length, skip: arr.filter((x) => x.action === 'skip').length, conflict: arr.filter((x) => x.action === 'conflict').length });
      const P = count(plan.persons); const L = count(plan.pc); const C = count(plan.cp);
      const EV = count(plan.events); const ST = count(plan.stories);
      const E = plan.emblem ? plan.emblem.action : null;
      // TOTAL counts what would be written; a tree with conflicts is written by no run, so it adds its conflicts only
      const writes = plan.conflicts.length ? { create: 0, update: 0, skip: 0 } : {
        create: P.create + L.create + C.create + EV.create + ST.create + (plan.family.action === 'create' ? 1 : 0) + (E === 'create' ? 1 : 0),
        update: P.update + EV.update + ST.update + (plan.family.action === 'update' ? 1 : 0) + (E === 'update' ? 1 : 0),
        skip: P.skip + L.skip + C.skip + EV.skip + ST.skip + (plan.family.action === 'skip' ? 1 : 0) + (E === 'skip' ? 1 : 0),
      };
      for (const [k, v] of Object.entries({ ...writes, conflict: P.conflict })) tot[k] += v;
      console.log(`\n[${plan.slug}] ${plan.name}${plan.country ? ` (${plan.country})` : ''}`);
      console.log(`  family        ${plan.family.action}`);
      console.log(`  persons       create ${P.create} | update ${P.update} | skip ${P.skip} | conflict ${P.conflict}`);
      console.log(`  parent_child  create ${L.create} | skip ${L.skip}`);
      console.log(`  couple        create ${C.create} | skip ${C.skip}`);
      console.log(`  events        create ${EV.create} | update ${EV.update} | skip ${EV.skip}`);
      console.log(`  stories       create ${ST.create} | update ${ST.update} | skip ${ST.skip}`);
      if (E) console.log(`  emblem        ${E}`);
      for (const w of plan.warnings) console.log(`  WARN ${w}`);
      for (const x of plan.conflicts) console.log(`  CONFLICT ${x}`);
      if (plan.conflicts.length && apply) console.log('  -> tree skipped (conflicts): nothing written for it');
    }
    console.log(`\nTOTAL create=${tot.create} update=${tot.update} skip=${tot.skip} conflict=${tot.conflict}`);

    if (!apply) { console.log('DRY RUN: nothing written'); return; }
    await c.query('begin');
    const accountId = await ensureAccount(c, acc);
    let done = 0;
    for (const { t, plan } of plans) {
      if (plan.conflicts.length) continue;
      await applyTree(c, plan, t, accountId, hasCountry);
      done++;
    }
    await c.query('commit');
    console.log(`APPLIED: ${done} of ${plans.length} tree(s)`);
  } catch (e) {
    await c.query('rollback').catch(() => {});
    console.error('FAILED', e.message);
    process.exitCode = 1;
  } finally {
    c.release();
    await pool.end();
  }
}

if (require.main === module) main();
module.exports = { loadSpec, checkSeedContent, personData, personId, refKey, mergeExisting, buildEvent, buildStory, legacyKey };
