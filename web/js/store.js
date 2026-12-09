import { familyLabelOf } from './famlabel.js';
import { SURNAME_HAN } from './surnames-vi.js';
import { FED_SUGGEST_VI } from './fed-suggest-vi.js';
import { createStore as createSecStore, decryptExport } from '../vendor/reika-ds-data/index.js'; // @reika-ds/data 0.5.0: all local data (encrypted)
import { pledgedFlag, retryOn428 } from './pledge.js'; // G1: a góp ý says whether this device has agreed to the pledge; a 428 asks once and retries
// Client-first data: everything lives in IndexedDB; edits go to an outbox and sync when online.
// Multi-family: every person is tagged with its family (p.fam). The current family (curFam) decides what the
// app shows; sync pulls every family the device follows (plus the ones this account belongs to), each with its own cursor.
// Device data (store "device" in the encrypted store): receipts for the contributions this device sent, and preferences
// (follows, followed families, theme, filters). Signing in syncs preferences and claims receipts.
// Accounts: every signed-in account has its own database ('giapha-<key>'), so drafts, unsent changes, receipts,
// preferences and cached people never mix between accounts. Signed out, the device uses 'giapha'.
const DB = 'giapha', VER = 2;
const acctDb = (key = me.acct) => (key ? DB + '-' + key : DB);
const lsKey = (k) => 'gp_dev_' + (me.acct || 'guest') + '_' + k;
const DEFAULT_FAM = 'duong';
let db, people = new Map(), rejectedMsg = null;
let curFam = DEFAULT_FAM;          // the family on screen (set by the router from the hash)
let cursors = {};                  // family id -> sync cursor (server version)
let pulled = new Set();            // families pulled at least once in this page load
let denied = new Set();            // families the server refuses to this account (private, or gone)
let famMeta = new Map();           // family id -> {id, slug, short_uid, name, han, place, visibility, my_role, people, generations}
// The one key of a family is its id. Every other form (short uid, custom slug, old slug, a legacy id) resolves to the id
// once, through refIds; kept in sessionStorage too, so a reload needs no lookup. Nothing else is keyed by a ref.
const refIds = new Map();
const REF_KEY = 'gp-fam-ids';
try { for (const [k, v] of JSON.parse(sessionStorage.getItem(REF_KEY) || '[]')) refIds.set(k, v); } catch {}
refIds.set(DEFAULT_FAM, DEFAULT_FAM); // the default family's id is its own ref: an address without a family needs no lookup
const remember = (j) => {
  if (!j || !j.id) return j;
  famMeta.set(j.id, j);
  for (const k of [j.id, j.slug, j.short_uid]) if (k) refIds.set(k, j.id);
  try { sessionStorage.setItem(REF_KEY, JSON.stringify([...refIds])); } catch {}
  return j;
};
// The family id of a ref: ALL_FAMS as is; null while the ref is not known (the router resolves it first: resolveRef).
const idOf = (ref) => (ref === ALL_FAMS ? ALL_FAMS : refIds.get(ref) || (famMeta.has(ref) ? ref : null));
const metaOf = (f) => famMeta.get(idOf(f) || f) || null;
// Who is signed in, from /api/me. roles = { family id: role } for the active memberships of this account.
let me = { editor: null, role: 'guest', status: null, person_id: null, email: null, name: null, google: false, roles: {}, acct: null, accounts: 0 };
let accountList = { max: 5, active: null, items: [] }; // accounts on this device (GET /api/accounts), each with its own memberships
const subs = new Set();
export const status = { state: 'idle', pending: 0, lastSync: null, error: null };

// Rejects the wait (not the open) after `ms`: a page must never sit on "Loading" because storage cannot be opened.
const within = (p, ms, what) => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error(what + ' timed out')), ms))]);

function idb(name = acctDb()) {
  return new Promise((ok, bad) => {
    const r = indexedDB.open(name, VER);
    let settled = false;
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('persons')) d.createObjectStore('persons', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('outbox')) d.createObjectStore('outbox', { keyPath: 'op_id' });
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      if (!d.objectStoreNames.contains('device')) d.createObjectStore('device'); // out-of-line keys: prefs, receipts, syncedEmail
    };
    // An older tab holding this DB at a lower version blocks the upgrade until it closes: say so, do not wait silently.
    r.onblocked = () => console.warn('IndexedDB upgrade blocked by another open tab');
    r.onsuccess = () => {
      const d = r.result;
      if (!settled) {
        settled = true;
        // A newer tab may upgrade later: release this connection instead of blocking it, and go online-only.
        d.onversionchange = () => { d.close(); if (db === d) { db = null; emit(); } };
        ok(d);
      } else d.close(); // opened after init gave up on it: release it so the upgrade is not held open
    };
    r.onerror = () => { if (!settled) { settled = true; bad(r.error); } };
  });
}

// Device store with a localStorage fallback for browsers without IndexedDB (private windows, blocked storage).
// Device data lives in the open account's encrypted store (collection 'device'; records {id, v}).
const devGet = async (k) => {
  if (!db) { try { return JSON.parse(localStorage.getItem(lsKey(k))); } catch { return undefined; } }
  return (await db.get('device', k))?.v;
};
const devPut = async (k, v) => {
  if (!db) { try { localStorage.setItem(lsKey(k), JSON.stringify(v)); } catch {} return; }
  await kvPut('device', k, v);
};

function emit() { for (const f of subs) f(); }
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

// ---------- roles: per family (editor-code sessions are admin everywhere) ----------
const codeSession = () => !!me.editor && !me.email;
// "Tất cả" has no role of its own: editing happens inside one family (its page), so every role reads as guest there.
// The roles are keyed by family id (/api/me). The URL may name the family by its custom URL, so it is mapped to the id first.
export const roleIn = (f) => (f === 'tat-ca' ? 'guest' : codeSession() ? 'admin' : (me.roles?.[idOf(f) || f] || 'guest'));
// One permission table for the UI (the server checks again). can(role, action) is the only place that lists roles.
const ADMIN = ['owner', 'admin'];
// edit: may change people directly; admin: invites and admin-only views; review: the suggestions inbox; members: members and join requests
const PERM = { edit: ['owner', 'admin', 'curator', 'editor'], admin: ADMIN, review: ADMIN, members: ADMIN };
export const can = (role, action) => (PERM[action] || []).includes(role);
export const isEditor = () => can(roleIn(curFam), 'edit');
export const isAdmin = () => can(roleIn(curFam), 'admin');
export const isMember = () => ['owner', 'admin', 'curator', 'editor', 'member'].includes(roleIn(curFam)); // sees private fields
export const isOwner = () => roleIn(curFam) === 'owner';
export const myRole = () => roleIn(curFam);
export const signedIn = () => !!(me.email || me.editor);
export const myAccount = () => ({ ...me });
export const myPersonId = () => (me.status === 'active' ? me.person_id : null);
export const editorName = () => me.name || me.editor;
// What the page needs before the encrypted stores open (the boot draws the account's shell from it). No name, no email.
const BOOT_ME = ['acct', 'role', 'status', 'roles', 'google', 'accounts', 'revoked'];
const bootMe = (m) => Object.fromEntries(BOOT_ME.filter((k) => m && m[k] !== undefined).map((k) => [k, m[k]]));
// The full /api/me copy lives in the account's cache store (device 'me'): name and email never sit in localStorage.
let dbAcct = null; // the account the open cache store belongs to
let legacyMe = null; // an older gp_me's full copy (name, email): moved into the cache once the store opens
function persistMe() {
  if (!db || !me.acct || dbAcct !== me.acct) return;
  kvPut('device', 'me', { ...me }).catch(() => {});
}
export async function refreshMe() {
  try {
    me = { ...me, ...(await (await fetch('/api/me', { cache: 'no-store' })).json()) };
    try { if (me.acct) localStorage.setItem('gp_acct', me.acct); else localStorage.removeItem('gp_acct'); localStorage.setItem('gp_me', JSON.stringify(bootMe(me))); } catch {}
    persistMe();
  } catch {}
  return me;
}

// ---------- families on this device ----------
// 'tat-ca' = all families in scope (read-only pages over every family; see scopeFams).
export const ALL_FAMS = 'tat-ca';
export const curFamily = () => curFam;
export const isAll = () => curFam === ALL_FAMS;
// The family on screen, by id. The router resolves its ref first (resolveRef), so no store state is keyed by a ref.
export const familyIdOf = idOf;
export async function resolveRef(ref) {
  const id = idOf(ref);
  return id || (await fetchFamily(ref)).id;
}
// Used when the server cannot resolve a ref at all: the page opens on the ref as given (the server refuses it there).
export function forceFamily(ref) { curFam = ref; }
export function setFamily(ref) {
  const id = idOf(ref);
  if (!id) { resolveRef(ref).then(() => setFamily(ref), () => {}); return; }
  if (id === curFam) return;
  curFam = id;
  if (id !== ALL_FAMS && !pulled.has(id) && !denied.has(id)) sync();
}
// The address segment of a family: its permanent short uid once known; else the ref as given (the server resolves any form).
export const famSeg = (ref) => famMeta.get(idOf(ref) || ref)?.short_uid || ref;
// The address of a page of a family: #/t/<short uid>/<path>. The All-families scope keeps its own name.
export const famHash = (ref, path = 'tree') => (ref === ALL_FAMS ? `#/${ALL_FAMS}/${path}` : `#/t/${famSeg(ref)}/${path}`);
// Followed families: the device's list (default: duong) plus every family this account is a member of.
export const followedFams = () => [...new Set([...(prefs.follows_families || [DEFAULT_FAM]), ...Object.keys(me.roles || {})].map((x) => idOf(x) || x))];
export const isFollowing = (f) => followedFams().includes(idOf(f) || f);
// Scope of "Tất cả": followed families (deduped, followed or member) minus the ones the server refused and private
// families where this account holds no role. Pure: scopeOf() takes the inputs, scopeFams() reads the live state.
export function scopeOf(followed, roles, metas, refused = new Set()) {
  return [...new Set([...followed, ...Object.keys(roles)])].filter((f) => f !== ALL_FAMS && !refused.has(f) && !((metas.get(f)?.visibility === 'private') && !roles[f]));
}
export const scopeFams = () => scopeOf(followedFams(), me.roles || {}, famMeta, denied);
export const familyName = (f) => metaOf(f)?.name || (f === DEFAULT_FAM ? 'Họ Dương' : f);
// The family's Hán name: its own, else the Hán of its clan surname ("Họ Dương" -> 楊), else ''. Nothing is hard-coded.
export const familyHan = (f) => metaOf(f)?.han || SURNAME_HAN[String(familyName(f)).replace(/^Họ\s+/, '').trim()] || '';
// Chips and filter tags: the short name; else the name + quê gốc when another family in view has the same name.
export const familyLabel = (f) => familyLabelOf(metaOf(f) || { id: idOf(f) || f, name: familyName(f) }, scopeFams().map((x) => famMeta.get(x)).filter(Boolean));
export function followFamily(ref) {
  const f = idOf(ref) || ref;
  const list = [...(prefs.follows_families || [DEFAULT_FAM])].map((x) => idOf(x) || x);
  if (!list.includes(f)) list.push(f);
  setPrefs({ follows_families: list });
  sync(); // pull it now: a family the server refuses drops out of "Tất cả" at once
}
export function unfollowFamily(ref) { const f = idOf(ref) || ref; setPrefs({ follows_families: (prefs.follows_families || [DEFAULT_FAM]).map((x) => idOf(x) || x).filter((x) => x !== f) }); }
export const defaultFamily = () => (prefs.default_family && (idOf(prefs.default_family) || prefs.default_family)) || DEFAULT_FAM;
// Family details by id or slug (any family the account may open). Cached for this page load.
export async function fetchFamily(ref, { fresh = false } = {}) {
  const known = idOf(ref);
  if (!fresh && known && famMeta.has(known)) return famMeta.get(known);
  const r = await fetch('/api/families/' + encodeURIComponent(ref), { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Không mở được dòng họ.'); e.status = r.status; throw e; }
  remember(j); saveFams();
  return j;
}
// Families the account may see, for search and the switcher (no link families unless a member).
export async function searchFamilies(q = '') {
  const r = await fetch('/api/families?q=' + encodeURIComponent(q), { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không tải được danh sách dòng họ.');
  for (const f of j.items) remember(f);
  return j.items;
}
export const familyMeta = (f) => metaOf(f);
// Change a family's details (owner or admin). Returns the family as the server now has it.
export async function patchFamily(ref, body) {
  const r = await fetch('/api/families/' + encodeURIComponent(ref), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không lưu được.');
  if (j.family) remember(j.family);
  return j.family;
}
export async function leaveFamily(ref) {
  const r = await fetch('/api/families/' + encodeURIComponent(ref) + '/leave', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không rời được dòng họ.');
  await refreshMe();
  return j;
}

// ---------- device preferences (IndexedDB; theme is mirrored to localStorage for the boot script in index.html) ----------
const PREFS0 = { follows: [], follows_families: [DEFAULT_FAM], default_family: '', theme: '', filters: {} };
let prefs = { ...PREFS0 };
let receiptList = [];
let cloudT = null;
export const getPrefs = () => prefs;
// Keys set while the stored preferences are still loading: they are newer than the stored copy and win when it arrives.
let prefTouched = {};
export function setPrefs(patch) {
  prefs = { ...prefs, ...patch };
  prefTouched = { ...prefTouched, ...patch };
  devPut('prefs', prefs).catch(() => {});
  try { if (prefs.theme) localStorage.setItem('gp_theme', prefs.theme); else localStorage.removeItem('gp_theme'); } catch {}
  // signed in with Google: the same preferences follow the account to other devices (debounced)
  if (me.email) { clearTimeout(cloudT); cloudT = setTimeout(() => putCloudPrefs(prefs).catch(() => {}), 800); }
  return prefs;
}
const putCloudPrefs = (p) => fetch('/api/me/prefs', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
// First run on IndexedDB: copy what the older localStorage keys held, then drop them (theme stays as a boot mirror).
function migrateLocal() {
  const ls = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  let follows = []; try { follows = JSON.parse(ls('gp_follow') || '[]'); } catch {}
  const filters = {}; if (ls('gp_chi')) filters.chi = ls('gp_chi'); if (ls('gp_gio_all')) filters.gio_all = ls('gp_gio_all');
  return { follows: Array.isArray(follows) ? follows : [], theme: ls('gp_theme') || '', filters };
}
async function loadDevice() {
  let p = await devGet('prefs').catch(() => undefined);
  const fresh = !p;
  if (fresh) p = migrateLocal();
  prefs = { ...PREFS0, ...p, ...prefTouched }; // not a lost update: a render may have set fam_used while the read was pending
  if (!Array.isArray(prefs.follows_families) || !prefs.follows_families.length) prefs.follows_families = [DEFAULT_FAM];
  receiptList = (await devGet('receipts').catch(() => undefined)) || [];
  await devPut('prefs', prefs).catch(() => {});
  if (fresh && db) for (const k of ['gp_follow', 'gp_chi', 'gp_gio_all']) { try { localStorage.removeItem(k); } catch {} }
  try { if (prefs.theme) localStorage.setItem('gp_theme', prefs.theme); } catch {}
}

// ---------- receipts: proof of a contribution this device sent (only the server's hash is stored) ----------
const RECEIPT_RE = /^[A-Za-z0-9_-]{32}$/;
const okReceipt = (r) => r && Number.isInteger(r.id) && r.id > 0 && typeof r.receipt === 'string' && RECEIPT_RE.test(r.receipt);
export const receipts = () => receiptList.slice();
export const receiptFor = (id) => receiptList.find((r) => r.id === id)?.receipt || null;
export function addReceipt(id, receipt) {
  if (!okReceipt({ id, receipt }) || receiptList.some((r) => r.id === id)) return;
  receiptList = [...receiptList, { id, receipt }].slice(-200);
  devPut('receipts', receiptList).catch(() => {});
}
// Recovery link: #mine?r=<base64url of the receipts JSON>. Returns how many were new on this device.
export async function importReceipts(list) {
  let n = 0;
  for (const r of list || []) if (okReceipt(r) && !receiptList.some((x) => x.id === r.id)) { receiptList = [...receiptList, { id: r.id, receipt: r.receipt }]; n++; }
  if (n) await devPut('receipts', receiptList).catch(() => {});
  return n;
}
const b64u = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => {
  const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(s).length / 4) * 4, '='));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};
export const encodeRecovery = (list) => b64u(JSON.stringify(list.map(({ id, receipt }) => ({ id, receipt }))));
export function decodeRecovery(s) { try { const v = JSON.parse(unb64u(s)); return Array.isArray(v) ? v : []; } catch { return []; } }

// ---------- account sync (runs once per page load when signed in with Google; cheap and idempotent) ----------
let lastAcc = null;
export const lastAccountSync = () => lastAcc;
async function accountSync() {
  lastAcc = null;
  if (!me.email) return;
  try {
    const sent = receiptList.map((r) => r.id);
    const cr = await fetch('/api/me/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ receipts: receiptList }) });
    const claim = await cr.json();
    if (cr.ok) await devPut('claimed', sent).catch(() => {}); // these receipts are on the account now: a sign-out loses nothing
    let server = {};
    try { server = (await (await fetch('/api/me/prefs', { cache: 'no-store' })).json()).prefs || {}; } catch {}
    const local = prefs;
    prefs = {
      ...local,                                                                    // keys not merged below (fam_used, ...) are kept
      follows: [...new Set([...(local.follows || []), ...(server.follows || [])])], // union
      follows_families: [...new Set([...(local.follows_families || []), ...(server.follows_families || [])])],
      default_family: server.default_family || local.default_family || '',           // server wins when it has one
      theme: server.theme || local.theme || '',                                    // server wins when it has one
      filters: { ...(local.filters || {}), ...(server.filters || {}) },
      recent: [], // recent searches removed (owner 2026-11-24): clear what an older version stored
    };
    await devPut('prefs', prefs).catch(() => {});
    try { if (prefs.theme) localStorage.setItem('gp_theme', prefs.theme); else localStorage.removeItem('gp_theme'); } catch {}
    await putCloudPrefs(prefs).catch(() => {});
    const first = (await devGet('syncedEmail').catch(() => undefined)) !== me.email;
    await devPut('syncedEmail', me.email).catch(() => {});
    lastAcc = { matched: Number(claim.matched) || 0, first };
  } catch (e) { console.warn('account sync failed', e); }
}

// Contributions this device sent, read by the receipts it holds (and by the account when signed in).
export async function listMine() {
  const r = await fetch('/api/suggestions/mine', { method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ receipts: receiptList }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không tải được góp ý.');
  return j;
}
const reviewCall = async (url, method, body) => {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không xử lý được.');
  return j;
};
export const withdrawSuggestion = (id) => reviewCall(`/api/suggestions/${id}/withdraw`, 'POST', { receipt: receiptFor(id) || undefined });
export const updateSuggestion = (id, { changes, note, reason }) => reviewCall(`/api/suggestions/${id}`, 'PATCH', { receipt: receiptFor(id) || undefined, changes, note, reason });

// ---------- people: one map for every family, each row tagged with its family ----------
// A branch tree (branch-trees.js) shows the home tree's people: the same ids. They are kept apart from `people` (one row
// per id), so a branch pull never overwrites or retags a home row. Branch rows are not kept on the device.
const branchRows = new Map(); // branch family -> Map(id -> row)
const branchFams = new Set();
export const get = (id, ref) => { const fam = ref && (idOf(ref) || ref); return (fam && branchRows.has(fam) ? branchRows.get(fam).get(id) : undefined) || people.get(id); };
// Relations of a family as the server gave them to this viewer: { source: 'table' | 'legacy', parent_child, couple }.
const relMap = new Map();
export const relOf = (ref) => relMap.get((ref && (idOf(ref) || ref)) || DEFAULT_FAM) || { source: 'legacy', parent_child: [], couple: [] };
// People of the family on screen; in "Tất cả", people of every family in scope (each row keeps its p.fam).
export const list = () => {
  if (branchFams.has(curFam)) return [...(branchRows.get(curFam)?.values() || [])].filter((p) => !p.deleted && p.data);
  const sc = isAll() ? new Set(scopeFams()) : null;
  return [...people.values()].filter((p) => !p.deleted && p.data && (sc ? sc.has(p.fam || DEFAULT_FAM) : (p.fam || DEFAULT_FAM) === curFam));
};

// ---------- encrypted store (@reika-ds/data 0.5.0): all local data, one store per account ----------
// Two encrypted stores per account. 'giapha-sec': collections 'queue' (unsent person and life-event ops; a record is
// {id: op_id, body: op}), 'drafts' and 'news' (news drafts, {id, v}); it is the export on sign-out. 'giapha-cache': 'persons' (the people cache),
// 'cache' (sync cursors, branch rows, family details) and 'device' (preferences, receipts, queued suggestions, life-event
// caches, federation receipts); records {id, v} or a person row. 'outbox' and 'meta' are reserved names in the package. The sec store's own
// outbox is the send queue: sync reads its 'queue' puts and acks them once the server has taken them. Every other write
// is local-only and is acked at once, so it never looks unsent. Server pulls use applyRemote (no outbox entry).
// Nothing personal is left in the plain IndexedDB: it is only read by the one-time move.
const SEC_NAME = 'giapha-sec', SEC_VER = 2, SEC_COLS = ['queue', 'drafts', 'news'];   // unsent work and news drafts: exported on sign-out
const CACHE_NAME = 'giapha-cache', CACHE_VER = 1, CACHE_COLS = ['persons', 'cache', 'device']; // local cache: never exported
const EXTRA_ID = '__extras'; // export only: the device items that are not in the store (suggestions, receipts)
const stores = new Map(); // store name | account key ('guest' when signed out) -> store
const secKey = (key) => key || 'guest';
function openStore(name, ver, cols, key) {
  const id = name + '|' + secKey(key);
  if (!stores.has(id)) {
    const p = createSecStore({ name, userId: secKey(key), schemaVersion: ver, collections: cols });
    stores.set(id, p); p.catch(() => stores.delete(id));
  }
  return stores.get(id);
}
const secFor = (key = me.acct) => openStore(SEC_NAME, SEC_VER, SEC_COLS, key);
const cacheFor = (key = me.acct) => openStore(CACHE_NAME, CACHE_VER, CACHE_COLS, key);
const secDrop = (key) => { stores.delete(SEC_NAME + '|' + secKey(key)); stores.delete(CACHE_NAME + '|' + secKey(key)); };
// Acks the store-outbox ops that match pred (ackOutbox takes op ids; a store op's id is o.id).
async function secAck(s, pred) {
  const ids = (await s.outbox()).filter(pred).map((o) => o.id);
  if (ids.length) await s.ackOutbox(ids);
}
// Unsent ops, oldest first: the newest body per record (a rekey writes a newer copy of the same op).
async function queueOps(key = me.acct) {
  const s = await secFor(key);
  const seen = new Map();
  for (const o of await s.outbox()) if (o.coll === 'queue' && o.op === 'put') seen.set(o.record.id, o.record.body);
  return [...seen.values()].sort((a, b) => a.ts - b.ts);
}
async function queuePut(op, key = me.acct) {
  const s = await secFor(key);
  await s.put('queue', { id: op.op_id, body: op });
}
// The server took these ops: drop their records (a tombstone each) and ack the put and tombstone ops for them.
async function ackQueue(ids, key = me.acct) {
  const want = new Set(ids);
  if (!want.size) return;
  const s = await secFor(key);
  for (const id of want) if (await s.get('queue', id)) await s.delete('queue', id);
  await secAck(s, (o) => o.coll === 'queue' && want.has(o.record.id));
}
// Local-only writes are acked at once, so they never count as unsent.
const secAckLocal = (s) => secAck(s, (o) => o.coll !== 'queue');
async function draftPut(key, v) { const s = await secFor(); await s.put('drafts', { ...v, id: key }); await secAckLocal(s); }
async function draftDel(key) { const s = await secFor(); await s.delete('drafts', key); await secAckLocal(s); }
async function draftRead(key) {
  const r = await (await secFor()).get('drafts', key);
  if (!r) return null;
  const { id, updatedAt, ...v } = r;
  return v;
}
async function draftKeys() { return (await (await secFor()).list('drafts')).map((r) => r.id).filter((id) => id !== EXTRA_ID); }
// The open account's local cache (cacheFor): records {id, v} for kv data, {id, ...row} for people.
const kvGet = async (coll, k) => (await db.get(coll, k))?.v;
const kvPut = async (coll, k, v) => { await db.put(coll, { id: k, v }); await secAckLocal(db); };
const kvDel = async (coll, k) => { await db.delete(coll, k); await secAckLocal(db); };
const rowPut = async (row) => { await db.put('persons', { ...row, id: String(row.id) }); await secAckLocal(db); };
const rowDel = async (id) => { await db.delete('persons', String(id)); await secAckLocal(db); };
// Server pulls: no outbox entry; the newest copy wins (updatedAt is the pull time).
const rowsApply = (rows) => db.applyRemote('persons', rows.map((r) => ({ ...r, id: String(r.id), updatedAt: Date.now() })));
async function personRows() { return (await db.list('persons')).map(({ updatedAt, ...p }) => ({ ...p, fam: p.fam || DEFAULT_FAM })); }
// Sign-out and revoke: the stores are wiped (signOut force / wipe) and dropped. The instances are not used after.
async function secSignOut(key) {
  const s = await secFor(key).catch(() => null);
  if (s) await s.signOut({ force: true }).catch((e) => console.warn('secure store not wiped', e));
  const c = await cacheFor(key).catch(() => null);
  if (c) await c.wipe().catch((e) => console.warn('local cache not wiped', e));
  secDrop(key);
}
async function secRevoke(key) {
  const s = await secFor(key).catch(() => null);
  if (s) await s.onRevoked().catch((e) => console.warn('secure store not revoked', e));
  const c = await cacheFor(key).catch(() => null);
  if (c) await c.wipe().catch((e) => console.warn('local cache not wiped', e));
  secDrop(key);
}
// Boot: an account offline past 14 days. Blocked (unsent work) asks the owner (the expiry sheet); an empty outbox is wiped.
async function expiryCheck() {
  if (!me.acct) return;
  const s = await within(secFor(), 3000, 'secure open').catch(() => null);
  if (!s) return;
  const r = await within(s.checkExpiry({ maxOfflineDays: 14 }), 3000, 'expiry check').catch(() => null);
  if (r?.wiped) { const c = await cacheFor().catch(() => null); await c?.wipe().catch(() => {}); secDrop(me.acct); db = null; dbAcct = null; } // nothing unsent: the cache goes too
  if (r?.blocked) hooks.accountGone?.({ key: me.acct, pending: await pendingFor(me.acct) });
}
// One-time, idempotent: the account's data in the old plain IndexedDB moves into the encrypted stores, then the old
// records are cleared (so the next start finds nothing). Unsent ops and drafts go to the sign-out-exported store; the
// people cache, cursors and device data go to the cache. Returns how many records moved.
async function migrateAccount(key = me.acct) {
  const name = acctDb(key);
  try { if (indexedDB.databases && !(await indexedDB.databases()).some((x) => x.name === name)) return 0; } catch {}
  const old = await within(idb(name), 3000, 'migrate open');
  try {
    const ops = await reqP(old.transaction('outbox').objectStore('outbox').getAll());
    const dev = await entries(old, 'device');
    const meta = await entries(old, 'meta');
    const persons = await reqP(old.transaction('persons').objectStore('persons').getAll());
    const n = ops.length + dev.length + meta.length + persons.length;
    if (!n) return 0;
    const s = await secFor(key), c = await cacheFor(key);
    for (const op of ops) await s.put('queue', { id: op.op_id, body: op });
    for (const d of dev) {
      if (typeof d.key === 'string' && d.key.startsWith(DRAFT_PREFIX)) {
        const id = d.key.slice(DRAFT_PREFIX.length);
        if (id) await s.put('drafts', { ...d.value, id });
      } else await c.put('device', { id: String(d.key), v: d.value });
    }
    for (const m of meta) await c.put('cache', { id: String(m.key), v: m.value });
    if (persons.length) await c.applyRemote('persons', persons.map((p) => ({ ...p, id: String(p.id), updatedAt: Date.now() })));
    await secAckLocal(s); await secAckLocal(c);
    await new Promise((ok, bad) => {
      const t = old.transaction(['outbox', 'device', 'meta', 'persons'], 'readwrite');
      for (const st of ['outbox', 'device', 'meta', 'persons']) t.objectStore(st).clear();
      t.oncomplete = () => ok(); t.onerror = () => bad(t.error);
    });
    return n;
  } finally { old.close(); }
}

let running = null;
// Reads this device's data for the open account: IndexedDB (people, cursors, family details, unsent changes) and the
// device preferences. Local only; every step is bounded, and a failure leaves the page online-only.
// The calendar feed link is never stored: old calurl:* keys are removed at start (once: they are gone after this).
function dropOldCalLinks() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('calurl:')) localStorage.removeItem(k); } catch { /* private window */ }
}
// One-time move of the old localStorage data into the account's stores: news drafts (tin-draft:*) into the sign-out
// store, the federation receipts (gp.fedsent) into the cache. Each key is removed after its copy; a value already in
// the store is kept (the store is newer).
async function migrateLocalStorage() {
  let keys = []; try { keys = Object.keys(localStorage); } catch { return; }
  const s = await secFor(), c = await cacheFor();
  for (const k of keys.filter((x) => x.startsWith('tin-draft:'))) {
    const v = lsJson(k);
    if (v !== null && !(await s.get('news', k))) await s.put('news', { id: k, v });
    try { localStorage.removeItem(k); } catch {}
  }
  await secAckLocal(s);
  if (keys.includes(FED_LS)) {
    const v = lsJson(FED_LS);
    if (Array.isArray(v) && !(await c.get('device', FED_KEY))) await c.put('device', { id: FED_KEY, v: v.filter(okFed) });
    await secAckLocal(c);
    try { localStorage.removeItem(FED_LS); } catch {}
  }
}
async function openLocal() {
  dropOldCalLinks();
  db = null; dbAcct = null; people = new Map(); branchRows.clear(); branchFams.clear(); relMap.clear(); pulled = new Set(); denied = new Set(); famMeta = new Map(); cursors = {};
  try {
    db = await within(cacheFor(), 3000, 'secure open');
    dbAcct = me.acct;
    // the account's full /api/me copy: fills what the network has not given (offline boot, or a copy from an older version)
    const saved = await within(kvGet('device', 'me'), 3000, 'secure read').catch(() => null);
    for (const src of [saved, legacyMe]) if (src && (src.acct || null) === me.acct) for (const [k, v] of Object.entries(src)) if (me[k] == null) me[k] = v;
    legacyMe = null;
    persistMe();
    await within(migrateAccount(), 3000, 'secure migrate').catch((e) => console.warn('local data not moved', e));
    await within(migrateLocalStorage(), 3000, 'local move').catch((e) => console.warn('local data not moved', e));
    await within(adoptLegacy(), 3000, 'device adopt').catch((e) => console.warn('device data not moved', e));
    for (const p of await within(personRows(), 3000, 'secure read')) people.set(p.id, p);
    cursors = (await within(kvGet('cache', 'cursors'), 3000, 'secure read')) || {};
    // branch trees (branch-trees.js): their last rows, so a branch opens offline too
    for (const f of (await within(kvGet('cache', 'branchFams'), 3000, 'secure read')) || []) {
      const rows = (await within(kvGet('cache', 'branch:' + f), 3000, 'secure read')) || [];
      branchRows.set(f, new Map(rows.map((r) => [r.id, r]))); branchFams.add(f);
    }
    if (cursors[DEFAULT_FAM] === undefined) cursors[DEFAULT_FAM] = Number(await within(kvGet('cache', 'since'), 3000, 'secure read')) || 0; // older devices
    for (const f of Object.values((await within(kvGet('cache', 'fams'), 3000, 'secure read')) || {})) remember(f);
    status.pending = (await within(queueOps(), 3000, 'secure read')).length;
    await expiryCheck();
    await within(refreshEvMirror(), 3000, 'secure read');
  } catch (e) { console.warn('local store unavailable, online only', e); db = null; dbAcct = null; }
  await within(loadDevice(), 3000, 'device data').catch((e) => console.warn('device data unavailable', e));
}
// Family details are kept on the device too, so a warm page can open a family without waiting for the server.
function saveFams() {
  if (!db) return;
  const o = {}; for (const f of famMeta.values()) o[f.id] = f;
  kvPut('cache', 'fams', o).catch(() => {});
}
// True when this device has people of the family (its cache, or a partial fetch).
export const hasData = (ref = curFam) => { const fam = idOf(ref) || ref; if (branchFams.has(fam)) return (branchRows.get(fam)?.size || 0) > 0; for (const p of people.values()) if (!p.deleted && p.data && (p.fam || DEFAULT_FAM) === fam) return true; return false; };
// Waiting for the family's first full pull, with no failure yet: the shell draws a loading skeleton.
export const loading = (ref = curFam) => { const fam = idOf(ref) || ref; return !pulled.has(fam) && !denied.has(fam) && status.state !== 'error' && status.state !== 'offline'; };
// Cold start on a person page: that person first, then the people linked to them (parents, spouses, children).
async function fetchFocus(fam, id) {
  const get = async (ids) => {
    const r = await fetch(`/api/persons?family=${encodeURIComponent(fam)}&ids=${ids.map(encodeURIComponent).join(',')}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  const take = async (res) => {
    if (res.rel) relMap.set(fam, { ...res.rel, parent_child: res.rel.parent_child.map((x) => ({ ...x, fam })), couple: res.rel.couple.map((x) => ({ ...x, fam })) });
    const rows = res.items.filter((it) => !it.deleted).map((it) => ({ ...it, fam }));
    for (const row of rows) people.set(row.id, row);
    emit(); // the names are in memory: draw now, the encrypted device write below must not hold the screen
    return db && rows.length ? rowsApply(rows) : null;
  };
  const writes = [take(await get([id]))];
  const data = people.get(id)?.data || {}; const rel = relOf(fam);
  const near = new Set([data.parent, data.other_parent, data.spouse_of]);
  for (const r of rel.parent_child) { if (r.child_id === id) near.add(r.parent_id); if (r.parent_id === id) near.add(r.child_id); }
  for (const c of rel.couple) { if (c.a_id === id) near.add(c.b_id); if (c.b_id === id) near.add(c.a_id); }
  const more = [...near].filter((x) => x && !people.has(x));
  if (more.length) writes.push(take(await get(more.slice(0, 200))));
  await Promise.all(writes.map((w) => Promise.resolve(w)));
}
// Work that waits for the first paint: the browser's idle time (setTimeout where requestIdleCallback is missing).
const whenIdle = (f) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 500 }) : setTimeout(f, 0));
// Never rejects, and never waits on the network before the first render. Order: this device's data is read and drawn at
// once (the account's cached /api/me, then IndexedDB); /api/me then settles which account's device data is open (a
// different one redraws); after the first paint the account list, the account sync and the full pull run.
// focus() (optional) names the person page on screen: on a cold device it is fetched before the full pull.
// Resolves once the account sync is done.
export async function init({ focus } = {}) {
  // The account picks the device database: the one this device used last (gp_acct), and its cached /api/me (gp_me).
  let cached = null;
  try { me.acct = localStorage.getItem('gp_acct') || null; cached = JSON.parse(localStorage.getItem('gp_me') || 'null'); } catch { me.acct = null; }
  // one-time cleanup: an older gp_me held the name and email; only the boot fields stay in localStorage from now on
  if (cached) { try { localStorage.setItem('gp_me', JSON.stringify(bootMe(cached))); } catch {} }
  if (cached && (cached.acct || null) === me.acct) { me = { ...me, ...bootMe(cached) }; legacyMe = cached; } else cached = null;
  const meP = within(refreshMe(), 8000, '/api/me').catch(() => {});
  if (!cached) await meP; // first visit on this device: the account is not known yet, so no database is opened before it is
  let opened = me.acct;
  await openLocal();
  emit(); // first paint
  const want = focus?.();
  if (want && !hasData(want.fam)) fetchFocus(want.fam, want.id).catch((e) => console.warn('person not loaded yet', e)).then(emit);
  startPolling();
  await meP;
  const was = opened;
  if (me.acct !== opened) { opened = me.acct; await openLocal(); } // another account on this device: its data opens now
  emit();
  // the account this device had open (or one left waiting on its unsent work) may be signed out remotely or expired
  let left = null; try { left = localStorage.getItem(GONE_KEY); } catch {}
  for (const k of new Set([was, left])) if (k) goneCheck(k).catch((e) => console.warn('account check failed', e));
  return new Promise((done) => whenIdle(async () => {
    loadAccounts().then(emit);
    await within(accountSync(), 8000, 'account sync').catch((e) => console.warn('account sync failed', e));
    sync(); // not awaited: pulls and pushes re-render when they finish
    flushQueue(); // queued suggestions from an earlier offline visit
    done();
  }));
}

// Families this device pulls: the one on screen, every followed family, and the account's own families.
const syncFams = () => [...new Set([...(curFam === ALL_FAMS ? [] : [curFam]), ...followedFams()])];
// A sync asked for while one runs is run again afterwards: the first one may start before /api/me has told us
// which families this account belongs to, and those must still be pulled.
let rerun = false;
// A call during a running sync resolves only after a run that starts after the call (its changes are pushed
// and pulled), not with the run already in flight.
export function sync() {
  if (running) { rerun = true; return running.then(sync); }
  running = (async () => { do { rerun = false; await run(); } while (rerun); })().finally(() => { running = null; });
  return running;
}
// Background sync: on focus, on visible, on online and after local writes. While the page is visible a timer also syncs,
// backing off from 60 s to 10 min while syncs bring nothing new (a change or a user action resets it). The pulls use the
// per-family delta cursors, so a quiet sync is one small request per family.
const POLL_MIN = 60_000, POLL_MAX = 600_000;
let pollMs = POLL_MIN, pollT = null, changeTick = 0, lastNudge = 0;
export const pollDelay = () => pollMs; // for the tests: the wait before the next timed sync
function pollArm() {
  clearTimeout(pollT); pollT = null;
  if (document.visibilityState !== 'visible') return;
  pollT = setTimeout(async () => {
    const t0 = changeTick;
    await sync();
    pollMs = changeTick !== t0 ? POLL_MIN : Math.min(pollMs * 2, POLL_MAX);
    pollArm();
  }, pollMs);
}
function pollReset() { if (pollMs !== POLL_MIN) { pollMs = POLL_MIN; pollArm(); } }
// focus, visible, online: sync now (not twice within a few seconds: focus and visibilitychange come together) and reset
function nudge() {
  pollMs = POLL_MIN; pollArm();
  if (Date.now() - lastNudge < 5000) return;
  lastNudge = Date.now(); sync();
}
let polling = false;
function startPolling() {
  if (polling) return; polling = true;
  addEventListener('online', () => { nudge(); flushQueue(); });
  addEventListener('focus', nudge);
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? nudge() : pollArm()));
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, pollReset, { passive: true, capture: true });
  pollArm();
}

// One key per family: data written under a ref (a custom slug, a short uid, an old slug, a legacy id) moves to the family id.
// Idempotent: a key already on its id stays, and a ref not known yet is left for a later call. Covers people, sync cursors,
// branches, unsent changes, drafts, and the follow and default-family preferences.
let rekeySig = -1;
async function rekeyRefs() {
  const fix = (f) => (!f || f === ALL_FAMS ? f : idOf(f) || f);
  for (const p of people.values()) {
    const f2 = fix(p.fam);
    if (f2 !== p.fam) { p.fam = f2; if (db) await rowPut(p); }
  }
  let moved = false;
  for (const k of Object.keys(cursors)) {
    const id = fix(k);
    if (id !== k) { cursors[id] = Math.max(cursors[id] || 0, cursors[k]); delete cursors[k]; moved = true; }
  }
  if (moved && db) await kvPut('cache', 'cursors', cursors);
  for (const [k, rows] of [...branchRows]) {
    const id = fix(k);
    if (id === k) continue;
    branchRows.set(id, rows); branchRows.delete(k); branchFams.delete(k); branchFams.add(id);
    if (db) { await kvDel('cache', 'branch:' + k); await kvPut('cache', 'branch:' + id, [...rows.values()]); await kvPut('cache', 'branchFams', [...branchFams]); }
  }
  if (db) for (const o of await queueOps()) {
    const f2 = fix(o.family);
    if (f2 && f2 !== o.family) await queuePut({ ...o, family: f2 });
  }
  if (db) for (const k of await draftKeys()) {
    const bar = k.indexOf('|'); if (bar < 0) continue;
    const f = k.slice(0, bar); const id = fix(f);
    if (id === f) continue;
    const v = await draftRead(k); if (!v) continue;
    await draftPut(id + k.slice(bar), v); await draftDel(k);
  }
  const fl = (prefs.follows_families || []).map(fix);
  if (fl.some((x, i) => x !== prefs.follows_families[i])) setPrefs({ follows_families: [...new Set(fl)] });
  if (prefs.default_family && fix(prefs.default_family) !== prefs.default_family) setPrefs({ default_family: fix(prefs.default_family) });
}
async function run() {
  status.state = 'syncing'; emit();
  // re-key only when a new family ref has been learned (rare): a sync must not wait for it on every write
  if (refIds.size !== rekeySig) { rekeySig = refIds.size; await rekeyRefs().catch((e) => console.warn('re-key failed', e)); }
  try {
    // push first: our edits, oldest first, in batches; one request per family
    if (db) for (;;) {
      const queued = await queueOps();
      if (!queued.length) break;
      if (queued[0].ev) { await pushEv(queued[0]); continue; } // life-event writes: one at a time, in order
      const ops = []; for (const o of queued) { if (o.ev || ops.length >= 200) break; ops.push(o); } // a run of person ops
      const byFam = new Map();
      for (const o of ops) { const f = o.family || DEFAULT_FAM; if (!byFam.has(f)) byFam.set(f, []); byFam.get(f).push(o); }
      for (const [fam, batch] of byFam) {
        const r = await retryOn428(() => fetch('/api/ops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family: fam, ops: batch }) }));
        if (r.status === 401) { expired(); throw new Error('Phiên đăng nhập hết hạn. Đăng nhập lại để gửi các chỗ đã sửa.'); }
        if (r.status === 403) { throw new Error('Tài khoản này không còn quyền sửa. Các chỗ đã sửa chưa được gửi.'); }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const res = await r.json();
        const done = new Set([...res.applied, ...res.rejected.map((x) => x.op_id)]);
        if (res.rejected.length) { rejectedMsg = `${res.rejected.length} thay đổi bị máy chủ từ chối (${res.rejected[0].reason}). Đã tải lại dữ liệu.`; cursors[fam] = 0; }
        await ackQueue([...done]);
        changeTick++;
        if (!batch.some((o) => done.has(o.op_id))) throw new Error('Không gửi được thay đổi.');
      }
    }
    // then pull everything newer than each family's cursor
    for (const fam of syncFams()) {
      if (denied.has(fam)) continue;
      await pullFamily(fam);
    }
    status.state = rejectedMsg ? 'error' : 'idle'; status.error = rejectedMsg; rejectedMsg = null; status.lastSync = Date.now();
    if (db) await secFor().then((x) => x.markSynced()).catch((e) => console.warn('sync mark failed', e));
  } catch (e) {
    status.state = navigator.onLine === false || /fetch|network/i.test(e.message) ? 'offline' : 'error';
    status.error = e.message;
  }
  status.pending = db ? (await queueOps()).length : 0;
  await refreshEvMirror();
  emit();
}
// Per family: a counter that moves when a pull brings changes after the family was first pulled (the book asks for a reload).
const famVer = new Map();
export const famVersion = (f) => famVer.get(f) || 0;
async function pullFamily(fam) {
  const wasPulled = pulled.has(fam); let changed = false;
  for (;;) {
    const since = cursors[fam] || 0;
    const r = await fetch(`/api/persons?since=${since}&family=${encodeURIComponent(fam)}`, { cache: 'no-store' });
    if (r.status === 403 || r.status === 404) { denied.add(fam); await dropFamily(fam); return; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const res = await r.json();
    if (res.rel) relMap.set(fam, { ...res.rel, parent_child: res.rel.parent_child.map((x) => ({ ...x, fam })), couple: res.rel.couple.map((x) => ({ ...x, fam })) });
    if (res.branch) { // a branch: the server sends its whole scope each time (since is ignored); kept apart from `people`
      branchFams.add(fam);
      const sig = (m) => [...(m?.values() || [])].map((x) => x.id + ':' + x.v).sort().join(',');
      const prev = branchRows.get(fam);
      const next = new Map(res.items.map((it) => [it.id, { ...it, fam }]));
      branchRows.set(fam, next);
      if (db) { await kvPut('cache', 'branch:' + fam, [...next.values()]); await kvPut('cache', 'branchFams', [...branchFams]); }
      if (sig(prev) !== sig(next)) { changeTick++; if (wasPulled) famVer.set(fam, famVersion(fam) + 1); }
      pulled.add(fam);
      return;
    }
    const pend = db ? new Set((await queueOps()).map((o) => o.id)) : new Set();
    if (since === 0) { // full pull: people removed from the family on the server go too
      const keep = new Set(res.items.map((i) => i.id));
      for (const [id, p] of [...people]) if (p.fam === fam && !keep.has(id) && !pend.has(id)) { people.delete(id); changed = true; if (db) await rowDel(id); }
    }
    const rows = [];
    for (const it of res.items) { if (pend.has(it.id)) continue; const row = { ...it, fam }; people.set(it.id, row); rows.push(row); }
    if (rows.length) changeTick++;
    if (wasPulled && rows.length) changed = true;
    if (rows.length) emit(); // drawn from memory first; the encrypted write may take a while
    if (db && rows.length) await rowsApply(rows);
    cursors[fam] = res.next_since;
    if (db) { await kvPut('cache', 'cursors', cursors); await kvPut('cache', 'since', cursors[DEFAULT_FAM] || 0); }
    if (res.items.length < 5000) break;
  }
  pulled.add(fam);
  if (changed && wasPulled) famVer.set(fam, famVersion(fam) + 1);
}
async function dropFamily(fam) {
  branchRows.delete(fam); branchFams.delete(fam);
  if (db) { await kvDel('cache', 'branch:' + fam); await kvPut('cache', 'branchFams', [...branchFams]); }
  for (const [id, p] of [...people]) if (p.fam === fam) { people.delete(id); if (db) await rowDel(id); }
}

// Local edit: visible at once, queued for upload to the person's family.
export async function edit(id, fields, fam, reason = '') {
  const f = fam || curFam; const onBranch = branchFams.has(f); // a branch edit is shown in the branch and sent to its home tree
  const p = (onBranch ? branchRows.get(f)?.get(id) : people.get(id)) || { id, v: 0, deleted: false, data: {}, fam: f };
  const data = { ...p.data };
  for (const [k, v] of Object.entries(fields)) { if (k === '_deleted') continue; if (v === '' || v == null) delete data[k]; else data[k] = v; }
  const next = { ...p, data, deleted: fields._deleted ?? p.deleted };
  if (onBranch) branchRows.get(f)?.set(id, next); else people.set(id, next);
  const op = { op_id: crypto.randomUUID(), id, fields, ts: Date.now(), family: next.fam || DEFAULT_FAM, ...(reason ? { reason } : {}) }; // reason: G1, the change's Lý do / nguồn
  if (db && !onBranch) await rowPut(next);
  if (db) await queuePut(op);
  status.pending++; emit();
  pollReset(); sync();
  return next;
}
export function newId() { return 'N' + crypto.randomUUID().slice(0, 13); }

export async function login(code) {
  const before = me.acct;
  const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
  const b = await r.json(); if (!r.ok) throw new Error(b.error || 'Chưa đăng nhập được');
  await refreshMe();
  if (me.acct !== before) { forgetAccount(); location.reload(); return b.name; } // another account's device data opens after a reload
  cursors = {}; pulled = new Set(); denied = new Set(); await sync(); await loadAccounts(); emit(); return b.name;   // re-pull: members and editors also get private fields
}

// ---------- accounts on this device ----------
// A switch or a sign-out changes which device database is open, so the caller reloads the page afterwards.
// The cached account goes first: the reload then opens no other account's data before /api/me answers.
function forgetAccount() { try { localStorage.removeItem('gp_acct'); localStorage.removeItem('gp_me'); } catch {} }
export const myAccounts = () => accountList;
export async function loadAccounts() {
  try { const r = await fetch('/api/accounts', { cache: 'no-store' }); if (r.ok) accountList = await r.json(); } catch {}
  return accountList;
}
// which: {email} for a Google account, {code: true} for the editor-code account. family: the family on screen.
// Returns { active, family }: the family the account lands on (kept when it can see it).
export async function switchAccount(which, family) {
  const r = await fetch('/api/accounts/switch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...which, family }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không chuyển được tài khoản.');
  forgetAccount();
  return j;
}
// which: {email} | {code: true} | {all: true}. The other accounts stay signed in. The accounts that leave are wiped
// from this device (wipeAccount). With unsent work it throws SignOutPending and signs nothing out, unless
// { force: true } (the user downloaded it first).
const keysOf = (which) => (accountList.items || []).filter((a) => which.all || (which.code ? a.kind === 'code' : which.email ? a.email === which.email : which.device ? a.key === 'd-' + String(which.device).slice(0, 24) : false)).map((a) => a.key);
export async function signOutAccounts(which, { force = false } = {}) {
  if (!(accountList.items || []).length) await loadAccounts();
  const keys = keysOf(which);
  if (!force) {
    const ps = await Promise.all(keys.map(pendingFor));
    if (ps.some(hasPending)) throw new SignOutPending(keys, sumPending(ps));
  }
  const r = await fetch('/api/accounts/signout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(which) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không đăng xuất được.');
  forgetAccount();
  for (const k of keys) await wipeAccount(k);
  return j;
}
// What a sign-out of one account (key) would lose, read from its own database: unsent changes (outbox), queued
// suggestions, drafts and receipts not yet on the account. The open account also counts the device's news drafts and
// federation receipts (localStorage). pendingData() returns the items themselves (the export).
export const pendingFor = async (key) => {
  const d = await pendingData(key);
  return { outbox: d.outbox.length, queued: d.queued.length, drafts: d.drafts.length + d.news_drafts.length, receipts: d.receipts.length + d.fed_receipts.length };
};
export const hasPending = (p) => !!(p && (p.outbox || p.queued || p.drafts || p.receipts));
const lsKeys = (prefix) => { try { return Object.keys(localStorage).filter((k) => k.startsWith(prefix)); } catch { return []; } };
const lsJson = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
async function pendingData(key) {
  const out = { account: key, outbox: [], queued: [], drafts: [], receipts: [], news_drafts: [], fed_receipts: [] };
  if (!key) return out;
  try { // the account's stores (the old localStorage and IndexedDB copies move in first)
    await migrateAccount(key);
    const s = await secFor(key), c = await cacheFor(key);
    out.outbox = await queueOps(key);
    out.drafts = (await s.list('drafts')).filter((r) => r.id !== EXTRA_ID).map((r) => ({ key: r.id, value: draftView(r) }));
    out.news_drafts = (await s.list('news')).map((r) => ({ key: r.id, value: r.v }));
    const dev = async (k) => (await c.get('device', k))?.v;
    out.queued = Array.isArray(await dev(QKEY)) ? await dev(QKEY) : [];
    const claimed = new Set((await dev('claimed')) || []);
    out.receipts = ((await dev('receipts')) || []).filter((r) => !claimed.has(r.id));
    out.fed_receipts = ((await dev(FED_KEY)) || []).filter(okFed);
  } catch {}
  return out;
}
const draftView = (r) => { const { id, updatedAt, ...v } = r; return v; };
// The unsent work of these accounts as one file the user keeps (sign-out "Tải về"). Encrypted with the passphrase
// (@reika-ds/data exportEncrypted, per account). The device items that are not in the store ride along in the
// same encrypted export, so nothing is left in clear.
export async function exportPending(keys, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 8) throw new Error('Mật khẩu cho tệp tải về cần ít nhất 8 ký tự.');
  const accounts = [];
  for (const k of keys) {
    const d = await pendingData(k);
    const s = await secFor(k);
    await s.put('drafts', { id: EXTRA_ID, extras: { queued: d.queued, receipts: d.receipts, fed_receipts: d.fed_receipts } });
    await secAckLocal(s);
    let blob;
    try { blob = await s.exportEncrypted(passphrase); }
    finally { await s.delete('drafts', EXTRA_ID); await secAckLocal(s); }
    let bin = ''; for (const b of blob) bin += String.fromCharCode(b);
    accounts.push({ account: k, data: btoa(bin) });
  }
  const file = { kind: 'giapha-unsynced', v: 2, enc: '@reika-ds/data 0.5.0 exportEncrypted (PBKDF2-SHA-256, AES-GCM-256)', at: new Date().toISOString(), accounts };
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `giapha-chua-gui-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
// Restores an encrypted export (exportPending's file) into the signed-in account. The file names the account it was
// made for; a file of another account is refused. A wrong passphrase throws and changes nothing. The unsent changes and
// drafts go back into the account's store, the queued suggestions and receipts into the device data, and the news
// drafts and the federation receipts go back as well. Returns the counts restored.
export async function importEncrypted(file, passphrase) {
  if (!me.acct) throw new Error('Đăng nhập trước khi nhập tệp này.');
  if (typeof passphrase !== 'string' || !passphrase) throw new Error('Nhập mật khẩu của tệp.');
  let j = null; try { j = JSON.parse(await file.text()); } catch {}
  if (!j || j.kind !== 'giapha-unsynced' || !Array.isArray(j.accounts)) throw new Error('Không phải tệp đã tải về từ giapha.');
  const mine = j.accounts.find((a) => a && a.account === me.acct);
  if (!mine) throw new Error('Tệp này của tài khoản khác. Đăng nhập đúng tài khoản để nhập.');
  const blob = Uint8Array.from(atob(mine.data), (c) => c.charCodeAt(0));
  const payload = await decryptExport(blob, passphrase); // a wrong passphrase throws here, before anything is written
  if (payload?.format !== 'reika-data-export' || payload.store !== SEC_NAME) throw new Error('Tệp không đúng định dạng.');
  if (!db) db = await within(cacheFor(), 3000, 'secure open');
  const s = await secFor();
  const coll = payload.collections || {};
  const counts = { queued: 0, drafts: 0, receipts: 0, news: 0, fed: 0 };
  for (const r of coll.queue || []) { if (r && r.id && r.body) { await s.put('queue', { id: r.id, body: r.body }); counts.queued++; } }
  for (const r of coll.drafts || []) {
    if (!r || !r.id || r.id === EXTRA_ID) continue;
    const { id, updatedAt, ...v } = r; await s.put('drafts', { ...v, id }); counts.drafts++;
  }
  for (const r of coll.news || []) { if (r && r.id) { await s.put('news', { id: r.id, v: r.v }); counts.news++; } }
  await secAckLocal(s);
  const ex = (coll.drafts || []).find((r) => r && r.id === EXTRA_ID)?.extras || {};
  if (Array.isArray(ex.queued) && ex.queued.length) { await devPut(QKEY, [...((await devGet(QKEY)) || []), ...ex.queued]); queueCache = null; }
  counts.receipts = await importReceipts(ex.receipts || []);
  const have = await fedReceipts();
  const fresh = (ex.fed_receipts || []).filter(okFed).filter((x) => !have.some((h) => h.origin_id === x.origin_id && h.receipt === x.receipt));
  if (fresh.length) { await devPut(FED_KEY, [...have, ...fresh].slice(-100)); counts.fed = fresh.length; }
  status.pending = (await queueOps()).length;
  await refreshEvMirror(); emit();
  sync();
  return counts;
}
// Send what can be sent now (changes, queued suggestions, receipts to the account), then say what is still left.
export async function syncNow(key = me.acct) {
  await sync(); await flushQueue();
  if (me.email) await within(accountSync(), 8000, 'account sync').catch(() => {});
  return pendingFor(key);
}

// ---------- sign-out wipe (principles §4) ----------
// An account that leaves this device takes its data with it: its database, the service worker's cached non-shell
// responses, and its keys in localStorage and sessionStorage. A sign-out or an expiry with unsent work is held until
// the user sends it, downloads it or cancels (SignOutPending; the app's sheet asks); a remote revoke wipes at once.
const FED_LS = 'gp.fedsent';  // the old localStorage key of the federation receipts (moved once into the cache)
const GONE_KEY = 'gp_gone';   // an expired account whose unsent work the user chose to keep for now
const LS_PREFIXES = ['calurl:', 'tin-draft:'];   // old localStorage keys, removed with the account
export class SignOutPending extends Error {
  constructor(keys, pending) { super('Còn dữ liệu chưa gửi.'); this.keys = keys; this.pending = pending; }
}
const sumPending = (ps) => ps.reduce((t, p) => ({ outbox: t.outbox + p.outbox, queued: t.queued + p.queued, drafts: t.drafts + p.drafts, receipts: t.receipts + p.receipts }), { outbox: 0, queued: 0, drafts: 0, receipts: 0 });
// The service worker drops every cache entry that is not an app file; without one, this page drops the other caches.
async function clearDataCaches() {
  const sw = navigator.serviceWorker?.controller;
  if (sw) {
    const ch = new MessageChannel();
    const done = new Promise((ok) => { ch.port1.onmessage = ok; });
    sw.postMessage({ type: 'wipe-data' }, [ch.port2]);
    return within(done, 3000, 'cache wipe').catch((e) => console.warn(e.message));
  }
  try { for (const k of await caches.keys()) if (!k.startsWith('gp-')) await caches.delete(k); } catch {}
}
function dropKeys(key) {
  try {
    if (localStorage.getItem('gp_acct') === key) localStorage.removeItem('gp_acct');
    if ((lsJson('gp_me') || {}).acct === key) localStorage.removeItem('gp_me');   // boot fields only; the copy is in the cache
    for (const k of [FED_LS, ...lsKeys('gp_dev_' + key + '_'), ...LS_PREFIXES.flatMap(lsKeys)]) localStorage.removeItem(k);
    if (localStorage.getItem(GONE_KEY) === key) localStorage.removeItem(GONE_KEY);
  } catch {}
  try { sessionStorage.removeItem('gp_act_as'); sessionStorage.removeItem(REF_KEY); } catch {}
}
export async function wipeAccount(key) {
  if (!key) return; // never the signed-out database
  await secSignOut(key);
  if (key === me.acct) { db = null; dbAcct = null; }
  await within(new Promise((ok, bad) => {
    const r = indexedDB.deleteDatabase(acctDb(key));
    r.onsuccess = ok; r.onerror = () => bad(r.error);
    r.onblocked = () => console.warn('account data: waiting for other tabs to close it'); // their onversionchange closes it
  }), 5000, 'account wipe').catch((e) => console.warn('account data not deleted', e));
  await clearDataCaches();
  dropKeys(key);
}
// An account this device had open is not signed in here any more. Revoked (the server says so): wiped at once.
// Expired or signed out elsewhere: wiped unless it holds unsent work; then hooks.accountGone asks the user, and the
// key is kept (GONE_KEY) so the next start asks again. Returns true when the account is gone from this device.
async function goneCheck(key) {
  if (!key || key === me.acct) { try { if (localStorage.getItem(GONE_KEY) === key) localStorage.removeItem(GONE_KEY); } catch {} return false; }
  const r = await fetch('/api/accounts', { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) return false; // not known now: nothing is deleted on a guess
  accountList = await r.json();
  if ((accountList.items || []).some((a) => a.key === key)) return false; // still signed in here (another tab switched)
  if ((me.revoked || []).includes(key)) { await secRevoke(key); await wipeAccount(key); return true; }
  const p = await pendingFor(key);
  if (!hasPending(p)) { await wipeAccount(key); return true; }
  try { localStorage.setItem(GONE_KEY, key); } catch {}
  hooks.accountGone?.({ key, pending: p });
  return true;
}
// A 401 while sending: the session ended. The account is checked once (the user may have unsent work to keep).
let expiring = null;
function expired() {
  const key = me.acct; me = { ...me, role: 'guest', editor: null };
  if (!expiring) expiring = refreshMe().then(() => goneCheck(key)).catch(() => {}).finally(() => { expiring = null; });
}
const reqP = (r) => new Promise((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
function entries(d, store) {
  return new Promise((ok, bad) => {
    const out = []; const r = d.transaction(store).objectStore(store).openCursor();
    r.onsuccess = () => { const c = r.result; if (c) { out.push({ key: c.key, value: c.value }); c.continue(); } else ok(out); };
    r.onerror = () => bad(r.error);
  });
}
// Device data from before accounts (one shared database) goes to the first account that opens the app here, once:
// unsent changes and queued suggestions move (so they are sent once, by that account); drafts and preferences are copied.
async function adoptLegacy() {
  if (!me.acct || !db) return;
  const legacy = await within(idb(DB), 3000, 'legacy open');
  try {
    if (await reqP(legacy.transaction('device').objectStore('device').get('adopted'))) return;
    const dev = await entries(legacy, 'device');
    const ob = await reqP(legacy.transaction('outbox').objectStore('outbox').getAll());
    const s = await secFor();
    for (const e of dev) {
      if (e.key === 'adopted') continue;
      if (typeof e.key === 'string' && e.key.startsWith(DRAFT_PREFIX)) await s.put('drafts', { ...e.value, id: e.key.slice(DRAFT_PREFIX.length) });
      else await kvPut('device', String(e.key), e.value);
    }
    for (const o of ob) await s.put('queue', { id: o.op_id, body: o });
    await secAckLocal(s);
    await new Promise((ok, bad) => {
      const t = legacy.transaction(['outbox', 'device'], 'readwrite');
      t.objectStore('outbox').clear();
      t.objectStore('device').delete(QKEY);
      t.objectStore('device').put(me.acct, 'adopted');
      t.oncomplete = ok; t.onerror = () => bad(t.error);
    });
  } finally { legacy.close(); }
}

// Step-up: a REIKA (Customer ID) session's sensitive call is answered 401 {step_up, url}. The page goes to that sign-in
// once, and the key below remembers where to come back. handleStepUp(r) is true when the page is leaving (callers stop).
const STEP_UP_KEY = 'gp_step_up_return';
export async function handleStepUp(r) {
  if (r.status !== 401) return false;
  const j = await r.clone().json().catch(() => null);
  if (!j || !j.step_up || !j.url) return false;
  try { sessionStorage.setItem(STEP_UP_KEY, location.href); } catch { /* private window: no return, the sign-in still works */ }
  location.href = j.url;
  return true;
}
// On every load: the step-up return key is read once, cleared, and the page goes back there once.
export function resumeStepUp() {
  let back = null;
  try { back = sessionStorage.getItem(STEP_UP_KEY); sessionStorage.removeItem(STEP_UP_KEY); } catch { /* no storage */ }
  if (back && back !== location.href) location.replace(back);
}

// Members, join requests and invites (admin+ endpoints; the join request is for a signed-in Google user).
const jfetch = async (url, method = 'GET', body) => {
  const r = await fetch(url, { method, cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  if (await handleStepUp(r)) return new Promise(() => {}); // the page is leaving: no error toast
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Chưa làm được: ' + r.status);
  return j;
};
// Admin calls take the family they are about (default: the family on screen), so "Tất cả" can act on each family's rows.
const famQ = (f = curFam) => 'family=' + encodeURIComponent(idOf(f) || f);
export const listMembers = (f = curFam) => jfetch('/api/members?' + famQ(f));
export const joinRequest = (body) => jfetch('/api/join?' + famQ(), 'POST', { ...body, family: curFam });
export const cancelJoin = () => jfetch('/api/join/cancel?' + famQ(), 'POST', {});
export const approveMember = (id, body, f = curFam) => jfetch(`/api/members/${id}/approve?${famQ(f)}`, 'POST', body);
export const rejectMember = (id, f = curFam) => jfetch(`/api/members/${id}/reject?${famQ(f)}`, 'POST', {});
export const setMemberRole = (id, role, f = curFam) => jfetch(`/api/members/${id}/role?${famQ(f)}`, 'POST', { role });
export const removeMember = (id, f = curFam) => jfetch(`/api/members/${id}/remove?${famQ(f)}`, 'POST', {});
export const inviteMember = (email, role, f = curFam) => jfetch('/api/members/invite?' + famQ(f), 'POST', { email, role });
// Per-person invite links (server: /api/invites, invite-rules.js). The token is only in the link; the server never returns it again.
export const createInvite = (body, f = curFam) => jfetch('/api/invites?' + famQ(f), 'POST', body);
export const listInvites = (f = curFam) => jfetch('/api/invites?' + famQ(f));
export const revokeInvite = (id, f = curFam) => jfetch(`/api/invites/${Number(id)}/revoke?` + famQ(f), 'POST', {});
export const peekInvite = (token) => jfetch('/api/invites/peek', 'POST', { token });
export const redeemInvite = (token) => jfetch('/api/invites/redeem', 'POST', { token });

// Anonymous suggestions (no sign-in). Editors review them on the "Duyệt đóng góp" page.
// Returns {ok, id, receipt}: the caller keeps the receipt on this device (addReceipt).
// A read-only copy (F2): the copy's route signs the góp ý and sends it to the home; the result has fed: true and a message.
export async function suggest(body) {
  const fam = body.family || curFam;
  const copy = !!familyMeta(fam)?.read_only;
  const r = await retryOn428(() => fetch(copy ? '/api/fed/suggest' : '/api/suggest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family: curFam, ...body, pledged: pledgedFlag() }) }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không gửi được. Thử lại sau.');
  if (!copy) return j;
  saveFedReceipt(j.origin_id, j.receipt);
  return { ...j, fed: true, message: j.sent ? FED_SUGGEST_VI.sent : FED_SUGGEST_VI.queued };
}
export async function listSuggestions(status = 'pending', f = curFam) {
  const r = await fetch('/api/suggestions?status=' + encodeURIComponent(status) + '&' + famQ(f), { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không tải được danh sách.');
  return j;
}
export async function reviewSuggestion(id, action, reason = '') {
  const r = await fetch(`/api/suggestions/${id}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không xử lý được.');
  return j;
}
// Approve with per-field decisions: { <field>: 'proposed' | 'current' | { custom: value } }.
export async function approveSuggestion(id, fields) {
  const r = await fetch(`/api/suggestions/${id}/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không duyệt được.');
  return j;
}

// ---------- federation receipts (the góp ý this device sent from a read-only copy): device data in the cache ----------
const FED_KEY = 'fedsent';    // cache store, collection 'device'; the old localStorage key was FED_LS
const okFed = (x) => !!x && typeof x.origin_id === 'string' && typeof x.receipt === 'string';
export async function fedReceipts() { const l = await devGet(FED_KEY).catch(() => []); return Array.isArray(l) ? l.filter(okFed) : []; }
// Keeps the receipt of one send on this device (a sign-out exports or wipes it with the account).
export async function saveFedReceipt(originId, receipt) {
  try { await devPut(FED_KEY, [...(await fedReceipts()), { origin_id: originId, receipt }].slice(-100)); } catch { /* not kept */ }
}

// ---------- news drafts (the news editor's unsaved form, per family and post): the sign-out store ----------
// key = the editor's draft key (tin-draft:<fam>:<post id or new>); value = the form's fields.
export async function newsDraftGet(key) { const r = await (await secFor()).get('news', key); return r ? r.v : null; }
export async function newsDraftSave(key, v) { const s = await secFor(); await s.put('news', { id: key, v }); await secAckLocal(s); }
export async function newsDraftDelete(key) { const s = await secFor(); await s.delete('news', key); await secAckLocal(s); }

// ---------- drafts (this device only; bounded, never block the page) and queued suggestions (sent when online) ----------
const DRAFT_TTL = 30 * 24 * 3600 * 1000; // a draft expires 30 days after its last save
const DRAFT_PREFIX = 'draft:';
const QKEY = 'sugq';
const soft = (p, what) => within(p, 3000, what).catch((e) => { console.warn(what + ' failed', e); return undefined; });
// key = family|mode|person (or new) ; value = {mode, personId, patchId, changed, base, over, saved}
export async function draftSave(key, obj) { await soft(draftPut(key, { ...obj, saved: Date.now() }), 'draft save'); }
export async function draftDelete(key) { await soft(draftDel(key), 'draft delete'); }
export async function draftGet(key) {
  const v = await soft(draftRead(key), 'draft read');
  if (!v) return null;
  if (!(Date.now() - v.saved <= DRAFT_TTL)) { await draftDelete(key); return null; }
  return v;
}
// Drafts of one family, newest first. Expired drafts are removed on the way.
export async function draftList(fam) {
  const keys = (await soft(draftKeys(), 'draft list')) || [];
  const out = [];
  for (const k of keys) {
    if (typeof k !== 'string' || !k.startsWith(fam + '|')) continue;
    const v = await draftGet(k);
    if (v) out.push({ key: k, ...v });
  }
  return out.sort((a, b) => b.saved - a.saved);
}

let queueCache = null;
async function queueLoad() { if (!queueCache) queueCache = (await soft(devGet(QKEY), 'queue read')) || []; return queueCache; }
export const queueItems = async () => (await queueLoad()).slice();
// item: {type: 'suggest' | 'update', fam, body | id + changes + note, label}. Kept on the device until the server takes it.
export async function queueAdd(item) {
  await queueLoad();
  queueCache = [...queueCache, { ...item, qid: crypto.randomUUID(), created: Date.now() }];
  await soft(devPut(QKEY, queueCache), 'queue save');
  emit();
}
let flushing = null;
// Sends the queue in order. A network failure stops the run (kept for next time); a server refusal drops that item.
// A suggestion's receipt is stored before its item leaves the queue. Returns {sent, refused}.
export function flushQueue() {
  if (!flushing) flushing = doFlush().finally(() => { flushing = null; });
  return flushing;
}
async function doFlush() {
  const out = { sent: 0, refused: 0 };
  if (navigator.onLine === false) return out;
  await queueLoad();
  for (const it of [...queueCache]) {
    try {
      if (it.type === 'suggest') {
        const r = await fetch('/api/suggest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family: it.fam, ...it.body, pledged: pledgedFlag() }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'refused');
        addReceipt(j.id, j.receipt);
      } else {
        await updateSuggestion(it.id, { changes: it.changes, note: it.note, reason: it.reason });
      }
      out.sent++;
    } catch (e) {
      if (e instanceof TypeError) break; // still offline: keep the rest
      out.refused++;
    }
    queueCache = queueCache.filter((x) => x.qid !== it.qid);
    await soft(devPut(QKEY, queueCache), 'queue save');
    emit();
  }
  if (out.sent || out.refused) hooks.queueFlushed?.(out);
  return out;
}
// App hooks: queueFlushed is told how many queued items were sent (for a toast); accountGone({key, pending}) asks the
// user about the unsent work of an account whose session ended (goneCheck).
export const hooks = { queueFlushed: null, evSynced: null, accountGone: null };

// Life events written offline: outbox ops with `ev` ({method, url, body} sent as is; body.op_id makes a retry safe)
// and `show` ({kind, act, id, item}: what the timeline draws until the server has it). Mirrored in memory for drawing.
let evMirror = [];
async function refreshEvMirror() { evMirror = db ? (await queueOps()).filter((o) => o.ev).sort((a, b) => a.ts - b.ts) : []; }
export const pendingEvs = (fam, personId) => evMirror.filter((o) => (o.family || DEFAULT_FAM) === fam && o.person_id === personId);
export const hasOutbox = () => !!db;
// A person's life events as last read online (per family and person): the timeline draws from it when offline.
export const evCacheSet = (fam, pid, v) => soft(devPut(`evc:${fam}|${pid}`, { items: v.items || [], stories: v.stories || [], hidden: !!v.hidden, role: v.role, at: Date.now() }), 'events cache save');
export const evCacheGet = (fam, pid) => soft(devGet(`evc:${fam}|${pid}`), 'events cache read');
// Keeps one life-event write on the device until the server takes it (the caller has seen a network failure).
export async function queueEv(op) {
  if (!db) throw new Error('Không lưu được trên máy này.');
  await queuePut({ ...op, ts: op.ts || Date.now() });
  status.pending++; await refreshEvMirror(); emit();
  pollReset(); sync();
}
// One queued life-event write: sent as is. Refusals drop it (with a message); network failures keep it for later.
async function pushEv(o) {
  const r = await fetch(o.ev.url, { method: o.ev.method, headers: { 'content-type': 'application/json' }, cache: 'no-store', body: JSON.stringify(o.ev.body) });
  if (r.status === 401) { expired(); throw new Error('Phiên đăng nhập hết hạn. Đăng nhập lại để gửi các sự kiện đã lưu trên máy.'); }
  if (r.status >= 500 || r.status === 429) throw new Error('HTTP ' + r.status);
  if (!r.ok) { const j = await r.json().catch(() => ({})); rejectedMsg = `Một sự kiện đã lưu trên máy bị máy chủ từ chối (${j.error || r.status}).`; }
  await ackQueue([o.op_id]);
  changeTick++;
  await refreshEvMirror(); emit();
  hooks.evSynced?.(o.family || DEFAULT_FAM, o.person_id);
}
