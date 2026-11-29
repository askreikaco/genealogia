// Federation F1c: the 90-day grace. A copy whose home has not answered for FED_GRACE_DAYS (default 90; the time since the
// last successful sync, or since the follow when there was none) is ORPHANED: families.orphaned_at is set and the copy is
// community-held. Tree and profile claims are open to anyone with evidence (the community engine: notice, objection,
// vote, trial; claim-rules.js). A granted claim makes the copy editable (read_only = false; orphaned_at stays) and sync
// keeps polling the home.
// When the home answers again (a successful sync, see homeBack): the local changes made since orphaned_at go to the home's
// inbox as góp ý (author "<copy host> (bản sao)"; a refused one stays in fed_outbox as rejected, with the home's reason),
// the copy is read-only again and resynced from the home, open claims are withdrawn (rule home_returned), and its managers
// get a notice. A copy that was never claimed just un-orphans.
// Every function takes its clock (nowMs / now) so tests can run the 90 days at once. Writes to read_only and orphaned_at
// run with gp.fed_apply (migrations/050 guard). Pure parts: graceDays, isOrphanDue, claimBlock.
'use strict';
const crypto = require('crypto');
const core = require('./core');
const { LEGACY } = require('./relations');
const R = require('./fed-remote');
const FI = require('./fed-inbox');

const DAY = 86400e3;
const DEFAULT_GRACE_DAYS = 90;
const MAX_PAGES = 500;                       // a whole tree read at once on return (fed-remote pages are 100 rows)
const HOME_BACK_NOTICE = 'Cây gốc đã hoạt động lại; thay đổi của bạn đã được gửi về dưới dạng góp ý.';
const CLAIM_WITHDRAWN_NOTICE = 'Cây gốc đã hoạt động lại; đơn nhận quản lý của bạn đã được rút.';
const CLAIM_WITHDRAWN_RULE = 'home_returned';
const EV_FIELDS = ['type', 'title', 'date_text', 'date_kind', 'date_from', 'date_to', 'lunar', 'place', 'place_new', 'description', 'is_preferred'];
const EV_TEXT = new Set(['type', 'title', 'date_text', 'lunar', 'place', 'place_new', 'description']);
const STORY_FIELDS = ['title', 'body', 'kind'];

// ---------- pure ----------
// FED_GRACE_DAYS: a positive number of days; anything else is the default (90).
function graceDays(env = process.env) {
  const v = Number(env.FED_GRACE_DAYS);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_GRACE_DAYS;
}
const graceMs = (env) => graceDays(env) * DAY;
// The home has been silent for the whole grace period (downSinceMs: the last successful sync, or the follow, in ms).
const isOrphanDue = (downSinceMs, nowMs, graceMs_) => downSinceMs != null && nowMs - downSinceMs >= graceMs_;
// Why a copy takes no tree or profile claim, or null. A community-held (orphaned) copy takes them; any other copy takes none.
// (A copy that is not orphaned keeps the F1b refusal, COPY_CLAIM_MSG, for its tree and profile claims.)
const claimBlock = (f) => (f && f.orphaned_at ? null : R.copyBlock(f));
const isEmpty = (v) => v === null || v === undefined || v === '';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const stripLegacy = (d) => { const o = { ...d }; for (const k of LEGACY) delete o[k]; return o; };
// What a subscriber may see of a person's data: the same public view as the feed (no contacts, no private fields).
const publicPerson = (data) => stripLegacy(core.publicView(data || {}, { living: 'private' }));
// Deterministic message id: a resend of the same change is a no-op at the home ('duplicate').
const detId = (famId, kind, ref, changes) => 'ret-' + crypto.createHash('sha256').update(JSON.stringify([famId, kind, ref, changes])).digest('hex').slice(0, 32);
// What the home cannot take from a copy (no inbox kind yet): recorded in fed_outbox as 'not_sent' with this reason (F1c, migration 058).
const NOT_SENT = {
  source: 'Nguồn chưa gửi qua máy chủ khác.',
  person_delete: 'Xóa người chưa gửi qua máy chủ khác.',
  relation: 'Quan hệ chưa gửi qua máy chủ khác.',
  photo: 'Ảnh chưa gửi qua máy chủ khác.',
};
const notSentOrigin = (famId, kind, ref) => 'ns-' + crypto.createHash('sha256').update(JSON.stringify([famId, kind, ref])).digest('hex').slice(0, 32);
// The managers' notice for the items recorded as not sent (pure): at most 10 named, the rest counted.
function notSentNoticeBody(items) {
  const shown = items.slice(0, 10).map((i) => i.summary).join('; ');
  const more = items.length > 10 ? ` và ${items.length - 10} mục khác` : '';
  return `Cây gốc đã hoạt động lại. ${items.length} thay đổi chưa gửi về cây gốc, chỉ còn ở bản sao: ${shown}${more}.`;
}

// Changed keys of a person's public view against the home's data (null when none). A removed value is not sent.
function personDiff(pub, homeData) {
  const out = {};
  for (const [k, v] of Object.entries(pub)) {
    if (k === 'photo' || isEmpty(v)) continue;
    if (!same(v, (homeData || {})[k])) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}
// Event and story items in the feed's shape (text fields '' when empty, dates null), for comparing like with like.
function evItem(x) {
  const o = {};
  for (const k of EV_FIELDS) {
    if (k === 'is_preferred') o[k] = x.is_preferred !== false;
    else if (EV_TEXT.has(k)) o[k] = x[k] || '';
    else o[k] = x[k] || null;
  }
  return o;
}
const storyItem = (x) => ({ title: x.title || '', body: x.body || '', kind: x.story_kind ?? x.kind ?? null });
// The changed fields of a local item against the home's item (null when none).
function changedFields(local, home, fields) {
  const out = {};
  for (const k of fields) if (!same(local[k], home[k])) out[k] = local[k];
  return Object.keys(out).length ? out : null;
}
// The home's state from every page of a tree read from 0: persons (public data), events and stories by id.
function homeState(pages) {
  const persons = new Map(); const events = new Map(); const stories = new Map();
  for (const p of pages) for (const it of p.items) {
    if (!it || typeof it !== 'object') continue;
    if (it.kind === 'person') { if (it.deleted) persons.delete(it.uid); else persons.set(it.uid, { data: it.data || {} }); }
    else if (it.kind === 'event') { if (it.deleted) events.delete(it.id); else events.set(it.id, it); }
    else if (it.kind === 'story') { if (it.deleted) stories.delete(it.id); else stories.set(it.id, it); }
  }
  return { persons, events, stories };
}

// ---------- the flag ----------
// Sets orphaned_at on a read-only copy that has none yet. Returns true when it flipped.
async function orphan(pool, famId, nowMs) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('gp.fed_apply', 'on', true)");
    const { rowCount } = await c.query('update families set orphaned_at = $2 where id = $1 and read_only and orphaned_at is null', [famId, new Date(nowMs)]);
    await c.query('commit');
    return rowCount === 1;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
const downSinceSql = 'coalesce(max(rf.last_ok_at), min(rf.created_at))';

// The hourly tick: every read-only copy whose home has been silent for the grace period. Returns the number flipped.
async function flipDue(pool, { nowMs = Date.now(), env = process.env } = {}) {
  const g = graceMs(env);
  const { rows } = await pool.query(`select f.id, ${downSinceSql} as down from families f join remote_follows rf on rf.local_family_id = f.id
    where f.read_only and f.orphaned_at is null group by f.id`);
  let n = 0;
  for (const r of rows) {
    if (r.down && isOrphanDue(new Date(r.down).getTime(), nowMs, g) && await orphan(pool, r.id, nowMs)) n++;
  }
  return n;
}
// A copy read after its grace period is flipped at once (the tick may not have run yet). Returns the family row.
async function flipOne(pool, f, { nowMs = Date.now(), env = process.env } = {}) {
  if (!f || !f.read_only || f.orphaned_at) return f;
  const { rows } = await pool.query(`select ${downSinceSql} as down from remote_follows rf where rf.local_family_id = $1`, [f.id]);
  if (!rows[0]?.down || !isOrphanDue(new Date(rows[0].down).getTime(), nowMs, graceMs(env))) return f;
  return (await orphan(pool, f.id, nowMs)) ? { ...f, orphaned_at: new Date(nowMs) } : f;
}

// A granted claim on an orphaned copy makes it editable. Runs inside the claim's transaction (q is its client).
async function unlockForClaim(q, famId) {
  const { rows } = await q.query('select read_only, orphaned_at from families where id = $1 for update', [famId]);
  if (!rows[0] || !rows[0].read_only || !rows[0].orphaned_at) return false;
  await q.query("select set_config('gp.fed_apply', 'on', true)");
  await q.query('update families set read_only = false where id = $1', [famId]);
  await q.query("select set_config('gp.fed_apply', '', true)");
  return true;
}

// ---------- the home answers again ----------
// Every page of the tree from 0, verified with the home key. Throws when the home cannot be read (a failed sync).
async function fetchAllPages(row) {
  const pages = []; let since = 0;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await R.fetchFeedPage({ home: row.home_url, uid: row.family_uid, since, publicKey: row.home_key });
    pages.push(page);
    if (page.next === null || page.next === undefined) return pages;
    since = page.next;
  }
  throw new R.FedError(502, 'Dòng họ quá lớn để đồng bộ một lần.');
}

// The góp ý for every local change since orphaned_at: persons (public view, against the home's data), new persons, events
// and stories (edit against the home's item, add for a mapped person). Sources and deletions are not sent (counted).
async function localChanges(pool, row, fam, pages) {
  const home = homeState(pages);
  const host = (process.env.PUBLIC_URL || '').trim() ? new URL(process.env.PUBLIC_URL.trim()).host : 'bản sao';
  const base = { famId: fam.id, home: row.home_url, homeInbox: row.home_inbox, familyUid: row.family_uid, byName: `${host} (bản sao)`, keepRefused: true };
  const list = []; let skipped = 0; const notSent = [];
  const ch = (await pool.query('select distinct kind, ref from fed_changes where family_id = $1 and changed_at > $2', [fam.id, fam.orphaned_at])).rows;
  const of = (k) => ch.filter((c) => c.kind === k).map((c) => c.ref);
  for (const ref of of('source')) notSent.push({ kind: 'source', ref, summary: 'Nguồn' });

  const persons = (await pool.query(`select p.id, p.uid, p.data, p.deleted, fm.remote_id from persons p
    left join fed_map fm on fm.family_id = p.family_id and fm.kind = 'person' and fm.local_id = p.id
    where p.family_id = $1 and p.uid::text = any($2::text[])`, [fam.id, of('person')])).rows;
  for (const p of persons) {
    if (p.deleted) {
      if (p.remote_id) notSent.push({ kind: 'person_delete', ref: p.uid, summary: `Xóa người: ${(p.data && p.data.name) || ''}`.trim() });
      else skipped++;
      continue;
    }
    const pub = publicPerson(p.data);
    if (p.remote_id) {
      const h = home.persons.get(p.remote_id);
      const changes = h ? personDiff(pub, h.data) : null;
      if (!h) skipped++;
      if (changes) list.push({ ...base, personUid: p.remote_id, changes, id: detId(fam.id, 'person', p.uid, changes), summary: `Sửa: ${h.data.name || ''}` });
    } else {
      const changes = {};
      for (const [k, v] of Object.entries(pub)) if (k !== 'photo' && !isEmpty(v)) changes[k] = v;
      if (!changes.name) { skipped++; continue; }
      list.push({ ...base, personUid: null, changes, id: detId(fam.id, 'person', p.uid, changes), summary: `Thêm người: ${changes.name}` });
    }
  }

  const evs = (await pool.query(`select e.*, fe.remote_id as remote_ev, fp.remote_id as remote_person from events e
    left join fed_map fe on fe.family_id = e.family_id and fe.kind = 'event' and fe.local_id = e.id
    left join fed_map fp on fp.family_id = e.family_id and fp.kind = 'person' and fp.local_id = e.person_id
    where e.family_id = $1 and e.id = any($2::text[])`, [fam.id, of('event')])).rows;
  // An event deleted here (its row is gone, the change row stays): the home gets a delete by its id (the copy's fed_map).
  const liveEv = new Set(evs.map((e) => e.id));
  const gone = of('event').filter((id) => !liveEv.has(id));
  if (gone.length) {
    const fm = (await pool.query(`select local_id, remote_id from fed_map where family_id = $1 and kind = 'event' and local_id = any($2::text[])`, [fam.id, gone])).rows;
    for (const m of fm) {
      const h = home.events.get(m.remote_id);
      if (!h) { skipped++; continue; }
      const changes = { _ev: { action: 'delete', kind: 'event', id: m.remote_id } };
      list.push({ ...base, personUid: h.person_uid, changes, id: detId(fam.id, 'event', m.local_id, changes), summary: 'Xóa sự kiện' });
    }
  }
  for (const e of evs) {
    const local = evItem(e);
    if (e.remote_ev) {
      const h = home.events.get(e.remote_ev);
      const hi = h && evItem(h);
      const changed = hi ? changedFields(local, hi, EV_FIELDS) : null;
      if (!h) { skipped++; continue; }
      if (!changed) continue;
      const item = { ...hi, ...changed };
      const changes = { _ev: { action: 'edit', kind: 'event', id: e.remote_ev, item } };
      list.push({ ...base, personUid: h.person_uid, changes, id: detId(fam.id, 'event', e.id, changes), summary: 'Sửa sự kiện' });
    } else {
      if (!e.remote_person || !home.persons.has(e.remote_person)) { skipped++; continue; }
      const changes = { _ev: { action: 'add', kind: 'event', item: local } };
      list.push({ ...base, personUid: e.remote_person, changes, id: detId(fam.id, 'event', e.id, changes), summary: 'Thêm sự kiện' });
    }
  }

  const sts = (await pool.query(`select s.*, fs.remote_id as remote_st, fp.remote_id as remote_person from stories s
    left join fed_map fs on fs.family_id = s.family_id and fs.kind = 'story' and fs.local_id = s.id
    left join fed_map fp on fp.family_id = s.family_id and fp.kind = 'person' and fp.local_id = s.person_id
    where s.family_id = $1 and s.id = any($2::text[])`, [fam.id, of('story')])).rows;
  for (const s of sts) {
    const local = { title: s.title || '', body: s.body || '', kind: s.kind };
    if (s.remote_st) {
      const h = home.stories.get(s.remote_st);
      if (!h) { skipped++; continue; }
      const hi = storyItem(h);
      const changed = changedFields(local, hi, STORY_FIELDS);
      if (!changed) continue;
      const changes = { _ev: { action: 'edit', kind: 'story', id: s.remote_st, item: { ...hi, ...changed } } };
      list.push({ ...base, personUid: h.person_uid, changes, id: detId(fam.id, 'story', s.id, changes), summary: 'Sửa câu chuyện' });
    } else {
      if (!s.remote_person || !home.persons.has(s.remote_person)) { skipped++; continue; }
      const changes = { _ev: { action: 'add', kind: 'story', item: local } };
      list.push({ ...base, personUid: s.remote_person, changes, id: detId(fam.id, 'story', s.id, changes), summary: 'Thêm câu chuyện' });
    }
  }
  // Relations and photos are not sent: found in the history since orphaned_at (quan_he, photo).
  const hist = (await pool.query(`select h.id, h.field, h.old_value, h.new_value from history h join persons p on p.id = h.person_id
    where p.family_id = $1 and h.field in ('quan_he', 'photo') and h.at > $2 order by h.id`, [fam.id, fam.orphaned_at])).rows;
  for (const h of hist) {
    if (h.field === 'photo') { notSent.push({ kind: 'photo', ref: String(h.id), summary: 'Ảnh' }); continue; }
    const label = [h.new_value, h.old_value].find((x) => typeof x === 'string' && x) || '';
    notSent.push({ kind: 'relation', ref: String(h.id), summary: `Quan hệ: ${label}`.slice(0, 160) });
  }
  return { list, skipped, home, notSent };
}

// Records the items that are not sent as fed_outbox rows with status 'not_sent' (the reason in result_note). Returns the rows
// that were new (the managers' notice names them).
async function recordNotSent(pool, row, fam, items) {
  const fresh = [];
  for (const it of items) {
    const { rowCount } = await pool.query(`insert into fed_outbox (family_id, home_url, origin_id, kind, summary, body, signature, status, attempts, result_note, result_at)
      values ($1,$2,$3,$4,$5,'','','not_sent',0,$6,now()) on conflict (origin_id) do nothing`,
    [fam.id, row.home_url, notSentOrigin(fam.id, it.kind, it.ref), it.kind, String(it.summary).slice(0, 200), NOT_SENT[it.kind] || 'Chưa gửi qua máy chủ khác.']);
    if (rowCount) fresh.push(it);
  }
  return fresh;
}

// One transaction: orphaned_at cleared, read_only back on, open claims withdrawn (home_returned), and for an editable copy the
// managers' notice. Returns the number of claims withdrawn.
async function settle(pool, fam, editable) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('gp.fed_apply', 'on', true)");
    await c.query('update families set orphaned_at = null, read_only = true where id = $1', [fam.id]);
    await c.query("select set_config('gp.fed_apply', '', true)");
    const open = (await c.query("select id, claimant_email from tree_claims where family_id = $1 and status in ('notice', 'voting') for update", [fam.id])).rows;
    for (const o of open) {
      await c.query("update tree_claims set status = 'withdrawn', decided_at = now(), decided_by = $2 where id = $1", [o.id, `rule:${CLAIM_WITHDRAWN_RULE}`]);
      await c.query("insert into claim_events (claim_id, by_user, rule, note) values ($1, 'system', $2, $3)", [o.id, CLAIM_WITHDRAWN_RULE, 'cây gốc đã hoạt động lại']);
      await c.query("insert into notices (email, family_id, kind, body) values ($1, $2, 'claim', $3)", [o.claimant_email, fam.id, CLAIM_WITHDRAWN_NOTICE]);
    }
    if (editable) {
      const mgrs = (await c.query("select email from members where family_id = $1 and role in ('owner', 'admin') and status = 'active' and email not like '%.invalid'", [fam.id])).rows;
      for (const m of mgrs) await c.query("insert into notices (email, family_id, kind, body) values ($1, $2, 'claim', $3)", [m.email, fam.id, HOME_BACK_NOTICE]);
    }
    await c.query('commit');
    return open.length;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}

// The home answered: the return (see the file comment). row: a remote_follows row of an orphaned copy. Returns the counts.
// Throws when the home cannot be read (the caller counts a failed sync, as for any copy).
async function homeBack(pool, row, { now = new Date() } = {}) {
  const fam = (await pool.query('select id, read_only, orphaned_at from families where id = $1', [row.local_family_id])).rows[0];
  if (!fam || !fam.orphaned_at) return { returned: false };
  const pages = await fetchAllPages(row);
  const editable = !fam.read_only;
  const out = { returned: true, pages: pages.length, editable, sent: 0, queued: 0, refused: 0, duplicate: 0, skipped: 0, withdrawn: 0 };
  if (editable) {
    const { list, skipped, notSent } = await localChanges(pool, row, fam, pages);
    out.skipped = skipped;
    for (const args of list) {
      const r = await FI.sendToHome(pool, args);
      if (r.status === 'sent') out.sent++; else if (r.status === 'queued') out.queued++;
      else if (r.status === 'duplicate') out.duplicate++; else out.refused++;
    }
    const fresh = await recordNotSent(pool, row, fam, notSent);
    out.not_sent = fresh.length;
    if (fresh.length) {
      const mgrs = (await pool.query("select email from members where family_id = $1 and role in ('owner', 'admin') and status = 'active' and email not like '%.invalid'", [fam.id])).rows;
      for (const m of mgrs) await pool.query("insert into notices (email, family_id, kind, body) values ($1, $2, 'claim', $3)", [m.email, fam.id, notSentNoticeBody(fresh)]);
    }
  }
  out.withdrawn = await settle(pool, fam, editable);
  const copy = { id: fam.id, home: row.home_url, host: new URL(row.home_url).host, mode: row.mode, followId: row.id };
  for (const page of pages) {
    const media = row.mode === 'mirror' ? await R.fetchPhotos(row.home_url, page.items) : new Map();
    await R.applyPage(pool, copy, page, media, now);
  }
  return out;
}

module.exports = { graceDays, graceMs, isOrphanDue, claimBlock, personDiff, publicPerson, homeState, flipDue, flipOne, orphan,
  unlockForClaim, homeBack, localChanges, fetchAllPages, HOME_BACK_NOTICE, CLAIM_WITHDRAWN_NOTICE, NOT_SENT, notSentNoticeBody, recordNotSent };
