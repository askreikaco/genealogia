// Federation F1b: the subscriber side. A server follows a tree that lives on another server (its home) and keeps either
// a read-only copy ('mirror') or only the followed cursor ('follow', no photos). Both are a local read-only family
// (families.read_only, remote_home); migrations/050 has the tables and the write guard.
//
// Pure parts (no database, no network) are exported first: parseAddress, guardUrl's rules, backoffMs, orderItems, checkItem.
// IO parts: safeFetch (SSRF guard, timeouts, size caps), fetchWellKnown, fetchFeedPage, applyPage (one transaction, sets
// gp.fed_apply so the guard lets the copy's own sync write), syncFollow, syncDue.
// The SSRF guard: https only; in NODE_ENV=test http is allowed and private addresses are not refused (tests run on
// 127.0.0.1). Otherwise every address the name resolves to must be public. Redirects are refused (no hop to a new host).
'use strict';
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const SIG = require('./fed-sign');

const READ_ONLY_MSG = 'Bản sao chỉ để xem; góp ý gửi về cây gốc.';
// A copy has no claims, links or managers of its own: they belong to the home tree (F1c opens claims only after the home is
// unreachable for 90 days). The message for every claim and link entry of a copy.
const COPY_CLAIM_MSG = 'Đây là bản sao; quản lý thuộc về cây gốc.';
const copyBlock = (f) => (f && f.read_only ? COPY_CLAIM_MSG : null);
const MAX_PAGE_BYTES = 5 * 1024 * 1024;   // one feed page
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;  // one photo
const MAX_PHOTOS_PER_PAGE = 60;
const TIMEOUT_MS = 15000;
const PAGE_LIMIT = 100;
const MAX_PAGES_PER_SYNC = 50;
const SLUG_RE = /^[a-z0-9-]{1,60}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isTest = () => process.env.NODE_ENV === 'test';

class FedError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---------- addresses ----------
// Accepted: "@slug@host" (the host's well-known lists the tree), "https://host/<slug>[/...]" or "https://host/#/<slug>/...",
// "https://host/fed/families/<uid>/feed". Returns { origin, slug } or { origin, uid }; throws FedError(400).
function parseAddress(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 300) throw new FedError(400, 'Cần địa chỉ cây: @ten@máy-chủ hoặc https://… (tối đa 300 ký tự).');
  const at = /^@([a-z0-9-]{1,60})@([a-z0-9.-]{1,253}(?::\d{1,5})?)$/i.exec(s);
  if (at) {
    const scheme = isTest() ? 'http' : 'https';
    return { origin: `${scheme}://${at[2].toLowerCase()}`, slug: at[1].toLowerCase() };
  }
  let u; try { u = new URL(s); } catch { throw new FedError(400, 'Địa chỉ không hợp lệ.'); }
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && isTest())) || u.username || u.password) throw new FedError(400, 'Chỉ nhận địa chỉ https.');
  const origin = `${u.protocol}//${u.host}`;
  const feed = /^\/fed\/families\/([0-9a-f-]{36})\/feed\/?$/i.exec(u.pathname);
  if (feed) {
    if (!UUID_RE.test(feed[1])) throw new FedError(400, 'Địa chỉ không hợp lệ.');
    return { origin, uid: feed[1].toLowerCase() };
  }
  const hashPath = u.hash.replace(/^#\/?/, '');
  const seg = (u.pathname.split('/').filter(Boolean)[0]) || hashPath.split('/').filter(Boolean)[0] || '';
  if (!SLUG_RE.test(seg)) throw new FedError(400, 'Không thấy tên dòng họ trong địa chỉ.');
  return { origin, slug: seg };
}

// ---------- SSRF guard ----------
const BLOCKED = new net.BlockList();
for (const [net_, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) BLOCKED.addSubnet(net_, bits, 'ipv4');
for (const [net_, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) BLOCKED.addSubnet(net_, bits, 'ipv6');
function isBlockedIp(ip) {
  const v = net.isIP(ip);
  if (!v) return true;
  if (v === 6 && /^::ffff:/i.test(ip)) return isBlockedIp(ip.slice(7));
  return BLOCKED.check(ip, v === 4 ? 'ipv4' : 'ipv6');
}
// Throws FedError(400/403) when the URL may not be fetched. ipCheck: false only for pure unit tests of the other rules.
async function guardUrl(raw, { testMode = isTest(), resolve = dns.lookup } = {}) {
  let u; try { u = new URL(String(raw)); } catch { throw new FedError(400, 'Địa chỉ không hợp lệ.'); }
  if (u.username || u.password) throw new FedError(403, 'Địa chỉ có tên đăng nhập bị từ chối.');
  if (u.protocol === 'http:' && testMode) return u;
  if (u.protocol !== 'https:') throw new FedError(403, 'Chỉ nhận địa chỉ https.');
  if (testMode) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) { if (isBlockedIp(host)) throw new FedError(403, 'Địa chỉ nội bộ bị từ chối.'); return u; }
  let addrs;
  try { addrs = await resolve(host, { all: true }); } catch { throw new FedError(502, 'Không tìm thấy máy chủ đó.'); }
  if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) throw new FedError(403, 'Địa chỉ nội bộ bị từ chối.');
  return u;
}

// GET with: guard, timeout, no redirects, a size cap on the body. Returns { status, headers, buf }.
// returnRedirect: a 3xx is returned (empty buf) for the caller to decide, instead of thrown.
async function safeFetch(raw, { accept = 'application/json', maxBytes = MAX_PAGE_BYTES, extraHeaders = {}, returnRedirect = false } = {}) {
  const u = await guardUrl(raw);
  let r;
  try {
    r = await fetch(u.href, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept, 'user-agent': 'giapha-federation', ...extraHeaders } });
  } catch { throw new FedError(502, 'Không kết nối được máy chủ đó.'); }
  if (r.status >= 300 && r.status < 400) {
    if (returnRedirect) return { status: r.status, headers: r.headers, buf: Buffer.alloc(0) };
    throw new FedError(502, 'Máy chủ đó chuyển hướng; không theo.');
  }
  const len = Number(r.headers.get('content-length') || 0);
  if (len > maxBytes) throw new FedError(502, 'Dữ liệu quá lớn.');
  const reader = r.body?.getReader();
  const chunks = []; let total = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { await reader.cancel().catch(() => {}); throw new FedError(502, 'Dữ liệu quá lớn.'); }
      chunks.push(Buffer.from(value));
    }
  }
  return { status: r.status, headers: r.headers, buf: Buffer.concat(chunks) };
}

// ---------- well-known and feed ----------
// Discovery: the well-known document, or the same document at /fed/server when the host's proxy answers .well-known with 404
// (federation-routes.js serves both). Only a 404 or a non-JSON answer moves on to the next path; anything else is final.
// Both paths go through safeFetch (SSRF guard, timeout, size cap, no redirects).
const DISCOVERY_PATHS = ['/.well-known/giapha', '/fed/server'];
async function fetchDiscovery(origin) {
  for (const p of DISCOVERY_PATHS) {
    const r = await safeFetch(`${origin}${p}`);
    if (r.status === 404) continue;
    if (r.status !== 200) throw new FedError(502, 'Máy chủ đó không phải Gia Phả hoặc đang lỗi.');
    let j; try { j = JSON.parse(r.buf.toString('utf8')); } catch { continue; }
    if (j && typeof j === 'object') return j;
  }
  throw new FedError(502, 'Máy chủ đó không có mục khám phá (/.well-known/giapha hoặc /fed/server).');
}
async function fetchWellKnown(origin) {
  const j = await fetchDiscovery(origin);
  if (j.software !== 'genealogia' || typeof j.public_key !== 'string' || typeof j.server_url !== 'string') throw new FedError(502, 'Máy chủ đó trả lời không đúng.');
  // The home names itself (server_url) and must be the address we asked: its feed key id is that name.
  if (j.server_url.replace(/\/+$/, '') !== origin) throw new FedError(502, 'Máy chủ đó khai một địa chỉ khác với địa chỉ bạn nhập.');
  return { home: origin, public_key: j.public_key, families: Array.isArray(j.families) ? j.families : [], inbox: !!j.inbox };
}

// Reads one feed page and verifies its signature with the home's key. Returns { family, items, next }. Throws on any doubt.
async function fetchFeedPage({ home, uid, since, publicKey }) {
  const r = await safeFetch(`${home}/fed/families/${uid}/feed?since=${encodeURIComponent(String(since))}&limit=${PAGE_LIMIT}`, { maxBytes: MAX_PAGE_BYTES });
  if (r.status === 404) throw new FedError(404, 'Dòng họ này không còn công khai để theo dõi.');
  if (r.status !== 200) throw new FedError(502, 'Máy chủ đó không gửi được dữ liệu.');
  const header = r.headers.get(SIG.HEADER) || '';
  if (!SIG.verify(r.buf, header, publicKey, SIG.keyIdFor(home))) throw new FedError(502, 'Chữ ký dữ liệu không đúng; không nhận.');
  let page; try { page = JSON.parse(r.buf.toString('utf8')); } catch { throw new FedError(502, 'Dữ liệu không đúng.'); }
  if (!page || typeof page !== 'object' || !Array.isArray(page.items)) throw new FedError(502, 'Dữ liệu không đúng.');
  return { family: page.family || {}, items: page.items, next: page.next ?? null };
}

// ---------- backoff ----------
// Hourly sync: a failing copy waits 1 h, 2 h, 4 h ... after each failure, at most 24 h.
function backoffMs(failCount) {
  if (!(failCount > 0)) return 0;
  return Math.min(3600e3 * 2 ** (failCount - 1), 24 * 3600e3);
}
function isDue(row, now = Date.now()) {
  if (!(row.fail_count > 0)) return true;
  return new Date(row.last_fail_at).getTime() + backoffMs(row.fail_count) <= now;
}

// ---------- pure item checks and order ----------
const KIND_ORDER = { source: 0, person: 1, event: 2, story: 2, relation: 3 };
const TOMB_OK = new Set(['person', 'event', 'story', 'source']);
// Returns null when the item is usable, else a short reason (the item is skipped, the page goes on).
function checkItem(it) {
  if (!it || typeof it !== 'object') return 'item';
  if (it.kind === 'relation') return UUID_RE.test(String(it.uid)) && Array.isArray(it.links) ? null : 'relation';
  if (it.deleted) return TOMB_OK.has(it.kind) && (it.kind === 'person' ? UUID_RE.test(String(it.uid)) : typeof it.id === 'string') ? null : 'tombstone';
  if (it.kind === 'person') return UUID_RE.test(String(it.uid)) && it.data && typeof it.data === 'object' ? null : 'person';
  if (it.kind === 'event' || it.kind === 'story') return typeof it.id === 'string' && it.id.length <= 80 && UUID_RE.test(String(it.person_uid)) ? null : it.kind;
  if (it.kind === 'source') return typeof it.id === 'string' && it.id.length <= 80 ? null : 'source';
  return 'kind';
}
// Items in the order they can be written: sources, people (and their deletions), then events and stories, then links.
function orderItems(items) {
  return items.map((it, i) => ({ it, i })).filter(({ it }) => !checkItem(it))
    .sort((a, b) => (KIND_ORDER[a.it.kind] - KIND_ORDER[b.it.kind]) || a.i - b.i).map(({ it }) => it);
}

// ---------- media (mirror only) ----------
// data.photo of a person is "/api/photos/<id>" on the home. Fetch the bytes (image/*, 5 MB), return Map(remoteId -> {mime, bytes}).
const PHOTO_PATH = /^\/api\/photos\/([a-f0-9]{8,64})$/;
async function fetchPhotos(home, items) {
  const out = new Map();
  const ids = [...new Set(items.filter((i) => i.kind === 'person' && !i.deleted && typeof i.data?.photo === 'string')
    .map((i) => PHOTO_PATH.exec(i.data.photo)?.[1]).filter(Boolean))].slice(0, MAX_PHOTOS_PER_PAGE);
  for (const id of ids) {
    try {
      let r = await safeFetch(`${home}/api/photos/${id}`, { accept: 'image/*', maxBytes: MAX_PHOTO_BYTES, returnRedirect: true });
      // a home with a media store answers 302 to its public CDN URL: follow that one https hop (same guard and cap)
      const loc = r.headers.get('location');
      if ((r.status === 302 || r.status === 301) && loc && /^https:\/\//i.test(loc)) r = await safeFetch(loc, { accept: 'image/*', maxBytes: MAX_PHOTO_BYTES });
      const mime = String(r.headers.get('content-type') || '').split(';')[0].trim();
      if (r.status === 200 && /^image\//.test(mime) && r.buf.length > 0) out.set(id, { mime, bytes: r.buf });
    } catch { /* a missing photo is left out, the person is still copied */ }
  }
  return out;
}

// ---------- the writer ----------
const rnd = (n) => crypto.randomBytes(n).toString('hex');
async function mapped(c, fam, kind, remote) {
  const { rows } = await c.query('select local_id from fed_map where family_id = $1 and kind = $2 and remote_id = $3', [fam, kind, remote]);
  return rows[0]?.local_id ?? null;
}
async function setMap(c, fam, kind, remote, local) {
  await c.query('insert into fed_map (family_id, kind, remote_id, local_id) values ($1,$2,$3,$4) on conflict (family_id, kind, remote_id) do update set local_id = excluded.local_id', [fam, kind, remote, local]);
}
const newLocalId = (kind) => ({ person: 'N', event: 'E', story: 'S', source: 'D' })[kind] + rnd(6);

// Applies one page to the local copy in one transaction, then moves the cursor. Idempotent: the same page twice is a no-op.
// copy: { id (local family id), home (origin), host, mode, followId }. media: Map from fetchPhotos (mirror only).
async function applyPage(pool, copy, page, media = new Map(), now = new Date()) {
  const c = await pool.connect();
  const by = `fed:${copy.host}`;
  try {
    await c.query('begin');
    await c.query("select set_config('gp.fed_apply', 'on', true)");
    const fam = copy.id;
    if (page.family?.name) await c.query('update families set name = $2 where id = $1', [fam, String(page.family.name).slice(0, 80)]);
    let skipped = 0;
    for (const it of orderItems(page.items)) {
      if (it.kind === 'source') {
        if (it.deleted) {
          const l = await mapped(c, fam, 'source', it.id);
          if (l) await c.query('update sources set deleted_at = now() where id = $1 and family_id = $2', [l, fam]);
          continue;
        }
        let l = await mapped(c, fam, 'source', it.id) || newLocalId('source');
        await c.query(`insert into sources (id, family_id, title, kind, author, year, url, note, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
          on conflict (id) do update set title = excluded.title, kind = excluded.kind, author = excluded.author, year = excluded.year, url = excluded.url, note = excluded.note, deleted_at = null, updated_at = now()`,
        [l, fam, String(it.title || 'Nguồn').slice(0, 300), ['gia_pha', 'bia_mo', 'giay_to', 'loi_ke', 'web', 'khac'].includes(it.source_kind) ? it.source_kind : 'khac',
          it.author ?? null, Number.isInteger(it.year) && it.year >= 0 && it.year <= 9999 ? it.year : null, it.url ?? null, it.note ?? null, by]);
        await setMap(c, fam, 'source', it.id, l);
      } else if (it.kind === 'person') {
        if (it.deleted) {
          const l = await mapped(c, fam, 'person', it.uid);
          if (!l) continue;
          await c.query('delete from parent_child where family_id = $1 and (parent_id = $2 or child_id = $2)', [fam, l]);
          await c.query('delete from couple where family_id = $1 and (a_id = $2 or b_id = $2)', [fam, l]);
          await c.query('update events set alt_of = null where family_id = $1 and alt_of in (select id from events where family_id = $1 and person_id = $2)', [fam, l]);
          await c.query('delete from events where family_id = $1 and person_id = $2', [fam, l]);
          await c.query('delete from stories where family_id = $1 and person_id = $2', [fam, l]);
          await c.query("update persons set deleted = true, data = '{}'::jsonb, updated_at = now() where id = $1 and family_id = $2", [l, fam]);
          continue;
        }
        const l = await mapped(c, fam, 'person', it.uid) || newLocalId('person');
        const data = { ...it.data };
        delete data.photo;
        if (typeof it.data.photo === 'string' && copy.mode === 'mirror') {
          const id = PHOTO_PATH.exec(it.data.photo)?.[1];
          const ph = id && media.get(id);
          if (ph) {
            const nid = rnd(12);
            await c.query('insert into photos (id, mime, bytes, by_user) values ($1,$2,$3,$4) on conflict (id) do nothing', [nid, ph.mime, ph.bytes, by]);
            data.photo = `/api/photos/${nid}`;
          }
        }
        await c.query(`insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4)
          on conflict (id) do update set data = excluded.data, deleted = false, updated_at = now()`, [l, fam, data, by]);
        await setMap(c, fam, 'person', it.uid, l);
      } else if (it.kind === 'event') {
        if (it.deleted) {
          const l = await mapped(c, fam, 'event', it.id);
          if (!l) continue;
          await c.query('update events set alt_of = null where family_id = $1 and alt_of = $2', [fam, l]);
          await c.query('delete from events where id = $1 and family_id = $2', [l, fam]);
          await c.query('delete from fed_map where family_id = $1 and kind = $2 and remote_id = $3', [fam, 'event', it.id]);
          continue;
        }
        const pl = await mapped(c, fam, 'person', it.person_uid);
        if (!pl) { skipped++; continue; }
        const l = await mapped(c, fam, 'event', it.id) || newLocalId('event');
        const people = []; for (const u of Array.isArray(it.people) ? it.people : []) { const x = await mapped(c, fam, 'person', u); if (x) people.push(x); }
        const sources = [];
        for (const s of Array.isArray(it.sources) ? it.sources : []) {
          const x = s && typeof s === 'object' && s.source_id ? { ...s, source_id: await mapped(c, fam, 'source', s.source_id) } : s;
          if (x && typeof x === 'object' && x.source_id === null) { delete x.source_id; }
          sources.push(x);
        }
        const alt = it.alt_of ? await mapped(c, fam, 'event', it.alt_of) : null;
        await c.query(`insert into events (id, family_id, person_id, type, title, date_text, date_kind, date_from, date_to, lunar, place, place_new, description, people, sources, is_preferred, alt_of, created_by, date_cal)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
          on conflict (id) do update set person_id = excluded.person_id, type = excluded.type, title = excluded.title, date_text = excluded.date_text, date_kind = excluded.date_kind,
            date_from = excluded.date_from, date_to = excluded.date_to, lunar = excluded.lunar, place = excluded.place, place_new = excluded.place_new, description = excluded.description,
            people = excluded.people, sources = excluded.sources, is_preferred = excluded.is_preferred, alt_of = excluded.alt_of, date_cal = excluded.date_cal, updated_at = now()`,
        [l, fam, pl, it.type, it.title ?? '', it.date_text ?? null, it.date_kind ?? null, it.date_from ?? null, it.date_to ?? null, it.lunar ?? null,
          it.place ?? null, it.place_new ?? null, it.description ?? null, JSON.stringify(people), JSON.stringify(sources), it.is_preferred !== false, alt, by, it.date_cal ?? null]);
        await setMap(c, fam, 'event', it.id, l);
      } else if (it.kind === 'story') {
        if (it.deleted) {
          const l = await mapped(c, fam, 'story', it.id);
          if (l) await c.query('delete from stories where id = $1 and family_id = $2', [l, fam]);
          await c.query('delete from fed_map where family_id = $1 and kind = $2 and remote_id = $3', [fam, 'story', it.id]);
          continue;
        }
        const pl = await mapped(c, fam, 'person', it.person_uid);
        if (!pl) { skipped++; continue; }
        const l = await mapped(c, fam, 'story', it.id) || newLocalId('story');
        const people = []; for (const u of Array.isArray(it.people) ? it.people : []) { const x = await mapped(c, fam, 'person', u); if (x) people.push(x); }
        await c.query(`insert into stories (id, family_id, person_id, kind, title, body, people, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
          on conflict (id) do update set person_id = excluded.person_id, kind = excluded.kind, title = excluded.title, body = excluded.body, people = excluded.people, updated_at = now()`,
        [l, fam, pl, it.story_kind === 'tom_tat' ? 'tom_tat' : 'chuyen', it.title ?? '', it.body ?? '', JSON.stringify(people), by]);
        await setMap(c, fam, 'story', it.id, l);
      }
    }
    // links: a relation item replaces the links of its person (both sides agree, so the order of items does not matter)
    for (const it of page.items.filter((x) => x && x.kind === 'relation' && !checkItem(x))) {
      const p = await mapped(c, fam, 'person', it.uid);
      if (!p) continue;
      await c.query('delete from parent_child where family_id = $1 and (parent_id = $2 or child_id = $2)', [fam, p]);
      await c.query('delete from couple where family_id = $1 and (a_id = $2 or b_id = $2)', [fam, p]);
      for (const k of it.links) {
        if (k?.type === 'parent_child') {
          const a = await mapped(c, fam, 'person', k.parent), b = await mapped(c, fam, 'person', k.child);
          if (a && b && a !== b) await c.query(`insert into parent_child (family_id, parent_id, child_id, kind, birth_order, private, created_by)
            values ($1,$2,$3,$4,$5,false,$6) on conflict do nothing`, [fam, a, b, ['ruot', 'nuoi', 'ke', 'khac'].includes(k.kind) ? k.kind : 'ruot', Number.isInteger(k.birth_order) ? k.birth_order : null, by]);
        } else if (k?.type === 'couple') {
          const a = await mapped(c, fam, 'person', k.a), b = await mapped(c, fam, 'person', k.b);
          if (a && b && a !== b) await c.query(`insert into couple (family_id, a_id, b_id, kind, order_a, order_b, start_year, end_year, private, created_by)
            values ($1,$2,$3,$4,$5,$6,$7,$8,false,$9) on conflict do nothing`, [fam, a, b, ['cuoi', 'vo_le', 'ban_doi', 'ly_hon', 'goa', 'khac'].includes(k.kind) ? k.kind : 'cuoi',
            Number.isInteger(k.order_a) ? k.order_a : null, Number.isInteger(k.order_b) ? k.order_b : null,
            Number.isInteger(k.start_year) ? k.start_year : null, Number.isInteger(k.end_year) ? k.end_year : null, by]);
        }
      }
    }
    await c.query("update remote_follows set last_ok_at = $2, last_fail_at = null, fail_count = 0 where id = $1", [copy.followId, now]);
    if (page.next !== null && page.next !== undefined) await c.query('update remote_follows set cursor = $2 where id = $1', [copy.followId, String(page.next)]);
    await c.query('commit');
    return { skipped };
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally { c.release(); }
}

// Reads the home's pages from the cursor to the end (or MAX_PAGES_PER_SYNC) and applies each. Throws on failure.
async function syncFollow(pool, row, { now = new Date() } = {}) {
  // F1c: a community-held copy (orphaned) whose home answers again goes back to the home's state (fed-grace.js homeBack).
  const orphan = (await pool.query('select orphaned_at from families where id = $1', [row.local_family_id])).rows[0];
  if (orphan?.orphaned_at) return require('./fed-grace').homeBack(pool, row, { now });
  const home = row.home_url;
  const copy = { id: row.local_family_id, home, host: new URL(home).host, mode: row.mode, followId: row.id };
  let cursor = row.cursor; let pages = 0; let items = 0;
  for (;;) {
    const page = await fetchFeedPage({ home, uid: row.family_uid, since: cursor, publicKey: row.home_key });
    const media = row.mode === 'mirror' ? await fetchPhotos(home, page.items) : new Map();
    await applyPage(pool, copy, page, media, now);
    pages++; items += page.items.length;
    if (page.next === null || page.next === undefined) break;
    cursor = String(page.next);
    if (pages >= MAX_PAGES_PER_SYNC) break;
  }
  return { pages, items };
}

// The hourly run: every copy whose backoff is over. Failures are counted, never thrown to the caller.
async function syncDue(pool, { now = Date.now(), force = false } = {}) {
  const { rows } = await pool.query('select * from remote_follows order by id');
  const out = { due: 0, ok: 0, failed: 0 };
  for (const row of rows) {
    if (!force && !isDue(row, now)) continue;
    out.due++;
    try { await syncFollow(pool, row); out.ok++; }
    catch (e) {
      out.failed++;
      await pool.query('update remote_follows set fail_count = fail_count + 1, last_fail_at = now() where id = $1', [row.id]).catch(() => {});
      console.error('federation sync failed:', e.message);
    }
  }
  return out;
}

module.exports = {
  READ_ONLY_MSG, COPY_CLAIM_MSG, copyBlock, FedError, parseAddress, guardUrl, isBlockedIp, safeFetch, fetchDiscovery, DISCOVERY_PATHS, fetchWellKnown, fetchFeedPage,
  backoffMs, isDue, checkItem, orderItems, fetchPhotos, applyPage, syncFollow, syncDue, MAX_PAGE_BYTES, MAX_PHOTO_BYTES,
};
