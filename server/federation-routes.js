// Federation F0 routes (server-identity.js keeps the key; migrations/048 the columns).
//   GET    /.well-known/giapha          public, cached 1 h: software, version, server_url (PUBLIC_URL), public_key (PEM),
//                                       feed (null until F1), moved: [{ uid, slug, moved_to }] for families that moved away
//   POST   /api/families/:ref/moved     Chủ họ or Người quản lý: { url } (https) = where the tree moved; everyone sees the notice
//   DELETE /api/families/:ref/moved     the same people: "Huỷ chuyển"
// The well-known response never reflects the Host header (it is cached): server_url is PUBLIC_URL or null.
'use strict';
const { publicKeyPem } = require('./server-identity');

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

  app.get('/.well-known/giapha', H(async (req, res) => {
    const public_key = await publicKeyPem(pool);
    const { rows } = await pool.query("select uid, slug, moved_to from families where moved_to is not null and visibility <> 'private' order by slug");
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ software: 'genealogia', version: getVersion(), server_url: ownOrigin(), public_key, feed: null,
      moved: rows.map((r) => ({ uid: r.uid, slug: r.slug, moved_to: r.moved_to })) });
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

module.exports = { mount, checkMovedUrl };
