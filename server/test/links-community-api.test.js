// Join links decided by community rules (PR B2) on a scratch database: a tree with no manager has a 30-day public notice;
// a member of either tree may object; no objection at the end of the notice -> accepted by rule 'no_objection'; an
// objection keeps the link pending until a manager of the receiving tree decides; an app admin decides no link. Invented names only.
// Needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... npm test (skipped otherwise).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FA = `lca-${TAG}`; const FB = `lcb-${TAG}`; const FC = `lcc-${TAG}`;
const ED = `ed.${TAG}@example.test`; const MB = `mb.${TAG}@example.test`; const OUT = `out.${TAG}@example.test`;
const OWNER_B = `ob.${TAG}@example.test`; const OWNER_C = `oc.${TAG}@example.test`; const ADMIN = `app.${TAG}@example.test`;
let base, pool, close; const ck = {}; const P = {}; const LK = {};
const nid = () => 'N' + crypto.randomUUID().slice(0, 13);
const REASON = 'Cùng tên, cùng năm sinh, và cùng cha mẹ theo sổ cũ.';

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
}
const session = async (email) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email }) })).headers.get('set-cookie').split(';')[0];
const expire = (id) => pool.query("update person_links set notice_until = now() - interval '1 minute' where id = $1", [id]);
const itemOf = (json, id) => json.items.find((x) => x.id === id);

test.before(async () => {
  if (skip) return;
  process.env.GP_APP_ADMINS = ADMIN;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server'); pool = p;
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1,$1,'Họ Trần Thử','陳','public'), ($2,$2,'Họ Đỗ Thử','杜','private'), ($3,$3,'Họ Ngô Thử','吳','public')", [FA, FB, FC]);
  Object.assign(P, { wifeA: nid(), daughterB: nid(), manA: nid(), manB: nid(), oldA: nid(), oldC: nid() });
  const ins = (id, data, fam) => pool.query("insert into persons (id, data, updated_by, family_id) values ($1,$2,'test',$3)", [id, data, fam]);
  await ins(P.wifeA, { name: 'Đỗ Thị Hạnh', sex: 'f', born: '1968' }, FA);
  await ins(P.daughterB, { name: 'Đỗ Thị Hạnh', sex: 'f', born: '1968' }, FB);
  await ins(P.manA, { name: 'Trần Văn Lộc', sex: 'm' }, FA);
  await ins(P.manB, { name: 'Đỗ Văn Lộc', sex: 'm' }, FB);
  await ins(P.oldA, { name: 'Trần Văn Cụ', sex: 'm', died: '1899' }, FA);
  await ins(P.oldC, { name: 'Ngô Văn Cụ', sex: 'm', died: '1899' }, FC);
  // Tree A: an editor (ED) and a public guest's view. Tree B: no owner or admin, a member (MB). Tree C: an owner.
  await pool.query(`insert into members (email, name, role, status, family_id) values
    ($1,'ed','editor','active',$4), ($1,'ed','member','active',$5), ($2,'mb','member','active',$5),
    ($3,'ob','owner','active',$6)`, [ED, MB, OWNER_B, FA, FB, FC]);
  await pool.query("insert into members (email, name, role, status, family_id) values ($1,'oc','owner','active',$2)", [OWNER_C, FC]);
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`; close = () => new Promise((r) => srv.close(r));
  ck.ed = await session(ED); ck.mb = await session(MB); ck.out = await session(OUT); ck.admin = await session(ADMIN); ck.oc = await session(OWNER_C);
  ck.ob = await session(OWNER_B);
});
test.after(async () => {
  if (skip) return;
  await pool.query('delete from person_links where a_family = any($1) or b_family = any($1)', [[FA, FB, FC]]);
  await pool.query('delete from members where family_id = any($1)', [[FA, FB, FC]]);
  await pool.query('delete from history where person_id = any($1)', [Object.values(P)]);
  await pool.query('delete from persons where id = any($1)', [Object.values(P)]);
  await pool.query('delete from families where id = any($1)', [[FA, FB, FC]]);
  await close(); await pool.end();
});

test('a tree with no manager: the proposal is pending with a 30-day notice, shown on both profiles', { skip }, async () => {
  const r = await call('POST', '/api/links', { family: FA, person: P.wifeA, other_family: FB, other_person: P.daughterB, reason: 'cùng tên' }, ck.ed);
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.status, 'pending'); LK.wifeB = r.json.id;
  const row = (await pool.query('select notice_until, accepted_by from person_links where id=$1', [LK.wifeB])).rows[0];
  const days = (new Date(row.notice_until).getTime() - Date.now()) / 86400e3;
  assert.ok(days > 29.9 && days <= 30.01, `notice ${days} days`); assert.equal(row.accepted_by, null);
  const fa = await call('GET', `/api/links?family=${FA}`, undefined, ck.ed);
  const ia = itemOf(fa.json, LK.wifeB); assert.equal(ia.stage, 'notice'); assert.equal(ia.objectable, true, 'a signed-in member of the other tree may object');
  const fb = await call('GET', `/api/links?family=${FB}`, undefined, ck.mb);
  const ib = itemOf(fb.json, LK.wifeB);
  assert.equal(ib.stage, 'notice', 'the receiving tree sees the same notice'); assert.equal(ib.hidden, true, 'the living other side is not named to a non-member');
  assert.equal(ib.other_name, '');  assert.equal(ib.objectable, true, 'a member of the receiving tree may object');
  const g = await call('GET', `/api/links?family=${FA}`, undefined, ck.out);
  assert.equal(itemOf(g.json, LK.wifeB), undefined, 'a guest cannot read the private tree B: the link does not name it');
});

test('an outsider cannot object; a short reason is refused; a member objects once', { skip }, async () => {
  const no = await call('POST', `/api/links/${LK.wifeB}/object`, { reason: REASON }, ck.out);
  assert.equal(no.status, 403, JSON.stringify(no.json));
  const anon = await call('POST', `/api/links/${LK.wifeB}/object`, { reason: REASON });
  assert.equal(anon.status, 401);
  const short = await call('POST', `/api/links/${LK.wifeB}/object`, { reason: 'quá ngắn' }, ck.mb);
  assert.equal(short.status, 409); assert.match(short.json.error, /20 ký tự/);
  const ok = await call('POST', `/api/links/${LK.wifeB}/object`, { reason: REASON }, ck.mb);
  assert.equal(ok.status, 200, JSON.stringify(ok.json)); assert.equal(ok.json.objections, 1);
  const again = await call('POST', `/api/links/${LK.wifeB}/object`, { reason: REASON }, ck.mb);
  assert.equal(again.status, 409); assert.match(again.json.error, /Bạn đã góp ý/);
});

test('no objection at the end of the notice: accepted by rule no_objection, history on both persons', { skip }, async () => {
  const r = await call('POST', '/api/links', { family: FA, person: P.manA, other_family: FB, other_person: P.manB, reason: 'cùng sổ' }, ck.ed);
  assert.equal(r.json.status, 'pending'); LK.manB = r.json.id;
  await expire(LK.manB);
  const g = await call('GET', `/api/links?family=${FA}`, undefined, ck.ed); // lazy settle on read
  const row = (await pool.query('select status, accepted_by from person_links where id=$1', [LK.manB])).rows[0];
  assert.equal(row.status, 'accepted'); assert.equal(row.accepted_by, 'rule:no_objection');
  assert.equal(itemOf(g.json, LK.manB).status, 'accepted');
  const h = await pool.query("select count(*)::int n from history where field='lien_ket' and person_id = any($1)", [[P.manA, P.manB]]);
  assert.equal(h.rows[0].n, 2);
});

test('an objection stays pending after the notice; a manager of the receiving tree decides', { skip }, async () => {
  await expire(LK.wifeB);
  const g = await call('GET', `/api/links?family=${FB}`, undefined, ck.mb);
  const i = itemOf(g.json, LK.wifeB);
  assert.equal(i.status, 'pending', 'not accepted by the rule: an objection is on it'); assert.equal(i.stage, 'objected');
  assert.equal(i.can_decide, false, 'no manager yet: nobody decides');
  const early = await call('POST', `/api/links/${LK.wifeB}/accept`, undefined, ck.mb);
  assert.equal(early.status, 403, 'a member of the receiving tree cannot decide');
  const admin = await call('POST', `/api/links/${LK.wifeB}/accept`, undefined, ck.admin);
  assert.equal(admin.status, 403, 'an app admin decides no link');
  await pool.query("insert into members (email, name, role, status, family_id) values ($1,'ob','owner','active',$2)", [OWNER_B, FB]);
  const mg = await call('GET', `/api/links?family=${FB}`, undefined, ck.ob);
  assert.equal(itemOf(mg.json, LK.wifeB).can_decide, true, 'the manager sees it to decide');
  const ok = await call('POST', `/api/links/${LK.wifeB}/accept`, undefined, ck.ob);
  assert.equal(ok.status, 200, JSON.stringify(ok.json)); assert.equal(ok.json.status, 'accepted');
  const row = (await pool.query('select accepted_by from person_links where id=$1', [LK.wifeB])).rows[0];
  assert.ok(row.accepted_by && row.accepted_by !== 'rule:no_objection', 'the manager who decided is recorded, not the rule');
});

test('a tree with a manager: the notice ending does not accept the link; the manager decides', { skip }, async () => {
  const r = await call('POST', '/api/links', { family: FA, person: P.oldA, other_family: FC, other_person: P.oldC, reason: 'cùng giỗ' }, ck.ed);
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.status, 'pending'); LK.oldC = r.json.id;
  await expire(LK.oldC);
  const g = await call('GET', `/api/links?family=${FA}`, undefined, ck.ed);
  assert.equal(itemOf(g.json, LK.oldC).status, 'pending', 'a manager of the receiving tree is there: no rule acceptance');
  assert.equal(itemOf(g.json, LK.oldC).stage, 'manager');
  const off = await call('POST', `/api/links/${LK.oldC}/object`, { reason: REASON }, ck.mb);
  assert.equal(off.status, 403, 'not a member of either tree');
  const dec = await call('POST', `/api/links/${LK.oldC}/accept`, undefined, ck.oc);
  assert.equal(dec.status, 200, JSON.stringify(dec.json));
});
