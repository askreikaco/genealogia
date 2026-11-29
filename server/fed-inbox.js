// Federation F2: góp ý across servers (signed inbox). Two directions over one endpoint, POST /fed/inbox:
//   HOME receives {type:"suggestion", id, family_uid, person_uid?, changes, author:{name}, note?, sender, reply_to}.
//     Verified with the sender's key (its /.well-known/giapha, cached 1 h); the family must be public + allow_mirrors;
//     the changes go through the same checks as /api/suggest (checkSuggestChanges, EV.checkEvSuggest); they join the
//     góp ý queue with their origin. A decision goes back to reply_to as {type:"suggestion_result", id, status, note}.
//   COPY receives {type:"suggestion_result", id, status, note, sender} from its home, verified with the home key pinned at
//     follow time (remote_follows.home_key), and updates fed_outbox. The copy's own form posts to POST /api/fed/suggest,
//     which signs the message and sends it (queued and retried by the hourly tick when the home is down).
// No photos and no uploads over federation; no relation (_rel) and no event delete. Rate limit: per sending server.
'use strict';
const crypto = require('crypto');
const SIG = require('./fed-sign');
const R = require('./fed-remote');
const { signingKey } = require('./server-identity');
const { makeLimiter } = require('./elder-rules');
const FL = require('./fed-links'); // F3: same-person links across servers (link_proposal, link_result, link_removed)

const SENDER_LIMIT = { max: 30, windowMs: 3600e3 }; // per sending server, per hour
const COPY_LIMIT = { max: 20, windowMs: 3600e3 };   // per IP, per hour: the copy's form
const REPLY_MAX_TRIES = 12;
const SEND_TIMEOUT_MS = 15000;
const WK_TTL_MS = 3600e3;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const RECEIPT_RE = /^[A-Za-z0-9_-]{32}$/;
const DECIDED = ['accepted', 'rejected'];
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const str = (v, max) => (typeof v === 'string' && v.length <= max ? v.trim() : '');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const okStatus = (s) => s >= 200 && s < 300;
const isTest = () => process.env.NODE_ENV === 'test';
const ownOrigin = () => (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '') || null;

// ---------- pure checks ----------
// The origin (scheme://host) of a sender address; null unless it is a bare https (http in tests) address with no login.
function originOf(raw) {
  let u; try { u = new URL(String(raw)); } catch { return null; }
  if (u.username || u.password || u.search || u.hash) return null;
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && isTest()))) return null;
  return `${u.protocol}//${u.host}`;
}

// Shape of a message (no database, no network). Returns an error text or null.
function checkShape(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return 'Tin nhắn không đúng.';
  if (typeof m.id !== 'string' || !ID_RE.test(m.id)) return 'Mã tin nhắn không đúng.';
  if (typeof m.sender !== 'string') return 'Thiếu địa chỉ máy gửi.';
  if (m.type === 'suggestion_result') {
    if (!DECIDED.includes(m.status)) return 'Kết quả không đúng.';
    if (m.note != null && (typeof m.note !== 'string' || m.note.length > 500)) return 'Ghi chú quá dài.';
    return null;
  }
  if (FL.TYPES.includes(m.type)) return FL.checkShape(m);
  if (m.type !== 'suggestion') return 'Loại tin nhắn không được nhận.';
  if (!UUID_RE.test(String(m.family_uid))) return 'Dòng họ không đúng.';
  if (m.person_uid != null && !UUID_RE.test(String(m.person_uid))) return 'Người này không đúng.';
  if (typeof m.reply_to !== 'string') return 'Thiếu địa chỉ trả lời.';
  if (m.note != null && (typeof m.note !== 'string' || m.note.length > 1000)) return 'Ghi chú quá dài.';
  if (m.author != null && (typeof m.author !== 'object' || (m.author.name != null && (typeof m.author.name !== 'string' || m.author.name.length > 80)))) return 'Tên người gửi không đúng.';
  const c = m.changes;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return 'Thiếu thông tin cần sửa.';
  if (hasOwn(c, '_rel')) return 'Góp ý quan hệ chưa gửi qua máy chủ khác được.';
  if (hasOwn(c, 'photo')) return 'Ảnh không gửi qua máy chủ khác được.';
  if (hasOwn(c, '_ev')) {
    if (Object.keys(c).length !== 1) return 'Một góp ý sự kiện chỉ gồm một mục.';
    const ev = c._ev || {};
    if (ev.action === 'delete') return 'Xóa qua máy chủ khác chưa hỗ trợ.';
    if (ev.item && (hasOwn(ev.item, 'photos') || hasOwn(ev.item, 'photo')) && (ev.item.photos?.length || ev.item.photo)) return 'Ảnh không gửi qua máy chủ khác được.';
  }
  return null;
}

// The content checks shared with /api/suggest (the home decides with the same rules). Returns an error text or null.
async function checkContent(changes, deps) {
  const { checkSuggestChanges, EV } = deps;
  if (hasOwn(changes, '_ev')) return EV.checkEvSuggest(changes._ev);
  return checkSuggestChanges(changes);
}

// ---------- the sender's key ----------
const wkCache = new Map(); // origin -> { at, wk }
async function senderWellKnown(origin, now = Date.now()) {
  const hit = wkCache.get(origin);
  if (hit && now - hit.at < WK_TTL_MS) return hit.wk;
  const wk = await R.fetchWellKnown(origin);
  if (wkCache.size > 500) wkCache.clear();
  wkCache.set(origin, { at: now, wk });
  return wk;
}
// A message from origin verifies with the key that origin published (suggestion) or the home key pinned at follow time
// (suggestion_result: only a tree this server follows can send a result). Never throws: false on any doubt.
async function verified(pool, raw, header, origin, type) {
  try {
    let key;
    if (type === 'suggestion_result') {
      const { rows } = await pool.query('select home_key from remote_follows where home_url = $1 order by id limit 1', [origin]);
      if (!rows[0]) return false;
      key = rows[0].home_key;
    } else key = (await senderWellKnown(origin)).public_key;
    return SIG.verify(raw, header, key, SIG.keyIdFor(origin));
  } catch { return false; }
}

// POST the exact bytes with the signature. { status, json }. Throws FedError for a refused address; a network error throws.
async function postSigned(url, body, header) {
  const u = await R.guardUrl(url);
  const r = await fetch(u.href, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    headers: { 'content-type': 'application/json; charset=utf-8', 'user-agent': 'giapha-federation', [SIG.HEADER]: header }, body });
  const text = await r.text().catch(() => '');
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json };
}

// ---------- HOME: a suggestion from another server ----------
async function acceptSuggestion(pool, deps, origin, m) {
  const { rows: fr } = await pool.query('select id, visibility, allow_mirrors, read_only from families where uid = $1', [m.family_uid]);
  const f = fr[0];
  if (!f || f.visibility !== 'public' || !f.allow_mirrors || f.read_only) throw new R.FedError(404, 'Không tìm thấy dòng họ.');
  let person = null;
  if (m.person_uid) {
    const { rows } = await pool.query('select id, data from persons where uid = $1 and family_id = $2 and not deleted', [m.person_uid, f.id]);
    if (!rows[0]) throw new R.FedError(400, 'Người này không có trong dữ liệu.');
    person = rows[0];
  }
  const isEv = hasOwn(m.changes, '_ev');
  const EVR = await deps.EV.rules();
  // a living person (or an event of one) is not visible to a guest here, so it is not referenced from outside
  if (person && !EVR.canSeeEventsOf(person.data || {}, { member: false, familyReadable: true })) throw new R.FedError(404, 'Người này không có trong dữ liệu.');
  const err = await checkContent(m.changes, deps);
  if (err) throw new R.FedError(400, err);
  if (isEv) {
    if (!person) throw new R.FedError(400, 'Chọn người cần góp ý sự kiện.');
    if (m.changes._ev.kind === 'story') {
      try { await deps.EV.checkStoryPeople(pool, f.id, m.changes._ev.item, person.id); } catch (e) { throw new R.FedError(400, e.message); }
    }
  } else if (!person && !str(m.changes.name, 200)) throw new R.FedError(400, 'Cần ghi họ tên người mới.');
  const base = person && !isEv ? Object.fromEntries(Object.keys(m.changes).map((k) => [k, person.data?.[k] ?? null])) : {};
  const { rows: ins } = await pool.query(
    `insert into suggestions (person_id, changes, note, by_name, by_contact, base, family_id, origin_server, origin_id, reply_to)
     values ($1, $2, $3, $4, '', $5, $6, $7, $8, $9) on conflict (origin_server, origin_id) do nothing returning id`,
    [person ? person.id : null, m.changes, str(m.note, 1000), str(m.author?.name, 80) || 'Khách', base, f.id, origin, m.id, `${origin}/fed/inbox`]);
  if (!ins[0]) return { ok: true, duplicate: true };
  return { ok: true, id: ins[0].id };
}

// ---------- HOME: a decision goes back to the sender (best effort; the hourly tick retries) ----------
async function sendReply(pool, id) {
  const { rows } = await pool.query('select id, origin_id, reply_to, reply_status, reply_note from suggestions where id = $1 and reply_pending and reply_to is not null', [id]);
  const s = rows[0]; const own = ownOrigin();
  if (!s || !own) return false;
  const body = Buffer.from(JSON.stringify({ type: 'suggestion_result', id: s.origin_id, status: s.reply_status, note: s.reply_note || '', sender: own }), 'utf8');
  const header = SIG.sign(body, await signingKey(pool), SIG.keyIdFor(own));
  let ok = false;
  try { ok = okStatus((await postSigned(s.reply_to, body, header)).status); } catch { ok = false; }
  return finishReply(pool, id, ok);
}
async function finishReply(pool, id, ok) {
  if (ok) await pool.query('update suggestions set reply_pending = false, reply_sent_at = now() where id = $1', [id]);
  else await pool.query('update suggestions set reply_fail_count = reply_fail_count + 1, reply_last_fail_at = now(), reply_pending = (reply_fail_count + 1 < $2) where id = $1', [id, REPLY_MAX_TRIES]);
  return ok;
}

// Called by the approve and reject routes after their commit. Not awaited by the caller.
function decided(pool, id, status, note = '') {
  return pool.query('update suggestions set reply_status = $2, reply_note = $3, reply_pending = true, reply_fail_count = 0, reply_last_fail_at = null where id = $1 and reply_to is not null', [id, status, str(note, 500)])
    .then(() => sendReply(pool, id)).catch((e) => console.error('federation reply:', e.message));
}

// ---------- COPY: a decision from the home ----------
async function applyResult(pool, origin, m) {
  const { rows } = await pool.query(
    'update fed_outbox set status = $3, result_note = $4, result_at = now() where origin_id = $1 and home_url = $2 returning id',
    [m.id, origin, m.status, str(m.note, 500)]);
  if (!rows[0]) throw new R.FedError(404, 'Không có góp ý này.');
  return { ok: true };
}

// ---------- the hourly tick: replies and queued sends ----------
async function retryDue(pool, { now = Date.now() } = {}) {
  let due = 0; let sent = 0;
  const { rows } = await pool.query('select id, reply_fail_count, reply_last_fail_at from suggestions where reply_pending and reply_to is not null order by id limit 100');
  for (const r of rows) {
    if (r.reply_fail_count > 0 && new Date(r.reply_last_fail_at).getTime() + R.backoffMs(r.reply_fail_count) > now) continue;
    due++; if (await sendReply(pool, r.id)) sent++;
  }
  const q = await pool.query("select id, kind, origin_id, home_url, body, signature, attempts, last_fail_at from fed_outbox where status = 'queued' order by id limit 50");
  let out = 0;
  for (const r of q.rows) {
    if (r.attempts > 0 && new Date(r.last_fail_at).getTime() + R.backoffMs(r.attempts) > now) continue;
    out++;
    if (String(r.kind).startsWith('link_')) { await FL.sendRow(pool, r).catch((e) => console.error('federation link send:', e.message)); continue; } // F3: its own refusal rules
    try {
      const res = await postSigned(`${r.home_url}/fed/inbox`, Buffer.from(r.body, 'utf8'), r.signature);
      if (okStatus(res.status)) await pool.query("update fed_outbox set status = 'sent', sent_at = now() where id = $1", [r.id]);
      else if (res.status < 500 && res.status !== 429) await pool.query("update fed_outbox set status = 'rejected', result_note = $2, result_at = now() where id = $1", [r.id, res.json?.error || 'Cây gốc không nhận góp ý này.']);
      else throw new Error(String(res.status));
    } catch {
      if (r.attempts + 1 >= REPLY_MAX_TRIES) await pool.query("update fed_outbox set status = 'rejected', attempts = attempts + 1, result_note = $2, result_at = now() where id = $1", [r.id, 'Không gửi được về cây gốc.']);
      else await pool.query('update fed_outbox set attempts = attempts + 1, last_fail_at = now() where id = $1', [r.id]);
    }
  }
  return { replies_due: due, replies_sent: sent, queued_due: out };
}

// ---------- COPY: one góp ý to the home ----------
// Signs and keeps one góp ý in fed_outbox, then sends it. Used by the form's route and by the home-return sends (fed-grace.js).
// id: the message id (a fixed id makes a resend a no-op: 'duplicate'). keepRefused: a refusal stays in the outbox as
// 'rejected' with the home's reason (else the row is removed and the caller answers the error); a 429 stays queued then.
// Returns { status: 'sent' | 'queued' | 'refused' | 'duplicate', code?, note?, origin_id, receipt? }. Content checks are the caller's.
async function sendToHome(pool, { famId, home, homeInbox, familyUid, personUid = null, changes, byName = '', note = '', id = null,
  keepRefused = false, kind = 'field', summary = '' }) {
  const own = ownOrigin();
  if (!own) return { status: 'refused', code: 409, note: 'Máy chủ này chưa có địa chỉ công khai (PUBLIC_URL).' };
  if (!homeInbox) return { status: 'refused', code: 409, note: 'Cây gốc không nhận góp ý từ máy chủ khác.' };
  const msg = { type: 'suggestion', id: id || crypto.randomUUID(), family_uid: familyUid, person_uid: personUid, changes,
    author: { name: str(byName, 80) }, note: str(note, 1000), sender: own, reply_to: `${own}/fed/inbox` };
  const shape = checkShape(msg); if (shape) return { status: 'refused', code: 400, note: shape };
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  const header = SIG.sign(body, await signingKey(pool), SIG.keyIdFor(own));
  const receipt = crypto.randomBytes(24).toString('base64url');
  const { rows: ins } = await pool.query(
    `insert into fed_outbox (family_id, home_url, origin_id, kind, summary, body, signature, receipt_hash, status, attempts)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'queued', 0) on conflict (origin_id) do nothing returning id`,
    [famId, home, msg.id, kind, String(summary).slice(0, 200), body.toString('utf8'), header, sha(receipt)]);
  if (!ins[0]) return { status: 'duplicate', origin_id: msg.id };
  const rowId = ins[0].id;
  let r = null;
  try { r = await postSigned(`${home}/fed/inbox`, body, header); } catch { r = null; }
  if (r && r.status >= 400 && r.status < 500 && !(r.status === 429 && keepRefused)) {
    const reason = r.json?.error || 'Cây gốc không nhận góp ý này.';
    if (keepRefused) await pool.query("update fed_outbox set status = 'rejected', result_note = $2, result_at = now() where id = $1", [rowId, reason]);
    else await pool.query('delete from fed_outbox where id = $1', [rowId]);
    return { status: 'refused', code: r.status === 429 ? 429 : 400, note: reason, origin_id: msg.id };
  }
  if (r && okStatus(r.status)) {
    await pool.query("update fed_outbox set status = 'sent', sent_at = now() where id = $1", [rowId]);
    return { status: 'sent', origin_id: msg.id, receipt };
  }
  await pool.query('update fed_outbox set attempts = 1, last_fail_at = now() where id = $1', [rowId]);
  return { status: 'queued', origin_id: msg.id, receipt };
}

// ---------- routes ----------
// deps: { pool, H, HttpError, checkSuggestChanges, EV, findFamily, readSession? }
function mount(app, deps) {
  const { pool, H, HttpError, findFamily } = deps;
  const senderLimit = makeLimiter(SENDER_LIMIT.max, SENDER_LIMIT.windowMs);
  const copyLimit = makeLimiter(COPY_LIMIT.max, COPY_LIMIT.windowMs);
  const fail = (e) => { if (e instanceof R.FedError) throw new HttpError(e.status, e.message); throw e; };

  // The inbox. req.body is the raw bytes (server.js gives this path a raw parser), so the signature covers them exactly.
  app.post('/fed/inbox', H(async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    let m; try { m = JSON.parse(raw.toString('utf8')); } catch { throw new HttpError(400, 'Tin nhắn không đọc được.'); }
    const bad = checkShape(m); if (bad) throw new HttpError(400, bad);
    const origin = originOf(m.sender);
    if (!origin || String(m.sender).replace(/\/+$/, '') !== origin) throw new HttpError(400, 'Địa chỉ máy gửi không đúng.');
    if (origin === ownOrigin()) throw new HttpError(400, 'Đó là chính máy chủ này.');
    if (m.type === 'suggestion' && m.reply_to !== `${origin}/fed/inbox`) throw new HttpError(400, 'Địa chỉ trả lời không đúng.');
    const header = req.get(SIG.HEADER) || '';
    if (!(await verified(pool, raw, header, origin, m.type))) throw new HttpError(401, 'Không xác minh được máy chủ gửi; không nhận.');
    const lim = senderLimit.hit(origin);
    if (!lim.ok) { res.set('Retry-After', String(lim.retryAfterSec)); throw new HttpError(429, 'Quá nhiều góp ý từ máy chủ này. Thử lại sau.'); }
    try {
      if (m.type === 'suggestion_result') return res.json(await applyResult(pool, origin, m));
      if (m.type === 'link_proposal') { const out = await FL.acceptProposal(pool, origin, m); return res.status(out.duplicate ? 200 : 201).json(out); }
      if (m.type === 'link_result') return res.json(await FL.applyResult(pool, origin, m));
      if (m.type === 'link_removed') return res.json(await FL.applyRemoved(pool, origin, m));
      const out = await acceptSuggestion(pool, deps, origin, m);
      return res.status(out.duplicate ? 200 : 201).json(out);
    } catch (e) { return fail(e); }
  }));

  // COPY: the form's submit. Signs the góp ý and sends it to the home inbox; keeps it in fed_outbox with a receipt.
  app.post('/api/fed/suggest', H(async (req, res) => {
    const hit = copyLimit.hit(req.ip);
    if (!hit.ok) { res.set('Retry-After', String(hit.retryAfterSec)); throw new HttpError(429, 'Bạn đã gửi nhiều góp ý. Thử lại sau 1 giờ.'); }
    const b = req.body || {};
    if (str(b.website, 200)) throw new HttpError(400, 'Không gửi được. Thử lại.');
    const f = await findFamily(String(b.family || ''));
    if (!f) throw new HttpError(404, 'Không tìm thấy dòng họ.');
    if (!f.read_only || !f.remote_home) throw new HttpError(409, 'Dòng họ này không phải bản sao; góp ý gửi như thường.');
    const own = ownOrigin();
    if (!own) throw new HttpError(409, 'Máy chủ này chưa có địa chỉ công khai (PUBLIC_URL).');
    const { rows: rf } = await pool.query('select family_uid, home_url, home_inbox from remote_follows where local_family_id = $1 order by id limit 1', [f.id]);
    if (!rf[0]) throw new HttpError(409, 'Dòng họ này không theo dõi máy chủ khác.');
    if (!rf[0].home_inbox) throw new HttpError(409, 'Cây gốc không nhận góp ý từ máy chủ khác.');
    const changes = b.changes;
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new HttpError(400, 'Thiếu thông tin cần sửa.');
    let personUid = null; let personName = '';
    if (b.person_id != null && b.person_id !== '') {
      const { rows } = await pool.query('select fm.remote_id, p.data from fed_map fm join persons p on p.id = fm.local_id where fm.family_id = $1 and fm.kind = $2 and fm.local_id = $3', [f.id, 'person', String(b.person_id)]);
      if (!rows[0]) throw new HttpError(400, 'Người này không có trong dữ liệu.');
      personUid = rows[0].remote_id; personName = rows[0].data?.name || '';
    }
    const err = hasOwn(changes, '_ev') && !personUid ? 'Chọn người cần góp ý sự kiện.' : await checkContent(changes, deps);
    if (err) throw new HttpError(400, err);
    const kind = hasOwn(changes, '_ev') ? changes._ev.kind : 'field';
    const summary = `${kind === 'field' ? 'Sửa' : kind === 'event' ? 'Sự kiện' : 'Câu chuyện'}: ${personName || changes.name || 'người mới'}`.slice(0, 200);
    const out = await sendToHome(pool, { famId: f.id, home: rf[0].home_url, homeInbox: rf[0].home_inbox, familyUid: rf[0].family_uid,
      personUid, changes, byName: b.by_name, note: b.note, kind, summary });
    if (out.status === 'refused') throw new HttpError(out.code, out.note);
    res.json({ ok: true, sent: out.status === 'sent', ...(out.status === 'sent' ? {} : { queued: true }), fed: true, origin_id: out.origin_id, receipt: out.receipt });
  }));

  // COPY: the device's own sends and their status. Only the receipts the device holds are read (POST, not GET).
  app.post('/api/fed/outbox/mine', H(async (req, res) => {
    const list = Array.isArray(req.body?.receipts) ? req.body.receipts.slice(0, 200) : [];
    const pairs = list.filter((x) => x && typeof x.origin_id === 'string' && RECEIPT_RE.test(String(x.receipt || '')))
      .map((x) => ({ id: x.origin_id, hash: sha(x.receipt) }));
    res.set('Cache-Control', 'no-store');
    if (!pairs.length) return res.json({ items: [] });
    const { rows } = await pool.query(`select o.origin_id, o.kind, o.summary, o.status, o.sent_at, o.result_note, o.result_at, o.receipt_hash, o.home_url, f.slug
      from fed_outbox o left join families f on f.id = o.family_id where o.origin_id = any($1::text[]) order by o.id desc`, [pairs.map((p) => p.id)]);
    const items = rows.filter((r) => pairs.some((p) => p.id === r.origin_id && p.hash === r.receipt_hash))
      .map((r) => ({ origin_id: r.origin_id, kind: r.kind, summary: r.summary, status: r.status, sent_at: r.sent_at, result_note: r.result_note,
        result_at: r.result_at, host: new URL(r.home_url).host, slug: r.slug }));
    res.json({ items });
  }));
}

module.exports = { mount, checkShape, originOf, retryDue, decided, sendReply, acceptSuggestion, sendToHome, SENDER_LIMIT, COPY_LIMIT };
