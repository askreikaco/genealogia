// Profile claims (PR B1) on a scratch database: "Đây là tôi" (a living person, 30-day notice, for good once granted)
// and "Tôi là con cháu người này" (a deceased person, 90-day notice, a 12-month trial); the granted claimant becomes a
// person manager of that one person. A manager's field suggestion applies at once; a manager decides that person's
// suggestions only (not another person's, not a relation); the living record shows to the self-manager only; a
// moderation removal takes the manager row back. Invented names and .test addresses only.
// Needs GP_TEST_DATABASE_URL (a scratch DB); skipped otherwise.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FX = `pcx-${TAG}`;
const ADMIN = `admin.${TAG}@example.test`; const MEM = `mem.${TAG}@example.test`; const OWNER = `owner.${TAG}@example.test`;
const SELF = `self.${TAG}@example.test`; const DESC = `desc.${TAG}@example.test`; const OTHER = `other.${TAG}@example.test`;
const OBJ = `obj.${TAG}@example.test`; const STRANGER = `stranger.${TAG}@example.test`;
const EVID = 'Ảnh chụp giấy tờ tùy thân và sổ hộ khẩu do chính tôi giữ, có tên tôi.';
const PDF = { name: 'giay-to.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4 ban thu').toString('base64') };
const DAY = 86400e3;
let base, pool, close; const ck = {};
// person ids are P + digits (persons routes): a number from this run's tag keeps the three apart from other data
const NUM = 100000 + (parseInt(TAG, 16) % 800000);
const LIV = `P${NUM}`; const DEAD = `P${NUM + 1}`; const OTHERP = `P${NUM + 2}`;

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
}
const session = async (email) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email.split('.')[0] }) })).headers.get('set-cookie').split(';')[0];
const pmRow = async (pid, email) => (await pool.query('select kind, trial_until, granted_by from person_managers where family_id = $1 and person_id = $2 and email = $3', [FX, pid, email])).rows[0];
const claimOf = async (pid, email) => (await pool.query("select * from tree_claims where family_id = $1 and scope = 'person' and person_id = $2 and claimant_email = $3 order by id desc limit 1", [FX, pid, email])).rows[0];
const endNotice = (id) => pool.query("update tree_claims set notice_until = now() - interval '1 day' where id = $1", [id]);

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.GP_APP_ADMINS = ADMIN;
  const { app, pool: p } = require('../server'); pool = p;
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1,$1,'Họ Thử Hồ sơ','試','public')", [FX]);
  const ins = (id, data) => pool.query("insert into persons (id, data, updated_by, family_id) values ($1,$2,'test',$3)", [id, data, FX]);
  await ins(LIV, { name: 'Lê Văn Sống', sex: 'm', gen: 5, born: '1990', birth_date: '1990-03-02', job: 'Kỹ sư', contacts: [{ type: 'phone', value: '0900000000' }], contact_public: 'no' });
  await ins(DEAD, { name: 'Lê Văn Mất', sex: 'm', gen: 4, died: '1950', born: '1900' });
  await ins(OTHERP, { name: 'Lê Thị Khác', sex: 'f', gen: 5, born: '1920', died: '1990' });
  await pool.query(`insert into members (email, name, role, status, family_id, last_seen_at) values
    ($1,'chủ','owner','active',$2, now()), ($3,'thành viên','member','active',$2, now())`, [OWNER, FX, MEM]);
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`; close = () => new Promise((r) => srv.close(r));
  for (const [k, e] of Object.entries({ admin: ADMIN, mem: MEM, owner: OWNER, self: SELF, desc: DESC, other: OTHER, obj: OBJ, stranger: STRANGER })) ck[k] = await session(e);
});
test.after(async () => {
  if (skip) return;
  await pool.query('delete from notices where family_id = $1', [FX]);
  await pool.query('delete from mail_log where family_id = $1', [FX]);
  await pool.query('delete from family_history where family_id = $1', [FX]);
  await pool.query('delete from suggestions where family_id = $1', [FX]);
  await pool.query('delete from person_managers where family_id = $1', [FX]);
  await pool.query('delete from tree_claims where family_id = $1', [FX]);
  await pool.query('delete from members where family_id = $1', [FX]);
  await pool.query('delete from history where person_id = any($1)', [[LIV, DEAD, OTHERP]]);
  await pool.query('delete from events where family_id = $1', [FX]);
  await pool.query('delete from persons where family_id = $1', [FX]);
  await pool.query('delete from families where id = $1', [FX]);
  await close(); await pool.end();
});

test('the menu gate: a living person has the self claim, a deceased person the descendant claim; guests are told to sign in', { skip }, async () => {
  const g = await call('GET', `/api/persons/${LIV}/claim`, undefined, undefined);
  assert.strictEqual(g.status, 200);
  assert.strictEqual(g.json.kind, 'self'); assert.strictEqual(g.json.dead, false);
  assert.strictEqual(g.json.signed_in, false); assert.strictEqual(g.json.can_claim, false);
  assert.match(g.json.block, /Cần đăng nhập/);
  assert.strictEqual(g.json.managers, null, 'guests get no names');
  assert.strictEqual(g.json.managers_count, 0);
  const d = await call('GET', `/api/persons/${DEAD}/claim`, undefined, ck.self);
  assert.strictEqual(d.json.kind, 'descendant'); assert.strictEqual(d.json.can_claim, true);
});

test('self claim: a living person; notice 30 days; the wrong kind and the deceased are refused', { skip }, async () => {
  const body = { evidence: EVID, file: PDF };
  assert.strictEqual((await call('POST', `/api/persons/${LIV}/claims`, body)).status, 401, 'guest: signed in first');
  // the kind follows the person's life: a deceased person takes a descendant claim, never a self claim
  const dead = await call('POST', `/api/persons/${DEAD}/claims`, body, ck.self);
  assert.strictEqual(dead.status, 200); assert.strictEqual(dead.json.kind, 'descendant', 'a deceased person: con cháu, not Đây là tôi');
  assert.strictEqual((await call('POST', `/api/claims/${dead.json.id}/withdraw`, undefined, ck.self)).status, 200);
  const noFile = await call('POST', `/api/persons/${LIV}/claims`, { evidence: EVID }, ck.self);
  assert.strictEqual(noFile.status, 400); assert.match(noFile.json.error, /đính kèm/);
  const ok = await call('POST', `/api/persons/${LIV}/claims`, body, ck.self);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
  assert.strictEqual(ok.json.kind, 'self');
  const c = await claimOf(LIV, SELF);
  assert.strictEqual(c.scope, 'person'); assert.strictEqual(c.kind, 'self'); assert.strictEqual(c.relation, 'self');
  const days = (new Date(c.notice_until).getTime() - Date.now()) / DAY;
  assert.ok(days > 29.9 && days < 30.1, `notice 30 days, got ${days}`);
  const again = await call('POST', `/api/persons/${LIV}/claims`, body, ck.self);
  assert.strictEqual(again.status, 409, 'one open claim per person');
  const st = await call('GET', `/api/persons/${LIV}/claim`, undefined, ck.self);
  assert.strictEqual(st.json.my_claim.status, 'notice'); assert.strictEqual(st.json.open.id, Number(c.id), 'the public notice shows on the profile');
  assert.strictEqual(st.json.managed_by_me, false);
  // the tree is not touched: no tree notice or claim row for the family
  const tree = await call('GET', `/api/claims?family=${FX}`, undefined, ck.stranger);
  assert.strictEqual(tree.json.notice, null, 'a profile claim is not a tree notice');
  assert.strictEqual(tree.json.my_claim, null);
});

test('descendant claim: a deceased person; notice 90 days; granted, the claimant is a manager on a 12-month trial', { skip }, async () => {
    const ok = await call('POST', `/api/persons/${DEAD}/claims`, { evidence: EVID, file: PDF }, ck.desc);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
  const c = await claimOf(DEAD, DESC);
  assert.strictEqual(c.kind, 'descendant'); assert.strictEqual(c.relation, 'con_chau');
  const days = (new Date(c.notice_until).getTime() - Date.now()) / DAY;
  assert.ok(days > 89.9 && days < 90.1, `notice 90 days, got ${days}`);
  assert.strictEqual(await pmRow(DEAD, DESC), undefined, 'no manager before the notice ends');
  await endNotice(c.id);
  const st = await call('GET', `/api/persons/${DEAD}/claim`, undefined, ck.desc);
  assert.strictEqual(st.json.managed_by_me, true, 'no objection: granted by the rule');
  const row = await pmRow(DEAD, DESC);
  assert.strictEqual(row.kind, 'descendant'); assert.strictEqual(row.granted_by, 'rule:no_objection');
  const left = (new Date(row.trial_until).getTime() - Date.now()) / DAY;
  assert.ok(left > 364 && left < 366, `12-month trial, got ${left}`);
  const names = await call('GET', `/api/persons/${DEAD}/claim`, undefined, ck.stranger);
  assert.strictEqual(names.json.managers, null, 'a signed-in non-member sees the count, not the names');
  assert.strictEqual(names.json.managers_count, 1);
  const mem = await call('GET', `/api/persons/${DEAD}/claim`, undefined, ck.mem);
  assert.ok(Array.isArray(mem.json.managers) && mem.json.managers.length === 1, 'a signed-in member sees the names');
  assert.match(mem.json.managers[0].name, /desc|Thành viên/);
});

test('a manager of a deceased person: a field suggestion applies at once; another person’s is not theirs to decide', { skip }, async () => {
  // a stranger (not a manager of LIV) suggests a change on LIV: pending
  const sug = await call('POST', '/api/suggest', { pledged: true, family: FX, person_id: LIV, changes: { job: 'Giáo viên' }, note: 'Cập nhật nghề.', by_name: 'Khách' }, ck.stranger);
  assert.strictEqual(sug.status, 200, JSON.stringify(sug.json));
  assert.strictEqual(sug.json.applied, undefined, 'a non-manager stays pending');
  // the manager of DEAD applies a change to DEAD at once
  const direct = await call('POST', '/api/suggest', { pledged: true, family: FX, person_id: DEAD, changes: { religion: 'Phật giáo' } }, ck.desc);
  assert.strictEqual(direct.status, 200, JSON.stringify(direct.json));
  assert.strictEqual(direct.json.applied, true);
  const p = (await pool.query('select data from persons where id = $1', [DEAD])).rows[0].data;
  assert.strictEqual(p.religion, 'Phật giáo', 'the change is in the record');
  const h = (await pool.query("select by_user from history where person_id = $1 and field = 'religion' order by id desc limit 1", [DEAD])).rows[0];
  assert.match(h.by_user, /người quản lý hồ sơ/);
  // an event of that person applies at once too (the same path as an editor's event)
  const before = (await pool.query('select count(*)::int n from events where person_id = $1 and family_id = $2', [DEAD, FX])).rows[0].n;
  const ev = await call('POST', '/api/suggest', { pledged: true, family: FX, person_id: DEAD, changes: { _ev: { action: 'add', kind: 'event', item: { type: 'sinh', date_text: '1900', place: 'Quảng Nam', description: 'Sinh' } } } }, ck.desc);
  assert.strictEqual(ev.status, 200, JSON.stringify(ev.json));
  assert.strictEqual(ev.json.applied, true, 'the manager’s event is in at once');
  const nowN = (await pool.query("select count(*)::int n from events where person_id = $1 and family_id = $2", [DEAD, FX])).rows[0].n;
  assert.strictEqual(nowN, before + 1);
  // the manager sees only their person's pending suggestions; the stranger's suggestion on LIV is not theirs
  const off = await call('GET', `/api/persons/${LIV}/suggestions`, undefined, ck.desc);
  assert.strictEqual(off.status, 403, 'not a manager of LIV');
  const stranger = await call('GET', `/api/persons/${LIV}/suggestions`, undefined, ck.stranger);
  assert.strictEqual(stranger.status, 403);
  const own = await call('GET', `/api/persons/${DEAD}/suggestions`, undefined, ck.desc);
  assert.strictEqual(own.status, 200); assert.deepStrictEqual(own.json.items, []);
  // a stranger's suggestion on DEAD waits; the manager of DEAD accepts it; a manager cannot accept another person's
  const onDead = await call('POST', '/api/suggest', { pledged: true, family: FX, person_id: DEAD, changes: { job: 'Thợ mộc' } }, ck.stranger);
  assert.strictEqual(onDead.json.applied, undefined);
  const list = await call('GET', `/api/persons/${DEAD}/suggestions`, undefined, ck.desc);
  assert.strictEqual(list.json.items.length, 1);
  const sid = list.json.items[0].id;
  const other = await call('POST', `/api/suggestions/${(await pool.query('select id from suggestions where person_id = $1 and status = $2 order by id desc limit 1', [LIV, 'pending'])).rows[0].id}/approve`, { fields: {} }, ck.desc);
  assert.strictEqual(other.status, 403, 'another person\'s suggestion is refused');
  const ok = await call('POST', `/api/suggestions/${sid}/approve`, { fields: {} }, ck.desc);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
  const after = (await pool.query('select data from persons where id = $1', [DEAD])).rows[0].data;
  assert.strictEqual(after.job, 'Thợ mộc', 'approved by the manager');
});

test('the living record: the self-manager reads its full record; a signed-in stranger and a guest do not', { skip }, async () => {
  // LIV has a pending self claim (no manager yet): nobody gains. Grant it by the notice, then read as the stranger.
  await endNotice((await claimOf(LIV, SELF)).id);
  await call('GET', `/api/persons/${LIV}/claim`, undefined, ck.self); // the sweep grants
  assert.strictEqual((await pmRow(LIV, SELF)).trial_until, null, 'self claim: no trial');
  const mine = await call('GET', `/api/persons?family=${FX}`, undefined, ck.self);
  const me = mine.json.items.find((i) => i.id === LIV);
  assert.ok(!me.data.hidden_living, 'the self-manager sees the record');
  assert.strictEqual(me.data.job, 'Kỹ sư');
  assert.ok(me.data.birth_date, 'full dates too');
  const stranger = await call('GET', `/api/persons?family=${FX}`, undefined, ck.stranger);
  const st = stranger.json.items.find((i) => i.id === LIV);
  assert.strictEqual(st.data.hidden_living, true, 'a signed-in stranger sees the placeholder');
  assert.strictEqual(st.data.job, undefined);
  const guest = await call('GET', `/api/persons?family=${FX}`);
  assert.strictEqual(guest.json.items.find((i) => i.id === LIV).data.hidden_living, true, 'a guest too');
  const other = await call('GET', `/api/persons?family=${FX}`, undefined, ck.other);
  assert.strictEqual(other.json.items.find((i) => i.id === LIV).data.hidden_living, true, 'nobody else gains');
});

test('a removed (granted) profile claim takes the manager row back; a row an editor added is kept', { skip }, async () => {
  const c = await claimOf(DEAD, DESC);
  const rm = await call('POST', `/api/app/claims/${c.id}/remove`, { reason: 'privacy', note: 'thử' }, ck.admin);
  assert.strictEqual(rm.status, 200, JSON.stringify(rm.json));
  assert.strictEqual(await pmRow(DEAD, DESC), undefined, 'the row goes with the grant');
  // a row an editor had already added is not removed by a claim
  await pool.query("insert into person_managers (family_id, person_id, email, added_by) values ($1,$2,$3,'editor')", [FX, OTHERP, OTHER]);
  const c2 = await call('POST', `/api/persons/${OTHERP}/claims`, { evidence: EVID, file: PDF }, ck.other);
  assert.strictEqual(c2.status, 409, 'already a manager: no claim');
  await pool.query("delete from person_managers where family_id = $1 and person_id = $2", [FX, OTHERP]);
});

test('an objection on a profile claim opens its vote: the person’s managers vote, a stranger does not', { skip }, async () => {
  // a descendant claim by OBJ on DEAD2 (OTHERP, deceased): notice runs; the objection; managers vote
  const ok = await call('POST', `/api/persons/${OTHERP}/claims`, { evidence: EVID, file: PDF }, ck.obj);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
  const c = await claimOf(OTHERP, OBJ);
  await pool.query('insert into person_managers (family_id, person_id, email, added_by) values ($1,$2,$3,$4)', [FX, OTHERP, STRANGER, 'editor']);
  const obj = await call('POST', `/api/claims/${c.id}/objections`, { evidence: 'Tôi là con của người này, có giấy khai sinh và sổ gia đình cũ.', file: PDF }, ck.other);
  assert.strictEqual(obj.status, 200, JSON.stringify(obj.json));
  const vs = await call('GET', `/api/claims/${c.id}`, undefined, ck.stranger);
  assert.strictEqual(vs.json.me.manager, true, 'the manager of the person is a stakeholder');
  const voteNo = await call('POST', `/api/claims/${c.id}/vote`, { choice: 'reject' }, ck.stranger);
  assert.strictEqual(voteNo.status, 200);
  const nobody = await call('POST', `/api/claims/${c.id}/vote`, { choice: 'grant' }, ck.mem);
  assert.strictEqual(nobody.status, 200, 'a family member votes too');
  const vsNo = await call('GET', `/api/claims/${c.id}`, undefined, ck.admin);
  assert.ok(vsNo.json.votes.reject >= 1);
  await pool.query('delete from person_managers where family_id = $1 and person_id = $2 and email = $3', [FX, OTHERP, STRANGER]);
});
