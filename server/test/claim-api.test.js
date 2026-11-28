// Nhận quản lý API on a scratch database, community rules: a claim needs a relation, evidence (40+ characters) and a
// file; a 90-day public notice; an objection with evidence opens a stakeholder vote; the vote is tallied when it ends
// (reject with a quorum and a majority removes the claim; grant otherwise); a grant is a 12-month trial as Người quản lý;
// a recall during the trial returns the membership; the trial ends; moderation removes only for illegal or privacy.
// No app-admin approval or rejection route exists. Invented names and .test addresses only.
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
const FC = `cmc-${TAG}`; const FD = `cmd-${TAG}`; const FJ = `cmj-${TAG}`;
const ADMIN = `admin.${TAG}@example.test`; const ASKER = `asker.${TAG}@example.test`; const ASKER2 = `asker2.${TAG}@example.test`;
const ASKER3 = `asker3.${TAG}@example.test`; const MEM1 = `mem1.${TAG}@example.test`; const MEM2 = `mem2.${TAG}@example.test`;
const OLD = `old.${TAG}@example.test`; const OBJ = `obj.${TAG}@example.test`; const STRANGER = `stranger.${TAG}@example.test`;
const JOINER = `joiner.${TAG}@example.test`; const PENDING = `pending.${TAG}@example.test`;
const ALL_FAMS = [FC, FD, FJ];
const EVID = 'Sổ gia phả bản chép tay, trang 3, năm 1960 do ông nội viết lại.';
const PDF = { name: 'so-gia-pha.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4 ban thu').toString('base64') };
let base, pool, close; const ck = {}; const P = {};
const nid = () => 'N' + crypto.randomUUID().slice(0, 13);

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer()); const text = buf.toString('utf8'); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, buf };
}
const session = async (email) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email.split('.')[0] }) })).headers.get('set-cookie').split(';')[0];
const claimOf = async (fam, email) => (await pool.query('select * from tree_claims where family_id = $1 and claimant_email = $2 order by id desc limit 1', [fam, email])).rows[0];
const endVote = (id) => pool.query("update tree_claims set vote_until = now() - interval '1 day' where id = $1", [id]);
const endNotice = (id) => pool.query("update tree_claims set notice_until = now() - interval '1 day' where id = $1", [id]);
const memberOf = async (fam, email) => (await pool.query('select role, status from members where family_id = $1 and email = $2', [fam, email])).rows[0];

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.GP_APP_ADMINS = ADMIN;
  const { app, pool: p } = require('../server'); pool = p;
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1,$1,'Họ Đỗ Thử','杜','public'), ($2,$2,'Họ Vương Thử','王','public'), ($3,$3,'Họ Hồ Thử','胡','public')", [FC, FD, FJ]);
  Object.assign(P, { joinPerson: nid(), joinTarget: nid() });
  const ins = (id, data, fam) => pool.query("insert into persons (id, data, updated_by, family_id) values ($1,$2,'test',$3)", [id, data, fam]);
  await ins(P.joinPerson, { name: 'Hồ Thị Nối', sex: 'f' }, FJ);
  await ins(P.joinTarget, { name: 'Hồ Thị Nối', sex: 'f' }, FC);
  // FC: only the reference owner (a system account): unowned; two active members are the stakeholders.
  // FD: one owner not seen for over a year: abandoned. FJ: a join link is decided in the last test.
  await pool.query(`insert into members (email, name, role, status, family_id, last_seen_at) values
    ('reference@giapha.invalid','ref','owner','active',$1,null),
    ($2,'thành viên 1','member','active',$1, now()),
    ($3,'biên tập','editor','active',$1, now()),
    ($4,'cũ','owner','active',$5, now() - interval '400 days'),
    ($6,'chủ','owner','active',$7, now()),
    ($8,'biên tập','editor','active',$7, now())`, [FC, MEM1, MEM2, OLD, FD, ADMIN, FJ, JOINER]);
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`; close = () => new Promise((r) => srv.close(r));
  const who = { admin: ADMIN, asker: ASKER, asker2: ASKER2, asker3: ASKER3, mem1: MEM1, mem2: MEM2, old: OLD, obj: OBJ, stranger: STRANGER, joiner: JOINER };
  for (const k of Object.keys(who)) ck[k] = await session(who[k]);
});
test.after(async () => {
  if (skip) return;
  await pool.query('delete from person_links where a_family = any($1) or b_family = any($1)', [ALL_FAMS]);
  await pool.query('delete from notices where family_id = any($1)', [ALL_FAMS]);
  await pool.query('delete from mail_log where family_id = any($1)', [ALL_FAMS]);
  await pool.query('delete from family_history where family_id = any($1)', [ALL_FAMS]);
  await pool.query('delete from tree_claims where family_id = any($1)', [ALL_FAMS]);
  await pool.query('delete from members where family_id = any($1)', [ALL_FAMS]);
  await pool.query('delete from history where person_id = any($1)', [Object.values(P)]);
  await pool.query('delete from persons where id = any($1)', [Object.values(P)]);
  await pool.query('delete from families where id = any($1)', [ALL_FAMS]);
  await close(); await pool.end();
});

test('unowned tree (reference owner only): the state is unowned; a signed-in stranger may claim; signed out may not', { skip }, async () => {
  const g = await call('GET', `/api/claims?family=${FC}`, undefined, ck.asker);
  assert.equal(g.status, 200, JSON.stringify(g.json));
  assert.equal(g.json.state, 'unowned'); assert.equal(g.json.can_claim, true); assert.equal(g.json.notice, null);
  assert.equal((await call('GET', `/api/claims?family=${FC}`)).json.can_claim, false, 'signed out: cannot claim');
});

test('the gate: a relation, evidence of 40+ characters and a file; each missing part is refused with its reason', { skip }, async () => {
  assert.match((await call('POST', `/api/claims?family=${FC}`, { evidence: EVID, file: PDF }, ck.asker)).json.error, /quan hệ/);
  assert.match((await call('POST', `/api/claims?family=${FC}`, { relation: 'con_chau', evidence: 'ngắn', file: PDF }, ck.asker)).json.error, /ít nhất 40/);
  assert.match((await call('POST', `/api/claims?family=${FC}`, { relation: 'con_chau', evidence: EVID }, ck.asker)).json.error, /đính kèm/);
  assert.match((await call('POST', `/api/claims?family=${FC}`, { relation: 'khac', evidence: EVID, file: PDF }, ck.asker)).json.error, /Ghi rõ/);
  const ok = await call('POST', `/api/claims?family=${FC}`, { relation: 'con_chau', evidence: EVID, file: PDF }, ck.asker);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const row = await claimOf(FC, ASKER);
  assert.equal(row.status, 'notice'); assert.equal(row.relation, 'con_chau');
  const days = Math.round((new Date(row.notice_until) - Date.now()) / 86400e3);
  assert.equal(days, 90, 'a new claim: a 90-day public notice');
  const g = await call('GET', `/api/claims?family=${FC}`, undefined, ck.asker);
  assert.equal(g.json.notice.days_left, 90); assert.equal(g.json.my_claim.id, Number(row.id)); assert.equal(g.json.can_claim, false);
  assert.ok((await call('GET', `/api/claims?family=${FC}`)).json.notice, 'the notice is public');
});

test('one claim per person; a second person may also claim (non-exclusive)', { skip }, async () => {
  const dup = await call('POST', `/api/claims?family=${FC}`, { relation: 'con_chau', evidence: EVID, file: PDF }, ck.asker);
  assert.equal(dup.status, 409); assert.match(dup.json.error, /đã có đơn/);
  const second = await call('POST', `/api/claims?family=${FC}`, { relation: 'ho_hang', evidence: EVID, file: PDF }, ck.asker2);
  assert.equal(second.status, 200, JSON.stringify(second.json));
});

test('objection: the claimant cannot; signed out cannot; a short one is refused; an objection with evidence opens the vote; a second one from the same person is refused', { skip }, async () => {
  const c = await claimOf(FC, ASKER);
  assert.match((await call('POST', `/api/claims/${c.id}/objections`, { evidence: EVID }, ck.asker)).json.error, /người nộp đơn/);
  assert.equal((await call('POST', `/api/claims/${c.id}/objections`, { evidence: EVID })).status, 401);
  assert.equal((await call('POST', `/api/claims/${c.id}/objections`, { evidence: 'ngắn' }, ck.stranger)).status, 400);
  const ok = await call('POST', `/api/claims/${c.id}/objections`, { evidence: 'Sổ gia phả của nhà tôi ghi khác: người này không thuộc chi này.', file: PDF }, ck.obj);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal((await claimOf(FC, ASKER)).status, 'voting');
  assert.equal((await call('POST', `/api/claims/${c.id}/objections`, { evidence: EVID }, ck.obj)).status, 409, 'once per person');
  const det = await call('GET', `/api/claims/${c.id}`);
  assert.equal(det.json.status, 'voting'); assert.equal(det.json.objections.length, 1); assert.equal(det.json.objections[0].name, 'obj');
  assert.equal(det.json.objections[0].file, null, 'the objector file is for stakeholders only');
  assert.equal(det.json.me.can_object, false); assert.equal(det.json.me.signed_in, false);
  assert.ok(det.json.evidence && det.json.evidence.length >= 40, 'the claim text is public (it is the notice)');
});

test('evidence files: the claimant file and the objection file are for stakeholders only (members, the claimant, the objectors)', { skip }, async () => {
  const c = await claimOf(FC, ASKER);
  const claimFile = await call('GET', `/api/claims/${c.id}/file`, undefined, ck.mem1);
  assert.equal(claimFile.status, 200); assert.equal(claimFile.buf.toString(), Buffer.from(PDF.data, 'base64').toString());
  assert.equal((await call('GET', `/api/claims/${c.id}/file`, undefined, ck.stranger)).status, 403);
  assert.equal((await call('GET', `/api/claims/${c.id}/file`)).status, 403);
  const oid = (await pool.query('select id from claim_objections where claim_id = $1', [c.id])).rows[0].id;
  assert.equal((await call('GET', `/api/claims/${c.id}/objections/${oid}/file`, undefined, ck.obj)).status, 200, 'the objector sees its own file');
  assert.equal((await call('GET', `/api/claims/${c.id}/objections/${oid}/file`, undefined, ck.stranger)).status, 403);
  const det = await call('GET', `/api/claims/${c.id}`, undefined, ck.mem1);
  assert.ok(det.json.file, 'a member sees the claim file name');
});

test('vote: strangers cannot; members, the claimant and the objectors can; one vote each, changeable', { skip }, async () => {
  const c = await claimOf(FC, ASKER);
  assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'grant' }, ck.stranger)).status, 403);
  assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'maybe' }, ck.mem1)).status, 409);
  assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'grant' }, ck.mem1)).status, 200);
  assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'reject' }, ck.mem1)).status, 200, 'changed');
  assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'reject' }, ck.mem2)).status, 200);
  assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'reject' }, ck.obj)).status, 200);
  assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'grant' }, ck.asker)).status, 200);
  assert.equal((await pool.query('select count(*)::int n from claim_votes where claim_id = $1 and voter_email = $2', [c.id, MEM1])).rows[0].n, 1, 'one vote each');
  const det = await call('GET', `/api/claims/${c.id}`, undefined, ck.mem1);
  assert.deepStrictEqual(det.json.votes, { grant: 1, reject: 3, quorum: 3 });
  assert.equal(det.json.me.my_vote, 'reject');
});

test('the vote ends: reject > grant with a quorum rejects the claim (rule vote_reject); the claim is closed and events are written', { skip }, async () => {
  const c = await claimOf(FC, ASKER);
  await endVote(c.id);
  const g = await call('GET', `/api/claims?family=${FC}`, undefined, ck.asker2);
  assert.equal(g.status, 200);
  const row = await claimOf(FC, ASKER);
  assert.equal(row.status, 'rejected'); assert.equal(row.decided_by, 'rule:vote_reject');
  assert.match(row.decision_note, /đồng ý 1, không đồng ý 3/);
  const ev = (await pool.query('select rule from claim_events where claim_id = $1 order by id', [c.id])).rows.map((r) => r.rule);
  assert.deepStrictEqual(ev, ['open', 'objection', 'vote_reject']);
  assert.equal(await memberOf(FC, ASKER), undefined, 'a rejected claim never made the claimant a member');
  assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'grant' }, ck.mem2)).status, 409, 'a closed vote takes no votes');
});

test('no objection: the notice ends and the claim is granted with a 12-month trial as Người quản lý (rule no_objection)', { skip }, async () => {
  const c = await claimOf(FC, ASKER2);
  await endNotice(c.id);
  const g = await call('GET', `/api/claims?family=${FC}`, undefined, ck.asker2);
  assert.equal(g.json.state, 'owned', 'the tree now has a manager'); assert.equal(g.json.can_claim, false);
  assert.ok(g.json.trial, 'the trial is shown on the tree');
  const days = Math.round((g.json.trial.until - Date.now()) / 86400e3);
  assert.equal(days, 365);
  const row = await claimOf(FC, ASKER2);
  assert.equal(row.status, 'approved'); assert.equal(row.granted_by, 'no_objection'); assert.equal(row.decided_by, 'rule:no_objection');
  assert.deepStrictEqual(await memberOf(FC, ASKER2), { role: 'owner', status: 'active' });
  const h = await pool.query("select count(*)::int n from family_history where family_id = $1 and field = 'quan_ly' and by_user = 'rule:no_objection'", [FC]);
  assert.equal(h.rows[0].n, 1, 'the grant is in the family history');
  const n = await pool.query('select count(*)::int n from notices where family_id = $1 and email = $2', [FC, ASKER2]);
  assert.ok(n.rows[0].n >= 1, 'the claimant has an in-app notice');
});

test('recall in the trial: an objection opens a vote; a rejection removes the Người quản lý role (no membership before: removed)', { skip }, async () => {
  const c = await claimOf(FC, ASKER2);
  assert.equal((await call('POST', `/api/claims/${c.id}/objections`, { evidence: 'Người này đã rời dòng họ từ năm 2000, có giấy tờ.' }, ck.stranger)).status, 200);
  assert.equal((await claimOf(FC, ASKER2)).status, 'voting', 'the trial objection opens a vote');
  for (const who of [ck.mem1, ck.mem2, ck.stranger]) assert.equal((await call('POST', `/api/claims/${c.id}/vote`, { choice: 'reject' }, who)).status, 200);
  await endVote(c.id);
  await call('GET', `/api/claims?family=${FC}`, undefined, ck.asker2);
  assert.equal((await claimOf(FC, ASKER2)).status, 'rejected');
  assert.deepStrictEqual(await memberOf(FC, ASKER2), { role: 'owner', status: 'removed' }, 'the role is taken back');
  const g = await call('GET', `/api/claims?family=${FC}`, undefined, ck.asker);
  assert.equal(g.json.state, 'unowned', 'the tree is claimable again');
});

test('the trial ends: at its end the trial is cleared (rule trial_end), and no objection is taken after it', { skip }, async () => {
  const again = await call('POST', `/api/claims?family=${FC}`, { relation: 'giu_gia_pha', evidence: EVID, file: PDF }, ck.asker);
  assert.equal(again.status, 200, JSON.stringify(again.json));
  await endNotice(again.json.id);
  await call('GET', `/api/claims?family=${FC}`, undefined, ck.asker);
  assert.equal((await claimOf(FC, ASKER)).status, 'approved');
  await pool.query("update tree_claims set trial_until = now() - interval '1 day' where id = $1", [again.json.id]);
  await call('GET', `/api/claims?family=${FC}`, undefined, ck.asker);
  const row = await claimOf(FC, ASKER);
  assert.equal(row.trial_until, null); assert.equal(row.status, 'approved');
  const ev = (await pool.query("select rule from claim_events where claim_id = $1 and rule = 'trial_end'", [again.json.id])).rowCount;
  assert.equal(ev, 1);
  assert.equal((await call('POST', `/api/claims/${again.json.id}/objections`, { evidence: EVID }, ck.stranger)).status, 409, 'after the trial, final');
});

test('moderation: the admin removes a claim only for illegal or privacy, the page shows it as removed, the membership goes back', { skip }, async () => {
  const c = await claimOf(FC, ASKER);
  assert.equal((await call('POST', `/api/app/claims/${c.id}/remove`, { reason: 'không thích' }, ck.admin)).status, 409);
  assert.equal((await call('POST', `/api/app/claims/${c.id}/remove`, { reason: 'illegal' }, ck.asker)).status, 403, 'not an admin');
  const ok = await call('POST', `/api/app/claims/${c.id}/remove`, { reason: 'privacy', note: 'lộ số điện thoại' }, ck.admin);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const det = await call('GET', `/api/claims/${c.id}`);
  assert.equal(det.json.removed, 'Đã gỡ vì vi phạm pháp luật/quyền riêng tư');
  assert.equal(det.json.evidence, null); assert.deepStrictEqual(det.json.objections, []);
  assert.equal((await memberOf(FC, ASKER)).status, 'removed', 'a granted claim loses its membership');
  assert.equal((await claimOf(FC, ASKER)).decision_note, 'privacy');
  assert.equal((await call('POST', `/api/app/claims/${c.id}/remove`, { reason: 'illegal' }, ck.admin)).status, 409, 'once');
  assert.equal((await call('GET', `/api/app/claims`, undefined, ck.asker)).status, 403, 'the moderation list is for admins');
});

test('no app-admin approval or rejection route exists any more', { skip }, async () => {
  const c = await claimOf(FC, ASKER2);
  assert.equal((await call('POST', `/api/app/claims/${c.id}/approve`, {}, ck.admin)).status, 404);
  assert.equal((await call('POST', `/api/app/claims/${c.id}/reject`, { reason: 'x' }, ck.admin)).status, 404);
  const list = await call('GET', '/api/app/claims', undefined, ck.admin);
  assert.equal(list.status, 200);
  assert.ok(list.json.claims.some((x) => x.family_id === FC));
});

test('abandoned tree: the claim goes to the owners (inactive owner gets the mail, system owner never); no quorum is granted as co-manager', { skip }, async () => {
  const st = await call('GET', `/api/claims?family=${FD}`, undefined, ck.asker3);
  assert.equal(st.json.state, 'abandoned'); assert.equal(st.json.can_claim, true);
  const r = await call('POST', `/api/claims?family=${FD}`, { relation: 'con_chau', evidence: 'Chủ họ cũ đã mất năm 2019, tôi là cháu nội đời thứ ba.', file: PDF }, ck.asker3);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.abandoned, true);
  const mails = await pool.query("select to_email from mail_log where family_id = $1 and kind = 'tree_claim'", [FD]);
  assert.deepStrictEqual(mails.rows.map((x) => x.to_email), [OLD], 'the old owner is e-mailed');
  assert.equal((await pool.query("select count(*)::int n from mail_log where family_id = $1 and to_email like '%.invalid'", [FD])).rows[0].n, 0);
  await call('POST', `/api/claims/${r.json.id}/objections`, { evidence: 'Có sổ khác ghi tên người nộp đơn ở chi khác.' }, ck.obj);
  await call('POST', `/api/claims/${r.json.id}/vote`, { choice: 'reject' }, ck.obj);
  await endVote(r.json.id);
  await call('GET', `/api/claims?family=${FD}`, undefined, ck.asker3);
  const row = await claimOf(FD, ASKER3);
  assert.equal(row.status, 'approved'); assert.equal(row.decided_by, 'rule:vote_no_quorum', 'two voices are no quorum: granted as co-manager');
  assert.deepStrictEqual(await memberOf(FD, OLD), { role: 'owner', status: 'active' }, 'the existing owner stays');
  assert.deepStrictEqual(await memberOf(FD, ASKER3), { role: 'owner', status: 'active' });
});

test('the sweep is safe to run twice at once: one due claim, one grant, one event', { skip }, async () => {
  const ENG = require('../claim-engine');
  const idRow = await pool.query(`insert into tree_claims (family_id, claimant_email, claimant_name, evidence, notice_until, relation)
    values ($1, $2, 'song song', $3, now() - interval '1 day', 'ho_hang') returning id`, [FJ, `race.${TAG}@example.test`, EVID]);
  const eng = ENG.create({ pool, mail: { send: async () => {} }, T: require('../mail-templates'), publicUrl: () => 'https://example.test' });
  const [a, b] = await Promise.all([eng.settleClaims(Date.now()), eng.settleClaims(Date.now())]);
  assert.equal(a.granted + b.granted, 1, 'exactly one run grants it');
  const n = (await pool.query("select count(*)::int n from claim_events where claim_id = $1 and rule = 'no_objection'", [idRow.rows[0].id])).rows[0].n;
  assert.equal(n, 1);
});

test('review screen: the admin sees open claims and pending join links; an app admin decides no join link (PR B2): the notice rule does', { skip }, async () => {
  const pending = await call('GET', '/api/app/claims', undefined, ck.admin);
  assert.equal(pending.status, 200, JSON.stringify(pending.json));
  const link = await pool.query(`insert into person_links (a_family, a_person, b_family, b_person, status, proposed_by, notice_until) values ($1,$2,$3,$4,'pending',$5, now() + interval '30 days') returning id`,
    [FJ, P.joinPerson, FC, P.joinTarget, JOINER]);
  const lid = link.rows[0].id;
  const shown = (await call('GET', '/api/app/claims', undefined, ck.admin)).json.links.find((x) => x.id === Number(lid));
  assert.ok(shown, 'the pending link is on the review screen');
  const denied = await call('POST', `/api/links/${lid}/accept`, {}, ck.joiner);
  assert.equal(denied.status, 403, 'an editor of the other tree cannot accept');
  const admin = await call('POST', `/api/links/${lid}/accept`, {}, ck.admin);
  assert.equal(admin.status, 403, 'an app admin decides no link: the community notice does');
  const still = await pool.query('select status from person_links where id = $1', [lid]);
  assert.equal(still.rows[0].status, 'pending');
});
