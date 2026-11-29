// Federation F0 routes (server-identity.js keeps the key; migrations/048 the columns).
//   GET    /.well-known/giapha          (and the same document at /fed/server, for hosts whose proxy 404s .well-known)
//                                       public, cached 1 h: software, version, server_url (PUBLIC_URL), public_key (PEM),
//                                       feed (null until F1), moved: [{ uid, slug, moved_to }] for families that moved away,
//                                       families: [{ uid, slug, name }] for the trees a server may copy (F1b)
//                                       inbox: the góp ý address of this server (F2)
//   POST   /api/families/:ref/moved     Chủ họ or Người quản lý: { url } (https) = where the tree moved; everyone sees the notice
//   DELETE /api/families/:ref/moved     the same people: "Huỷ chuyển"
//   GET    /fed/families/:uid/feed?since=&limit=   the signed public feed of one tree (fed-feed.js). Served only when the
//                                       tree is public AND allow_mirrors; anything else is 404. Signed: GP-Signature (fed-sign.js)
//   POST   /api/families/:ref/mirrors   Chủ họ or Người quản lý: { allow: true|false } (allow_mirrors)
// The well-known response never reflects the Host header (it is cached): server_url is PUBLIC_URL or null.
'use strict';
const { publicKeyPem, signingKey } = require('./server-identity');
const SIG = require('./fed-sign');
const FF = require('./fed-feed');
const { makeLimiter } = require('./elder-rules');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FEED_LIMIT = { max: 60, windowMs: 60e3 }; // per IP, per minute

const MAX_URL = 300;
const isTop = (r) => r === 'owner' || r === 'admin';
const ownOrigin = () => { const s = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, ''); return s || null; };

// An address of another server: https only, no login, at most 300 characters, and not this server itself.
function checkMovedUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > MAX_URL) return { error: 'Cần địa chỉ https của máy chủ mới (tối đa 300 ký tự).' };
  let u; try { u = new URL(s); } catch { return { error: 'Địa chỉ không hợp lệ.' }; }
  if (u.protocol !== 'https:' || u.username || u.password) return { error: 'Chỉ nhận địa chỉ https, không kèm tên đăng nhập.' };
  const own = ownOrigin();
  if (own && u.host === new URL(own).host) return { error: 'Đó là chính máy chủ này.' };
  return { url: u.href };
}

// deps: { pool, who, findFamily, H, HttpError, getVersion }
function mount(app, deps) {
  const { pool, who, findFamily, H, HttpError, getVersion } = deps;

  // One handler, two paths: the same bytes, the same cache header, the same key (other servers fall back to /fed/server, fed-remote.js).
  app.get(['/.well-known/giapha', '/fed/server'], H(async (req, res) => {
    const public_key = await publicKeyPem(pool);
    const { rows } = await pool.query("select uid, slug, moved_to from families where moved_to is not null and visibility <> 'private' order by slug");
    // families: the trees a server may copy (public and allow_mirrors) so "@slug@host" resolves to a uid (F1b)
    const fams = await pool.query("select uid, slug, name from families where visibility = 'public' and allow_mirrors and not read_only order by slug");
    res.set('Cache-Control', 'public, max-age=3600');
    const home = ownOrigin();
    res.json({ software: 'genealogia', version: getVersion(), server_url: home, public_key,
      feed: home ? `${home}/fed/families/{uid}/feed` : null,
      inbox: home ? `${home}/fed/inbox` : null, // F2: góp ý from other servers (fed-inbox.js)
      moved: rows.map((r) => ({ uid: r.uid, slug: r.slug, moved_to: r.moved_to })),
      families: fams.rows.map((r) => ({ uid: r.uid, slug: r.slug, name: r.name })) });
  }));

  async function managerOf(req, ref) {
    const f = await findFamily(ref);
    if (!f) throw new HttpError(404, 'Không tìm thấy dòng họ.');
    const w = await who(req, f.id);
    if (!isTop(w.role)) {
      if (w.email || w.code) throw new HttpError(403, 'Chỉ Chủ họ hoặc Người quản lý mới chuyển được dòng họ.');
      throw new HttpError(401, 'Cần đăng nhập để chuyển dòng họ.');
    }
    return f;
  }

  const feedLimiter = makeLimiter(FEED_LIMIT.max, FEED_LIMIT.windowMs);
  app.get('/fed/families/:uid/feed', H(async (req, res) => {
    const hit = feedLimiter.hit(req.ip);
    if (!hit.ok) { res.set('Retry-After', String(hit.retryAfterSec)); return res.status(429).json({ error: 'Quá nhiều yêu cầu. Thử lại sau.' }); }
    const home = ownOrigin();
    if (!home || !UUID_RE.test(String(req.params.uid))) throw new HttpError(404, 'Không tìm thấy dòng họ.');
    const { rows } = await pool.query('select id, uid, slug, name, visibility, allow_mirrors from families where uid = $1', [req.params.uid]);
    const f = rows[0];
    if (!f || f.visibility !== 'public' || !f.allow_mirrors) throw new HttpError(404, 'Không tìm thấy dòng họ.');
    const since = req.query.since === undefined ? '0' : String(req.query.since);
    if (!/^\d{1,15}$/.test(since)) throw new HttpError(400, 'since: cursor không hợp lệ.');
    const limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new HttpError(400, 'limit: từ 1 đến 200.');
    const page = await FF.feedPage(pool, f, { since: Number(since), limit, home });
    const body = JSON.stringify(page);
    res.set('Cache-Control', 'no-store');
    res.set(SIG.HEADER, SIG.sign(body, await signingKey(pool), SIG.keyIdFor(home)));
    res.type('application/json; charset=utf-8').send(body);
  }));

  app.post('/api/families/:ref/mirrors', H(async (req, res) => {
    const f = await managerOf(req, req.params.ref);
    if (typeof req.body?.allow !== 'boolean') throw new HttpError(400, 'Cần bật hoặc tắt (allow: true/false).');
    await pool.query('update families set allow_mirrors = $2 where id = $1', [f.id, req.body.allow]);
    res.json({ ok: true, allow_mirrors: req.body.allow });
  }));

  app.post('/api/families/:ref/moved', H(async (req, res) => {
    const f = await managerOf(req, req.params.ref);
    const u = checkMovedUrl(req.body?.url);
    if (u.error) throw new HttpError(400, u.error);
    const { rows } = await pool.query('update families set moved_to = $2, moved_at = now() where id = $1 returning moved_to, moved_at', [f.id, u.url]);
    res.json({ ok: true, moved_to: rows[0].moved_to, moved_at: rows[0].moved_at });
  }));

  app.delete('/api/families/:ref/moved', H(async (req, res) => {
    const f = await managerOf(req, req.params.ref);
    await pool.query('update families set moved_to = null, moved_at = null where id = $1', [f.id]);
    res.json({ ok: true });
  }));
}

module.exports = { mount, checkMovedUrl, UUID_RE };
