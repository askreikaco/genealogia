// Governance G3 on a SCRATCH database (GP_TEST_DATABASE_URL, skipped without it): Đã xác minh needs a 'goc' source and a
// passed vote; a verified profile's edits become góp ý for editors and apply for curators and managers; the third flip of a
// field locks it (the second does not), opens a thread and a manager unlocks it; threads: members, the item's owner and
// invited mediators only, rate limit, a manager hides with a reason (shown hidden, not deleted); mediators have no decisions.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `g3-${TAG}`;
const mail = (n) => `g3.${n}.${TAG}@example.test`;
const M = { owner: mail('owner'), mgr: mail('mgr'), ed: mail('ed'), cur: mail('cur'), mem: mail('mem'), mem2: mail('mem2'), mem3: mail('mem3'),
  out: mail('out'), med: mail('med'), med2: mail('med2'), med3: mail('med3') };
const P1 = 'P' + String(crypto.randomInt(10000, 44999)); const P2 = 'P' + String(Number(P1.slice(1)) + 1);
let base, pool, close; const ck = {}; let clock = Date.now();
const nextTs = () => (clock += 1000);

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
const session = async (email) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email.split('.')[1] }) })).headers.get('set-cookie').split(';')[0];
const q = (sql, args) => pool.query(sql, args).then((r) => r.rows);
const tt = (p) => `${p}?family=${FAM}`;
const gov = (who, pid = P2) => call('GET', tt(`/api/persons/${pid}/gov`), undefined, ck[who]);
const propose = (who, pid, kind) => call('POST', tt(`/api/persons/${pid}/verify-motion`), { kind }, ck[who]);
const vote = (who, id, choice) => call('POST', tt(`/api/gov/verify-motions/${id}/vote`), { choice }, ck[who]);
const endVote = (id) => pool.query("update verify_motions set vote_until = now() - interval '1 day' where id = $1", [id]);
const ops = (who, list) => call('POST', tt('/api/ops'), { ops: list.map((x) => ({ op_id: `g3-${crypto.randomUUID()}`, id: x.id, fields: x.fields, ts: nextTs() })) }, ck[who]);

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server'); pool = p;
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1,$1,'Họ G3 Thử','','public')", [FAM]);
  await pool.query(`insert into persons (id, data, updated_by, family_id) values ($1, $3, 'test', $5), ($2, $4, 'test', $5)`, [P1, P2,
    { name: 'Trần Văn Một', sex: 'm', born: '1950' }, { name: 'Trần Văn Hai', sex: 'm', born: '1952' }, FAM]);
  // a 'goc' source sits on P2's event only; P1 has none
  await pool.query(`insert into events (id, family_id, person_id, type, title, sources) values ($1,$2,$3,'sinh','Sinh',$4)`,
    ['E' + TAG, FAM, P2, JSON.stringify([{ title: 'Sổ gia phả', quality: 'goc' }])]);
  const rows = [['owner', 'owner'], ['mgr', 'admin'], ['ed', 'editor'], ['cur', 'curator'], ['mem', 'member'], ['mem2', 'member'], ['mem3', 'member']];
  for (const [k, role] of rows) await pool.query(`insert into members (email, name, role, status, family_id) values ($1,$2,$3,'active',$4)`, [M[k], k, role, FAM]);
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`; close = () => new Promise((r) => srv.close(r));
  for (const k of Object.keys(M)) ck[k] = await session(M[k]);
});
test.after(async () => { if (skip) return; if (close) await close(); if (pool) await pool.end(); });

test('verified needs a goc source; a grant needs a passed vote, a tie does not grant, a remove needs a passed vote', { skip }, async () => {
  const none = await propose('mem', P1, 'grant');
  assert.equal(none.status, 409, 'no goc source on P1');
  assert.match(none.json.error, /Tài liệu gốc/);
  assert.equal((await call('POST', tt(`/api/persons/${P2}/verify-motion`), { kind: 'grant' }, ck.out)).status, 403, 'a signed-in non-member cannot propose');
  // P2 has a goc source: a grant that ties or loses does not verify
  const a = await propose('mem', P2, 'grant'); assert.equal(a.status, 200, JSON.stringify(a.json));
  assert.equal((await vote('mem', a.json.id, 'yes')).status, 200);
  assert.equal((await vote('mem2', a.json.id, 'no')).status, 200);
  assert.equal((await vote('mem3', a.json.id, 'no')).status, 200);
  assert.equal((await vote('out', a.json.id, 'yes')).status, 403, 'only active members vote');
  await endVote(a.json.id);
  assert.equal((await gov('mem')).json.verified, false, 'the vote settles on read: 2 no beat 1 yes');
  // a passed grant: three yes votes
  const b = await propose('mem', P2, 'grant'); assert.equal(b.status, 200);
  for (const k of ['mem', 'mem2', 'mem3']) assert.equal((await vote(k, b.json.id, 'yes')).status, 200);
  await endVote(b.json.id);
  const g = (await gov('mem')).json;
  assert.equal(g.verified, true, 'verified after the passed vote');
  // a passed remove
  const c = await propose('mem', P2, 'remove'); assert.equal(c.status, 200, JSON.stringify(c.json));
  for (const k of ['mem', 'mem2', 'mem3']) await vote(k, c.json.id, 'yes');
  await endVote(c.json.id);
  assert.equal((await gov('mem')).json.verified, false, 'a passed remove clears the status');
  const b2 = await propose('mem', P2, 'grant'); assert.equal(b2.status, 200);
  for (const k of ['mem', 'mem2', 'mem3']) await vote(k, b2.json.id, 'yes');
  await endVote(b2.json.id); assert.equal((await gov('mem')).json.verified, true, 'verified again for the next checks');
  assert.equal((await propose('mem', P2, 'grant')).status, 409, 'already verified');
});

test('verified profile: an editor\'s edit becomes góp ý; a curator and a manager apply it at once', { skip }, async () => {
  const e = await ops('ed', [{ id: P2, fields: { note: 'Editor sửa' } }]);
  assert.equal(e.status, 200);
  assert.equal(e.json.applied.length, 0, 'the editor change is not applied');
  assert.match(e.json.rejected[0].reason, /đang được bảo vệ/);
  const pend = await q("select count(*)::int as n from suggestions where person_id = $1 and family_id = $2 and changes ? 'note' and account_email = $3", [P2, FAM, M.ed]);
  assert.equal(pend[0].n, 1, 'a góp ý row was written');
  const c = await ops('cur', [{ id: P2, fields: { note: 'Curator sửa' } }]);
  assert.equal(c.json.applied.length, 1, 'the curator applies directly');
  const m = await ops('mgr', [{ id: P2, fields: { note: 'Manager sửa' } }]);
  assert.equal(m.json.applied.length, 1, 'the manager applies directly');
  assert.equal((await q('select data->>\'note\' as n from persons where id = $1', [P2]))[0].n, 'Manager sửa');
});

test('third flip locks the field (the second does not), opens a thread; the lock holds editors; a manager unlocks', { skip }, async () => {
  const step = (v, who = 'ed') => ops(who, [{ id: P1, fields: { note: v } }]);
  assert.equal((await step('v1')).json.applied.length, 1);
  assert.equal((await step('v2')).json.applied.length, 1);
  assert.equal((await step('v1')).json.applied.length, 1, 'flip 1');
  assert.equal((await step('v2')).json.applied.length, 1, 'flip 2 applies');
  assert.equal((await q('select count(*)::int as n from person_field_locks where person_id = $1', [P1]))[0].n, 0, 'the second flip does not lock');
  assert.equal((await step('v1')).json.applied.length, 1, 'flip 3 applies');
  const lock = (await q('select field, locked_until > now() as on from person_field_locks where person_id = $1', [P1]));
  assert.deepEqual(lock, [{ field: 'note', on: true }], 'the third flip locks note for 14 days');
  const th = await q("select auto from discuss_threads where family_id = $1 and person_id = $2 and thread_key = 'lock:note'", [FAM, P1]);
  assert.equal(th.length, 1); assert.equal(th[0].auto, true, 'the thread opened by itself');
  const g = await step('v3');
  assert.equal(g.json.applied.length, 0, 'a locked field waits as góp ý for an editor');
  assert.equal((await call('POST', tt(`/api/persons/${P1}/locks/note/unlock`), {}, ck.ed)).status, 403, 'an editor cannot unlock');
  assert.equal((await call('POST', tt(`/api/persons/${P1}/locks/note/unlock`), {}, ck.mgr)).status, 200, 'a manager unlocks');
  assert.equal((await step('v3')).json.applied.length, 1, 'after the unlock the editor applies');
  assert.equal((await call('POST', tt(`/api/persons/${P1}/locks/note/unlock`), {}, ck.mgr)).status, 404, 'nothing is locked now');
});

test('threads: members and the item\'s owner; signed-in only; rate limit; edit own; a manager hides with a reason (shown hidden)', { skip }, async () => {
  const t = await call('POST', tt(`/api/persons/${P2}/threads`), { key: 'profile' }, ck.mem);
  assert.equal(t.status, 200, JSON.stringify(t.json));
  const id = t.json.id;
  assert.equal((await call('GET', `/api/threads/${id}?family=${FAM}`)).status, 401, 'signed-out readers are refused');
  assert.equal((await call('GET', `/api/threads/${id}?family=${FAM}`, undefined, ck.out)).status, 403, 'a non-member is refused');
  const first = await call('POST', `/api/threads/${id}/comments?family=${FAM}`, { body: 'Mình có ảnh bìa.' }, ck.mem);
  assert.equal(first.status, 200);
  assert.equal((await call('POST', `/api/threads/${id}/comments?family=${FAM}`, { body: 'Chen vào' }, ck.out)).status, 403, 'a non-member cannot comment');
  assert.equal((await call('PATCH', `/api/comments/${first.json.id}?family=${FAM}`, { body: 'Sửa lại' }, ck.mem2)).status, 403, 'only the author edits');
  assert.equal((await call('PATCH', `/api/comments/${first.json.id}?family=${FAM}`, { body: 'Sửa lại' }, ck.mem)).status, 200);
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', `/api/threads/${id}/comments?family=${FAM}`, { body: `Ý ${i}` }, ck.mem)).status, 200);
  assert.equal((await call('POST', `/api/threads/${id}/comments?family=${FAM}`, { body: 'Quá nhiều' }, ck.mem)).status, 429, 'rate limit: 6 in 10 minutes');
  const bad = await call('POST', `/api/comments/${first.json.id}/hide?family=${FAM}`, { reason: 'Lời lẽ' }, ck.mem);
  assert.equal(bad.status, 403, 'a member cannot hide');
  const short = await call('POST', `/api/comments/${first.json.id}/hide?family=${FAM}`, { reason: 'ab' }, ck.mgr);
  assert.equal(short.status, 403, 'a reason is needed');
  assert.equal((await call('POST', `/api/comments/${first.json.id}/hide?family=${FAM}`, { reason: 'Lời lẽ xúc phạm' }, ck.mgr)).status, 200);
  const view = (await call('GET', `/api/threads/${id}?family=${FAM}`, undefined, ck.mem)).json;
  const hid = view.comments.find((c) => c.id === first.json.id);
  assert.equal(hid.hidden, true); assert.equal(hid.body, null); assert.equal(hid.hidden_reason, 'Lời lẽ xúc phạm');
  const row = await q('select body, hidden_at is not null as h from thread_comments where id = $1', [first.json.id]);
  assert.equal(row[0].h, true); assert.equal(row[0].body, 'Sửa lại', 'the text is kept, not deleted');
  // withdraw: the author's own comment
  const w = await call('POST', `/api/threads/${id}/comments?family=${FAM}`, { body: 'Rút lại' }, ck.mem3);
  assert.equal((await call('POST', `/api/comments/${w.json.id}/withdraw?family=${FAM}`, {}, ck.mem3)).status, 200);
  assert.equal((await call('GET', `/api/threads/${id}?family=${FAM}`, undefined, ck.mem3)).json.comments.find((c) => c.id === w.json.id).withdrawn, true);
});

test('mediators: opt in, invite at most two, a mediator comments with a badge, and decides nothing', { skip }, async () => {
  const t = await call('POST', tt(`/api/persons/${P2}/threads`), { key: 'profile' }, ck.mem);
  const id = t.json.id;
  assert.equal((await call('POST', '/api/me/mediator?family=' + FAM, { on: true }, ck.med)).status, 200, 'the volunteer opts in');
  await call('POST', '/api/me/mediator?family=' + FAM, { on: true }, ck.med2);
  assert.equal((await call('POST', `/api/threads/${id}/mediators?family=${FAM}`, { emails: [M.med, M.med2, M.med3] }, ck.mem)).status, 409, 'at most two');
  assert.equal((await call('POST', `/api/threads/${id}/mediators?family=${FAM}`, { emails: [M.med3] }, ck.mem)).status, 409, 'volunteers only');
  assert.equal((await call('POST', `/api/threads/${id}/mediators?family=${FAM}`, { emails: [M.med, M.med2] }, ck.mem)).status, 200);
  assert.equal((await call('POST', `/api/threads/${id}/mediators?family=${FAM}`, { emails: [M.med3] }, ck.mem)).status, 409, 'two in all');
  assert.equal((await call('GET', `/api/threads/${id}?family=${FAM}`, undefined, ck.med3)).status, 403, 'a volunteer not invited cannot read');
  const c = await call('POST', `/api/threads/${id}/comments?family=${FAM}`, { body: 'Xin mời cả hai bên trao đổi.' }, ck.med);
  assert.equal(c.status, 200, JSON.stringify(c.json));
  const view = (await call('GET', `/api/threads/${id}?family=${FAM}`, undefined, ck.mem)).json;
  assert.equal(view.comments.find((x) => x.id === c.json.id).mediator, true, 'a mediator comment has the badge');
  assert.equal(view.mediators.length, 2);
  const list = (await call('GET', '/api/mediators', undefined, ck.mem)).json.items.map((x) => x.email);
  assert.ok(list.includes(M.med), 'the community list shows volunteers');
  // no decision powers: a mediator cannot propose, vote, hide or unlock
  assert.equal((await propose('med', P2, 'remove')).status, 403, 'a mediator cannot propose');
  assert.equal((await call('POST', `/api/comments/${c.json.id}/hide?family=${FAM}`, { reason: 'Ý kiến khác' }, ck.med)).status, 403, 'a mediator cannot hide');
  assert.equal((await call('POST', tt(`/api/persons/${P1}/locks/note/unlock`), {}, ck.med)).status, 403, 'a mediator cannot unlock');
  await call('POST', '/api/me/mediator?family=' + FAM, { on: false }, ck.med2);
  assert.equal((await call('GET', '/api/me/mediator?family=' + FAM, undefined, ck.med2)).json.on, false, 'opt out');
});

test('claim threads: the claimant and the objectors take part without membership; a manager may invite; a pledge is asked first', { skip }, async () => {
  const CL = mail('claimant'); const OB = mail('objector'); const ST = mail('stranger'); const NOP = mail('nopledge');
  ck.cl = await session(CL); ck.ob = await session(OB); ck.st = await session(ST);
  await pool.query("insert into members (email, name, role, status, family_id) values ($1,'nop','member','active',$2)", [NOP, FAM]);
  ck.nop = (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: NOP, name: 'nop', pledged: false }) })).headers.get('set-cookie').split(';')[0];
  const claim = await pool.query(`insert into tree_claims (family_id, claimant_email, claimant_name, evidence, abandoned, notice_until,
    relation, relation_note, scope, person_id, kind) values ($1,$2,'Người nhận','Tôi là con của người này, có giấy khai sinh.',false, now() + interval '30 days',
    'self','','person',$3,'self') returning id`, [FAM, CL, P2]);
  const id = claim.rows[0].id;
  assert.equal((await call('POST', tt(`/api/persons/${P2}/threads`), { key: `claim:${id}` }, ck.st)).status, 403, 'a stranger cannot open it');
  const opened = await call('POST', tt(`/api/persons/${P2}/threads`), { key: `claim:${id}` }, ck.cl);
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  const tid = opened.json.id;
  assert.equal((await call('GET', `/api/threads/${tid}?family=${FAM}`, undefined, ck.cl)).status, 200, 'the claimant reads it');
  assert.equal((await call('GET', `/api/threads/${tid}?family=${FAM}`, undefined, ck.ob)).status, 403, 'an objector who has not objected cannot');
  await pool.query("insert into claim_objections (claim_id, objector_email, objector_name, evidence) values ($1,$2,'Người góp ý','Có người khác đã nhận.')", [id, OB]);
  assert.equal((await call('POST', `/api/threads/${tid}/comments?family=${FAM}`, { body: 'Tôi góp ý về đơn này.' }, ck.ob)).status, 200, 'an objector comments');
  assert.equal((await call('POST', `/api/threads/${tid}/comments?family=${FAM}`, { body: 'Đây là đơn của tôi.' }, ck.cl)).status, 200, 'the claimant comments');
  const mine = (await call('GET', tt(`/api/persons/${P2}/gov`), undefined, ck.cl)).json;
  assert.equal(mine.claim_threads[0].id, tid, 'the claimant sees the thread in the list');
  assert.equal((await call('POST', `/api/threads/${tid}/mediators?family=${FAM}`, { emails: [M.med3] }, ck.cl)).status, 403, 'a claimant who is not a manager cannot invite');
  assert.equal((await call('POST', `/api/threads/${tid}/mediators?family=${FAM}`, { emails: [M.med3] }, ck.mgr)).status, 409, 'a manager gets past the rule: volunteers only');
  // G1 on the community writes: a signed-in member who has not agreed is held (428) until the pledge is given
  const held = await call('POST', `/api/threads/${tid}/comments?family=${FAM}`, { body: 'Chưa cam kết.' }, ck.nop);
  assert.equal(held.status, 428); assert.equal(held.json.error, 'Cần đồng ý cam kết đóng góp trước.');
  assert.equal((await call('POST', '/api/me/pledge', {}, ck.nop)).status, 200);
  assert.equal((await call('POST', `/api/threads/${tid}/comments?family=${FAM}`, { body: 'Đã cam kết.' }, ck.nop)).status, 200, 'after the pledge');
});
