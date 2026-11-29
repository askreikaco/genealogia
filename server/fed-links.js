// Federation F3: "same person" links across servers. A link joins a deceased person here with a deceased person on another
// server (its public projection, GET /fed/persons/<uid>). Only public data travels; living people are never linked across servers.
//
// Flow (proposer P, receiver R):
//   1. P's profile sheet: a pasted profile address https://<host>/p/<uid> -> POST /api/fed/links/preview (P fetches R's
//      projection, signed, and shows it). Confirm -> POST /api/fed/links: P stores its side (b_remote_uri, pending) and queues
//      {type:"link_proposal", id, from_person_uri, to_person_uid, note} to R's inbox (fed_outbox, sent now or by the tick).
//   2. R (fed-inbox.js -> acceptProposal) checks its own person (deceased, public tree, not a copy), fetches P's projection
//      again, and stores a pending incoming link (a_remote_uri). R's community rule applies (links-rules linkStage): a manager of
//      R's tree decides; with none, the 30-day notice and objections, then accepted by rule 'no_objection' (claim-engine).
//   3. A decision on R queues {type:"link_result", id, status} back to P (fed_outbox). P's pending row becomes accepted or rejected.
//   4. Either side removes: its row goes, and {type:"link_removed", id} is queued to the other server.
// The message id (remote_key) is shared by both rows; remote_origin is the other server. Migration 053 has the columns.
'use strict';
const crypto = require('crypto');
const SIG = require('./fed-sign');
const R = require('./fed-remote');
const core = require('./core');
const FF = require('./fed-feed');
const { signingKey } = require('./server-identity');
const { makeLimiter } = require('./elder-rules');

const TYPES = ['link_proposal', 'link_result', 'link_removed'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTE_MAX = 300;
const SEND_TIMEOUT_MS = 15000;
const PROJ_LIMIT = { max: 60, windowMs: 60e3 }; // per IP, per minute: the public person projection
const DAY = 86400e3;
const NOTICE_MS = 30 * DAY;
const LIVING_MSG = 'Chỉ người đã mất trong cây công khai mới liên kết với người ở máy chủ khác.';
const NOT_PUBLIC_MSG = 'Người này chưa công khai ở máy chủ đó. ' + LIVING_MSG;
const isTest = () => process.env.NODE_ENV === 'test';
const ownOrigin = () => (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '') || null;
const hostOf = (origin) => new URL(origin).host;
const personUri = (origin, uid) => `${origin}/p/${uid}`;
const fmt = (v) => String(v || '').trim();

// "https://host/p/<uid>" -> { origin, uid }, or null. Bare https (http in tests), no login, no query or fragment.
function parsePersonUri(raw) {
  let u; try { u = new URL(String(raw ?? '').trim()); } catch { return null; }
  if (u.username || u.password || u.search || u.hash) return null;
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && isTest()))) return null;
  const m = /^\/p\/([0-9a-f-]{36})\/?$/i.exec(u.pathname);
  if (!m || !UUID_RE.test(m[1])) return null;
  return { origin: `${u.protocol}//${u.host}`, uid: m[1].toLowerCase() };
}

// Shape of a message of these types (fed-inbox.js checks the common fields first). Returns an error text or null.
function checkShape(m) {
  if (m.type === 'link_proposal') {
    const p = parsePersonUri(m.from_person_uri);
    if (!p) return 'Người bên máy chủ kia không đúng.';
    if (!UUID_RE.test(String(m.to_person_uid))) return 'Người này không đúng.';
    if (m.note != null && (typeof m.note !== 'string' || m.note.length > NOTE_MAX)) return 'Ghi chú quá dài.';
    return null;
  }
  if (m.type === 'link_result') return ['accepted', 'rejected'].includes(m.status) ? null : 'Kết quả không đúng.';
  if (m.type === 'link_removed') return null;
  return 'Loại tin nhắn không được nhận.';
}

// A deceased person's public projection on this server (the body of GET /fed/persons/<uid>), or null when not public:
// a living person, a deleted one, a copy's, or one of a tree that is not public with mirrors allowed.
async function personProjection(pool, uid) {
  if (!UUID_RE.test(String(uid))) return null;
  const { rows } = await pool.query(`select p.uid, p.data, p.deleted, f.uid as fam_uid, f.slug, f.name, f.visibility, f.allow_mirrors, f.read_only
    from persons p join families f on f.id = p.family_id where p.uid = $1`, [uid]);
  const r = rows[0];
  if (!r || r.deleted || r.visibility !== 'public' || !r.allow_mirrors || r.read_only || !core.isDead(r.data || {})) return null;
  return { uid: r.uid, data: FF.stripLegacy(core.publicView(r.data, { living: 'private' })), family: { uid: r.fam_uid, slug: r.slug, name: r.name } };
}

// The public projection of a person on another server, verified with that server's key. { origin, uid, name, data, family }.
// Throws FedError 400 when it is not public there (a living person included), 502 when it does not verify.
async function fetchPerson(origin, uid) {
  const r = await R.safeFetch(`${origin}/fed/persons/${uid}`);
  if (r.status === 404) throw new R.FedError(400, NOT_PUBLIC_MSG);
  if (r.status !== 200) throw new R.FedError(502, 'Máy chủ đó không gửi được dữ liệu.');
  const wk = await R.fetchWellKnown(origin);
  if (!SIG.verify(r.buf, r.headers.get(SIG.HEADER) || '', wk.public_key, SIG.keyIdFor(origin))) throw new R.FedError(502, 'Chữ ký dữ liệu không đúng; không nhận.');
  let j; try { j = JSON.parse(r.buf.toString('utf8')); } catch { throw new R.FedError(502, 'Dữ liệu không đúng.'); }
  if (!j || j.uid !== uid || !j.data || typeof j.data !== 'object' || !core.isDead(j.data)) throw new R.FedError(400, NOT_PUBLIC_MSG);
  return { origin, uid, name: fmt(j.data.name), data: j.data, family: j.family || {} };
}

// The years of a person as the link lines show them ("1900–1970").
const yearOf = (v) => { const m = /(\d{4})/.exec(String(v || '')); return m ? m[1] : ''; };
const yearsOf = (d) => [yearOf(d.born || d.birth_date), yearOf(d.died)].filter(Boolean).join('–');

// ---------- the history line and the outbox (the other server's inbox, retried by the hourly tick) ----------
const linkLabel = (lk) => `${fmt(lk.remote_name)} (${hostOf(lk.remote_origin)})`;
const hist = (q, personId, label, by) => q.query(
  "insert into history (person_id, field, old_value, new_value, by_user) values ($1,'lien_ket',null,$2,$3)", [personId, JSON.stringify(label), by]);
// Queues one message for another server. q: a pool or a transaction client. Returns the outbox row id.
async function queue(q, { familyId, toOrigin, kind, msg, originId = msg.id, summary = '' }) {
  const own = ownOrigin();
  const body = Buffer.from(JSON.stringify({ ...msg, sender: own }), 'utf8');
  const header = SIG.sign(body, await signingKey(q), SIG.keyIdFor(own));
  const { rows } = await q.query(
    `insert into fed_outbox (family_id, home_url, origin_id, kind, summary, body, signature, receipt_hash, status, attempts)
     values ($1, $2, $3, $4, $5, $6, $7, null, 'queued', 0) returning id`,
    [familyId, toOrigin, originId, kind, String(summary).slice(0, 200), body.toString('utf8'), header]);
  return rows[0].id;
}
// A decision on the receiving side goes back to the proposer.
const queueResult = (q, lk, status) => queue(q, { familyId: lk.b_family, toOrigin: lk.remote_origin, kind: 'link_result',
  msg: { type: 'link_result', id: lk.remote_key, status }, originId: crypto.randomUUID(), summary: linkLabel(lk) });

// POST the exact bytes with the signature. { status, json }. Network errors throw.
async function post(url, body, header) {
  const u = await R.guardUrl(url);
  const r = await fetch(u.href, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    headers: { 'content-type': 'application/json; charset=utf-8', 'user-agent': 'giapha-federation', [SIG.HEADER]: header }, body });
  const text = await r.text().catch(() => '');
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json };
}
const MAX_TRIES = 12;
// A message the other server refused (or that never arrived after MAX_TRIES): the row is rejected; a refused proposal's
// pending row here goes too, so nothing waits for an answer that will not come.
async function refuseRow(pool, r, note) {
  await pool.query("update fed_outbox set status = 'rejected', result_note = $2, result_at = now() where id = $1", [r.id, note]);
  if (r.kind === 'link_proposal') await pool.query("delete from person_links where remote_key = $1 and b_remote_uri is not null and status = 'pending'", [r.origin_id]);
  return { refused: true, note };
}
// Sends one queued outbox row now. 'sent' | 'queued' (retried later by the hourly tick) | { refused, note }.
async function sendRow(pool, r) {
  let res = null;
  try { res = await post(`${r.home_url}/fed/inbox`, Buffer.from(r.body, 'utf8'), r.signature); } catch { res = null; }
  if (res && res.status >= 200 && res.status < 300) {
    await pool.query("update fed_outbox set status = 'sent', sent_at = now() where id = $1", [r.id]);
    return 'sent';
  }
  if (res && res.status >= 400 && res.status < 500 && res.status !== 429) return refuseRow(pool, r, res.json?.error || 'Máy chủ kia không nhận tin nhắn này.');
  if (Number(r.attempts || 0) + 1 >= MAX_TRIES) return refuseRow(pool, r, 'Không gửi được tới máy chủ kia.');
  await pool.query('update fed_outbox set attempts = attempts + 1, last_fail_at = now() where id = $1', [r.id]);
  return 'queued';
}
// Sends the queued link messages now (after a decision or a removal). Best effort: the hourly tick retries the rest.
async function sendQueued(pool) {
  const { rows } = await pool.query("select * from fed_outbox where status = 'queued' and kind in ('link_proposal', 'link_result', 'link_removed') order by id limit 50");
  for (const r of rows) await sendRow(pool, r).catch((e) => console.error('federation link send:', e.message));
}

// ---------- the receiving side: a message from another server (called by fed-inbox.js after the signature checks) ----------
// A proposal: the local person must be deceased and in a public tree that allows mirrors, not a copy; the other side is fetched
// again. Returns { ok, id } (201) or { ok, duplicate } (200).
async function acceptProposal(pool, origin, m) {
  const p = parsePersonUri(m.from_person_uri);
  if (!p || p.origin !== origin) throw new R.FedError(400, 'Người bên máy chủ kia không đúng.');
  const { rows: lr } = await pool.query(`select p.id, p.family_id, p.data, p.deleted, f.visibility, f.allow_mirrors, f.read_only
    from persons p join families f on f.id = p.family_id where p.uid = $1`, [m.to_person_uid]);
  const l = lr[0];
  if (!l || l.deleted || l.visibility !== 'public' || !l.allow_mirrors) throw new R.FedError(400, 'Người này không có trong dữ liệu.');
  const block = R.copyBlock(l); if (block) throw new R.FedError(409, block);
  if (!core.isDead(l.data || {})) throw new R.FedError(400, LIVING_MSG);
  const dup = await pool.query('select id from person_links where remote_key = $1 and remote_origin = $2', [m.id, origin]);
  if (dup.rows[0]) return { ok: true, duplicate: true };
  const other = await fetchPerson(origin, p.uid); // the other side, as its own server publishes it now
  const pair = await pool.query(`select id from person_links where status <> 'rejected' and a_remote_uri = $1 and b_family = $2 and b_person = $3`,
    [personUri(origin, p.uid), l.family_id, l.id]);
  if (pair.rowCount) throw new R.FedError(409, 'Người này đã liên kết với người bên kia.');
  const ins = await pool.query(
    `insert into person_links (a_remote_uri, b_family, b_person, status, reason, proposed_by, notice_until, remote_key, remote_origin, remote_name)
     values ($1, $2, $3, 'pending', $4, $5, $6, $7, $8, $9) on conflict do nothing returning id`,
    [personUri(origin, p.uid), l.family_id, l.id, fmt(m.note).slice(0, NOTE_MAX) || null, `máy chủ ${hostOf(origin)}`,
      new Date(Date.now() + NOTICE_MS), m.id, origin, other.name]);
  if (!ins.rows[0]) return { ok: true, duplicate: true };
  return { ok: true, id: ins.rows[0].id };
}

// The proposer's row gets the receiver's decision.
async function applyResult(pool, origin, m) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const lk = (await client.query('select * from person_links where remote_key = $1 and remote_origin = $2 and b_remote_uri is not null for update', [m.id, origin])).rows[0];
    if (!lk) throw new R.FedError(404, 'Không có liên kết này.');
    if (lk.status !== 'pending') { await client.query('commit'); return { ok: true, duplicate: true }; }
    await client.query('update person_links set status = $2, decided_at = now(), accepted_by = $3 where id = $1', [lk.id, m.status, `máy chủ ${hostOf(origin)}`]);
    if (m.status === 'accepted') await hist(client, lk.a_person, `Cùng một người với ${linkLabel(lk)}`, `máy chủ ${hostOf(origin)}`);
    await client.query('commit');
    return { ok: true };
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
}

// The other server removed its side: our row goes too (no reply needed).
async function applyRemoved(pool, origin, m) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const lk = (await client.query('select * from person_links where remote_key = $1 and remote_origin = $2 for update', [m.id, origin])).rows[0];
    if (lk) {
      await client.query('delete from person_links where id = $1', [lk.id]);
      if (lk.status === 'accepted') await hist(client, lk.a_person || lk.b_person, 'Liên kết với cây khác', `máy chủ ${hostOf(origin)}`);
    }
    await client.query('commit');
    return { ok: true };
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
}

// ---------- links.js hooks (claim-engine.js acceptLink, links-routes.js reject and remove) ----------
const isRemote = (lk) => !!(lk.a_remote_uri || lk.b_remote_uri);
// An accepted link (by a manager, or by the notice's end). The local person gets the history line; a receiving side answers.
async function onAccepted(q, lk, by) {
  const localPerson = lk.a_person || lk.b_person;
  if (lk.b_remote_uri) return; // the proposer's row: the decision came back from the receiver (applyResult)
  await hist(q, localPerson, `Cùng một người với ${linkLabel(lk)}`, by);
  await queueResult(q, lk, 'accepted');
}
async function onRejected(q, lk) { if (lk.a_remote_uri) await queueResult(q, lk, 'rejected'); }

// Removes a link with a remote side (either side's owner or admin). The other server gets link_removed.
async function removeRemote(pool, lk, by) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const local = lk.a_family ? lk.a_person : lk.b_person;
    await queue(client, { familyId: lk.a_family || lk.b_family, toOrigin: lk.remote_origin, kind: 'link_removed',
      msg: { type: 'link_removed', id: lk.remote_key }, originId: crypto.randomUUID(), summary: linkLabel(lk) });
    await client.query('delete from person_links where id = $1', [lk.id]);
    if (lk.status === 'accepted') await hist(client, local, 'Liên kết với cây khác', by);
    await client.query('commit');
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  await sendQueued(pool).catch(() => {});
}

// The remote links of one family (its side only), as the links list shows them: the caller shapes them with links-rules.
async function remoteRowsOf(pool, famId) {
  const { rows } = await pool.query(`select * from person_links where (a_family = $1 and b_remote_uri is not null)
     or (b_family = $1 and a_remote_uri is not null) order by id`, [famId]);
  return rows;
}

// ---------- routes ----------
// deps: { pool, who, famOf, H, HttpError, findFamily }. Mounted by server.js after the links routes.
function mount(app, deps) {
  const { pool, who, famOf, H, HttpError } = deps;
  const limiter = makeLimiter(PROJ_LIMIT.max, PROJ_LIMIT.windowMs);
  // The federation errors (R.FedError) become HTTP errors on these routes.
  const FH = (fn) => H(async (req, res) => {
    try { await fn(req, res); } catch (e) { if (e instanceof R.FedError) throw new HttpError(e.status, e.message); throw e; }
  });

  // The public projection of a deceased person, signed (the other server reads it to show and check the link).
  app.get('/fed/persons/:uid', FH(async (req, res) => {
    const hit = limiter.hit(req.ip);
    if (!hit.ok) { res.set('Retry-After', String(hit.retryAfterSec)); return res.status(429).json({ error: 'Quá nhiều yêu cầu. Thử lại sau.' }); }
    const own = ownOrigin();
    const body = own ? await personProjection(pool, req.params.uid) : null;
    if (!body) throw new HttpError(404, 'Không tìm thấy người này.');
    const text = JSON.stringify({ ...body, home: own });
    res.set('Cache-Control', 'no-store');
    res.set(SIG.HEADER, SIG.sign(text, await signingKey(pool), SIG.keyIdFor(own)));
    res.type('application/json; charset=utf-8').send(text);
  }));

  // A profile address of this server: the person's page (the single-page app keeps the view in the hash).
  app.get('/p/:uid', H(async (req, res) => {
    const { rows } = UUID_RE.test(String(req.params.uid))
      ? await pool.query('select p.id, f.id as fam, f.slug from persons p join families f on f.id = p.family_id where p.uid = $1 and not p.deleted', [req.params.uid])
      : { rows: [] };
    if (!rows[0]) throw new HttpError(404, 'Không tìm thấy người này.');
    const { id, slug } = rows[0];
    res.redirect(302, slug === 'duong' ? `/#person/${encodeURIComponent(id)}` : `/#/${encodeURIComponent(slug)}/person/${encodeURIComponent(id)}`);
  }));

  // The proposer's side: the family, the person (deceased, public tree) and the viewer's role. Copies take no links (copyBlock).
  async function proposerSide(req, b) {
    const fA = await famOf(req); const wA = await who(req, fA.id);
    const block = R.copyBlock(fA); if (block) throw new HttpError(409, block);
    if (!['owner', 'admin', 'curator', 'editor'].includes(wA.role)) throw new HttpError(wA.email || wA.code ? 403 : 401, 'Cần quyền biên tập ở cây này.');
    if (fA.visibility !== 'public' || !fA.allow_mirrors) throw new HttpError(403, 'Cây này cần công khai và cho phép sao lưu để liên kết với máy chủ khác.');
    if (!ownOrigin()) throw new HttpError(409, 'Máy chủ này chưa có địa chỉ công khai (PUBLIC_URL).');
    const { rows } = await pool.query('select id, uid, family_id, data, deleted from persons where id = $1', [String(b.person || '')]);
    const pa = rows[0];
    if (!pa || pa.deleted || pa.family_id !== fA.id) throw new HttpError(404, 'Không tìm thấy người ở cây này.');
    if (!core.isDead(pa.data || {})) throw new HttpError(400, LIVING_MSG);
    return { fA, wA, pa };
  }
  const remoteOf = (raw, own) => {
    const p = parsePersonUri(raw);
    if (!p) throw new HttpError(400, 'Cần đường dẫn người ở máy chủ khác, dạng https://<máy-chủ>/p/<mã>.');
    if (p.origin === own) throw new HttpError(400, 'Đó là người ở máy chủ này.');
    return p;
  };

  // Preview: the other side's person, as its server publishes it. Nothing is stored.
  app.post('/api/fed/links/preview', FH(async (req, res) => {
    const b = req.body || {};
    await proposerSide(req, b);
    const p = remoteOf(b.url, ownOrigin());
    const other = await fetchPerson(p.origin, p.uid);
    res.json({ ok: true, preview: { uri: personUri(p.origin, p.uid), host: hostOf(p.origin), name: other.name,
      years: yearsOf(other.data), family: fmt(other.family.name) } });
  }));

  // Confirm: stores our side as pending and queues the proposal to the other server. A refusal there removes the row again.
  app.post('/api/fed/links', FH(async (req, res) => {
    const b = req.body || {};
    const { fA, wA, pa } = await proposerSide(req, b);
    const own = ownOrigin();
    const p = remoteOf(b.url, own);
    const other = await fetchPerson(p.origin, p.uid);
    const uri = personUri(p.origin, p.uid);
    const dupe = await pool.query("select id from person_links where status <> 'rejected' and a_family = $1 and a_person = $2 and b_remote_uri = $3", [fA.id, pa.id, uri]);
    if (dupe.rowCount) throw new HttpError(409, 'Người này đã liên kết hoặc đang chờ máy chủ kia duyệt.');
    const msgId = crypto.randomUUID();
    const note = fmt(b.note).slice(0, NOTE_MAX);
    const client = await pool.connect();
    let linkId; let outId;
    try {
      await client.query('begin');
      linkId = (await client.query(
        `insert into person_links (a_family, a_person, b_remote_uri, status, reason, proposed_by, remote_key, remote_origin, remote_name)
         values ($1, $2, $3, 'pending', $4, $5, $6, $7, $8) returning id`,
        [fA.id, pa.id, uri, note || null, wA.name || wA.email || wA.editor || 'biên tập viên', msgId, p.origin, other.name])).rows[0].id;
      outId = await queue(client, { familyId: fA.id, toOrigin: p.origin, kind: 'link_proposal', summary: `${pa.data?.name || ''} → ${hostOf(p.origin)}`,
        msg: { type: 'link_proposal', id: msgId, from_person_uri: personUri(own, pa.uid), to_person_uid: p.uid, note } });
      await client.query('commit');
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
    const { rows: [row] } = await pool.query('select * from fed_outbox where id = $1', [outId]);
    const st = await sendRow(pool, row).catch(() => 'queued');
    if (st && st.refused) throw new HttpError(400, st.note); // the other server said no: sendRow removed the pending row
    res.status(201).json({ ok: true, id: linkId, status: 'pending', host: hostOf(p.origin), sent: st === 'sent' });
  }));
}

module.exports = { mount, checkShape, parsePersonUri, personUri, personProjection, fetchPerson, acceptProposal, applyResult, applyRemoved,
  onAccepted, onRejected, removeRemote, remoteRowsOf, isRemote, linkLabel, sendQueued, sendRow, queue, yearsOf, TYPES, NOTICE_MS };
