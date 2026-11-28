// Federation F1b routes (subscriber side; the logic is in fed-remote.js). All need a signed-in account.
//   POST /api/fed/follow/preview   { address }            -> the tree's name, its home and counts from the first page (nothing is saved)
//   POST /api/fed/follows          { address, mode }      -> 'follow' | 'mirror': creates the local read-only copy and syncs it
//   POST /api/families/:ref/follow/sync                    -> sync now (ignores the backoff)
'use strict';
const crypto = require('crypto');
const R = require('./fed-remote');
const { makeLimiter } = require('./elder-rules');

const ADD_LIMIT = makeLimiter(20, 60e3); // per IP, per minute: each call reads another server

function mount(app, deps) {
  const { pool, readSession, findFamily, H, HttpError } = deps;
  const HF = (fn) => H(async (req, res) => {
    try { await fn(req, res); } catch (e) { if (e instanceof R.FedError) throw new HttpError(e.status, e.message); throw e; }
  });
  const signedIn = (req) => { const s = readSession(req); if (!s?.email) throw new HttpError(401, 'Cần đăng nhập để theo dõi dòng họ ở máy chủ khác.'); return s; };
  const limited = (req) => { const hit = ADD_LIMIT.hit(req.ip); if (!hit.ok) throw new HttpError(429, 'Quá nhiều yêu cầu. Thử lại sau.'); };

  // The first page of the tree (verified), with the home's identity. address: parsed by R.parseAddress.
  async function firstPage(address) {
    const p = R.parseAddress(address);
    const wk = await R.fetchWellKnown(p.origin);
    let uid = p.uid;
    if (!uid) {
      const hit = wk.families.find((f) => f && f.slug === p.slug && UUID_OK(f.uid));
      if (!hit) throw new R.FedError(404, 'Máy chủ đó không có dòng họ công khai với tên này.');
      uid = hit.uid.toLowerCase();
    }
    const page = await R.fetchFeedPage({ home: wk.home, uid, since: 0, publicKey: wk.public_key });
    return { wk, uid, page };
  }
  const UUID_OK = (u) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(u));
  const countsOf = (items) => {
    const c = { people: 0, events: 0, stories: 0, sources: 0 };
    for (const it of items) if (!it.deleted) { if (it.kind === 'person') c.people++; else if (it.kind === 'event') c.events++; else if (it.kind === 'story') c.stories++; else if (it.kind === 'source') c.sources++; }
    return c;
  };

  app.post('/api/fed/follow/preview', HF(async (req, res) => {
    signedIn(req); limited(req);
    const { wk, uid, page } = await firstPage(req.body?.address);
    const { rows } = await pool.query('select 1 from families where uid = $1', [uid]);
    res.json({ home: wk.home, family: { uid, name: String(page.family?.name || '').slice(0, 80), slug: String(page.family?.slug || '') },
      counts: countsOf(page.items), more: page.next !== null, already_here: rows.length > 0 });
  }));

  app.post('/api/fed/follows', HF(async (req, res) => {
    const s = signedIn(req); limited(req);
    const mode = req.body?.mode;
    if (mode !== 'follow' && mode !== 'mirror') throw new HttpError(400, 'Chọn "Theo dõi" hoặc "Theo dõi và giữ bản sao".');
    const p = R.parseAddress(req.body?.address);
    const { wk, uid, page } = await firstPage(req.body?.address);
    const own = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
    if (own && new URL(own).host === new URL(wk.home).host) throw new HttpError(400, 'Đó là dòng họ trên máy chủ này.');
    const dup = await pool.query('select 1 from remote_follows where family_uid = $1 and mode = $2', [uid, mode]);
    if (dup.rows.length) throw new HttpError(409, 'Bạn đã theo dõi dòng họ này rồi.');
    const have = await pool.query('select 1 from families where uid = $1', [uid]);
    if (have.rows.length) throw new HttpError(409, 'Dòng họ này đã có trên máy chủ này.');

    // a free slug: the home's slug, or the slug with a number after it
    const base = String(page.family?.slug || p.slug || 'dong-ho').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 50) || 'dong-ho';
    let slug = null;
    for (let i = 0; i < 50 && !slug; i++) {
      const cand = i === 0 ? base : `${base}-${i + 1}`;
      const { rows } = await pool.query('select 1 from families where id = $1 or slug = $1', [cand]);
      if (!rows.length) slug = cand;
    }
    if (!slug) slug = `${base}-${crypto.randomBytes(3).toString('hex')}`;
    const name = String(page.family?.name || slug).slice(0, 80) || slug;

    const c = await pool.connect();
    let rowId;
    try {
      await c.query('begin');
      await c.query(`insert into families (id, slug, name, visibility, uid, remote_home, read_only, allow_mirrors) values ($1,$1,$2,'public',$3,$4,true,false)`,
        [slug, name, uid, wk.home]);
      const { rows: [row] } = await c.query(`insert into remote_follows (local_family_id, family_uid, home_url, home_key, mode, added_by, home_inbox)
        values ($1,$2,$3,$4,$5,$6,$7) returning id`, [slug, uid, wk.home, wk.public_key, mode, s.email, !!wk.inbox]);
      rowId = row.id;
      await c.query('commit');
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally { c.release(); }

    let synced = null; let warning = null;
    try { synced = await R.syncFollow(pool, (await pool.query('select * from remote_follows where id = $1', [rowId])).rows[0]); }
    catch (e) {
      warning = 'Đã thêm, nhưng chưa đồng bộ được. Sẽ thử lại sau.';
      await pool.query('update remote_follows set fail_count = fail_count + 1, last_fail_at = now() where id = $1', [rowId]);
      console.error('federation first sync failed:', e.message);
    }
    res.status(201).json({ ok: true, slug, mode, synced, warning });
  }));

  app.post('/api/families/:ref/follow/sync', HF(async (req, res) => {
    signedIn(req); limited(req);
    const f = await findFamily(req.params.ref);
    if (!f) throw new HttpError(404, 'Không tìm thấy dòng họ.');
    const { rows } = await pool.query('select * from remote_follows where local_family_id = $1 order by id limit 1', [f.id]);
    if (!rows.length) throw new HttpError(404, 'Dòng họ này không theo dõi máy chủ khác.');
    try {
      const st = await R.syncFollow(pool, rows[0]);
      res.json({ ok: true, ...st });
    } catch (e) {
      await pool.query('update remote_follows set fail_count = fail_count + 1, last_fail_at = now() where id = $1', [rows[0].id]);
      if (e instanceof R.FedError) throw new HttpError(e.status, e.message);
      throw e;
    }
  }));
}

module.exports = { mount };
