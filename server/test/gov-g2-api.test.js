// Governance G2 on a SCRATCH database (GP_TEST_DATABASE_URL, skipped without it): a trusted person's góp ý on one profile
// applies at once (others' does not); reputation counts the last 365 days and only the person sees it; a manager sees the
// Biên tập viên suggestion, never the number; a curator vote grants, rejects, ties, or stops short of quorum, and a curator
// is voted out the same way; a curator merges duplicates and gets none of the manager-only actions.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `g2-${TAG}`;
const mail = (n) => `g2.${n}.${TAG}@example.test`;
const M = { owner: mail('owner'), mgr: mail('mgr'), ed: mail('ed'), cur: mail('cur'), mem: mail('mem'), trust: mail('trust'),
  oth: mail('oth'), cand: mail('cand'), cand2: mail('cand2'), cand4: mail('cand4'), cand5: mail('cand5'), cand3: mail('cand3'), out: mail('out') };
const P1 = 'P' + String(crypto.randomInt(10000, 89999)); const P2 = 'P' + String(Number(P1.slice(1)) + 1);
let base, pool, close; const ck = {};

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
const session = async (email) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email.split('.')[1] }) })).headers.get('set-cookie').split(';')[0];
const q = (sql, args) => pool.query(sql, args).then((r) => r.rows);
const roleOf = async (email) => (await q('select role from members where family_id=$1 and email=$2', [FAM, email]))[0]?.role;
const approved = (email, n, days = 0) => pool.query(`insert into suggestions (person_id, changes, by_name, account_email, family_id, status, reviewed_at, created_at)
  select $2, '{"note":"x"}', 'x', $1, $3, 'approved', now() - make_interval(days => $4), now() - make_interval(days => $4) from generate_series(1, $5)`, [email, P1, FAM, days, n]);
const rejected = (email, n) => pool.query(`insert into suggestions (person_id, changes, by_name, account_email, family_id, status, reviewed_at)
  select $2, '{"note":"x"}', 'x', $1, $3, 'rejected', now() from generate_series(1, $4)`, [email, P1, FAM, n]);

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server'); pool = p;
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1,$1,'Họ G2 Thử','','public')", [FAM]);
  await pool.query(`insert into persons (id, data, updated_by, family_id) values ($1, $3, 'test', $4), ($2, $5, 'test', $4)`, [P1, P2,
    { name: 'Lê Văn Một', sex: 'm', born: '1950' }, FAM, { name: 'Lê Văn Hai', sex: 'm', born: '1952' }]);
  const rows = [['owner', 'owner'], ['mgr', 'admin'], ['ed', 'editor'], ['cur', 'curator'], ['mem', 'member'], ['trust', 'member'], ['oth', 'member'],
    ['cand', 'member'], ['cand2', 'member'], ['cand4', 'member'], ['cand5', 'member'], ['cand3', 'curator']];
  for (const [k, role] of rows) await pool.query(`insert into members (email, name, role, status, family_id) values ($1,$2,$3,'active',$4)`, [M[k], k, role, FAM]);
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`; close = () => new Promise((r) => srv.close(r));
  for (const k of Object.keys(M)) ck[k] = await session(M[k]);
  // reputation: mem 12 accepted and 1 rejected (score 10); an old approval (400 days) does not count; cand 55 (curator-eligible);
  // cand2, cand4, cand5 at 55 too; oth 0.
  await approved(M.mem, 12); await rejected(M.mem, 1); await approved(M.mem, 5, 400);
  for (const k of ['cand', 'cand2', 'cand4', 'cand5']) await approved(M[k], 55);
});
test.after(async () => { if (skip) return; if (close) await close(); if (pool) await pool.end(); });

const tt = (p) => `${p}?family=${FAM}`;
let motionIds = {};
const propose = (who, email, kind) => call('POST', tt('/api/gov/motions'), { email, kind }, ck[who]);
const voteOn = (who, id, choice) => call('POST', tt(`/api/gov/motions/${id}/vote`), { choice }, ck[who]);
const endVote = (id) => pool.query("update curator_motions set vote_until = now() - interval '1 day' where id = $1", [id]);
const settle = () => call('GET', tt('/api/gov/curators'), undefined, ck.oth);
const motionOf = async (id) => (await q('select status, rule, from_role from curator_motions where id = $1', [id]))[0];

test('trusted list: a manager lists a member; only that member\'s góp ý on that profile apply at once', { skip }, async () => {
  assert.equal((await call('POST', tt(`/api/persons/${P1}/trusted`), { email: M.trust, on: true }, ck.ed)).status, 403, 'an editor is not a manager');
  assert.equal((await call('POST', tt(`/api/persons/${P1}/trusted`), { email: M.trust, on: true }, ck.cur)).status, 403, 'a curator is not a manager');
  assert.equal((await call('GET', tt(`/api/persons/${P1}/trusted`), undefined, ck.oth)).status, 403, 'a plain member does not see the list');
  assert.equal((await call('POST', tt(`/api/persons/${P1}/trusted`), { email: 'nobody@example.test', on: true }, ck.mgr)).status, 409, 'only members are listed');
  const add = await call('POST', tt(`/api/persons/${P1}/trusted`), { email: M.trust, on: true }, ck.mgr);
  assert.equal(add.status, 200, JSON.stringify(add.json));
  const list = await call('GET', tt(`/api/persons/${P1}/trusted`), undefined, ck.mgr);
  assert.deepEqual(list.json.items.map((i) => i.email), [M.trust]);
  // the trusted member's góp ý on P1 is applied (history names the trusted person)
  const t = await call('POST', '/api/suggest', { pledged: true, family: FAM, person_id: P1, changes: { note: 'Ghi chú của người tin cậy' }, reason: 'Nghe kể lại' }, ck.trust);
  assert.equal(t.status, 200, JSON.stringify(t.json));
  assert.equal(t.json.applied, true, 'applied at once');
  const h = await q("select by_user from history where person_id=$1 order by id desc limit 1", [P1]);
  assert.match(h[0].by_user, /người tin cậy/);
  // not trusted: the same góp ý waits for review
  const o = await call('POST', '/api/suggest', { pledged: true, family: FAM, person_id: P1, changes: { note: 'Góp ý của người khác' } }, ck.oth);
  assert.equal(o.status, 200); assert.equal(o.json.applied, undefined, 'not applied');
  assert.ok(o.json.id, 'a suggestion is kept');
  // trusted on P1 only: the same person's góp ý on another profile waits
  const p2 = await call('POST', '/api/suggest', { pledged: true, family: FAM, person_id: P2, changes: { note: 'Ở hồ sơ khác' } }, ck.trust);
  assert.equal(p2.json.applied, undefined, 'a trusted person applies on that profile only');
  // removed: the same member's next góp ý waits again
  await call('POST', tt(`/api/persons/${P1}/trusted`), { email: M.trust, on: false }, ck.mgr);
  const again = await call('POST', '/api/suggest', { pledged: true, family: FAM, person_id: P1, changes: { note: 'Sau khi gỡ' } }, ck.trust);
  assert.equal(again.json.applied, undefined, 'removed from the list: góp ý again');
});

test('reputation: counts the last 365 days, only the person sees their number; a manager sees the suggestion, not the number', { skip }, async () => {
  const mine = await call('GET', tt('/api/me/reputation'), undefined, ck.mem);
  assert.equal(mine.json.score, 10, 'accepted 12 minus 2 x rejected 1; the 400-day approvals are out');
  assert.equal(mine.json.accepted, 12); assert.equal(mine.json.rejected, 1); assert.equal(mine.json.days, 365);
  assert.equal((await call('GET', tt('/api/me/reputation'), undefined, ck.oth)).json.score, 0, 'another member: their own number only');
  const mgr = await call('GET', tt('/api/me/reputation'), undefined, ck.mgr);
  assert.equal(mgr.json.score, 0, 'a manager does not see the member\'s number');
  assert.equal((await call('GET', tt('/api/me/reputation'))).json.signed_in, false, 'a guest has none');
  const list = await call('GET', tt('/api/members'), undefined, ck.mgr);
  assert.equal(list.status, 200, JSON.stringify(list.json));
  const row = list.json.items.find((r) => r.email === M.mem);
  assert.equal(row.editor_suggest, true, 'a manager sees the suggestion to invite as Biên tập viên');
  assert.ok(!/"score"|"accepted"|"rejected"/.test(list.text), 'the members page carries no reputation numbers');
  assert.equal((await call('GET', tt('/api/members'), undefined, ck.oth)).status, 403, 'members do not see the members page');
  assert.equal((await call('GET', tt('/api/members'), undefined, ck.cur)).status, 403, 'a curator does not see the members page');
});

test('thresholds: family-configurable by managers; the curator threshold is never below the editor one', { skip }, async () => {
  assert.equal((await call('POST', tt('/api/gov/settings'), { editor_at: 20, curator_at: 60 }, ck.oth)).status, 403);
  assert.equal((await call('POST', tt('/api/gov/settings'), { editor_at: 60, curator_at: 50 }, ck.mgr)).status, 400);
  assert.equal((await call('POST', tt('/api/gov/settings'), { editor_at: 20, curator_at: 60 }, ck.mgr)).status, 200);
  const list = await call('GET', tt('/api/members'), undefined, ck.mgr);
  assert.equal(list.json.thresholds.editor_at, 20);
  assert.equal(list.json.items.find((r) => r.email === M.mem).editor_suggest, false, 'score 10 is below 20');
  assert.equal((await call('POST', tt('/api/gov/settings'), { editor_at: 10, curator_at: 50 }, ck.owner)).status, 200, 'reset to the defaults');
});

test('curator vote: an eligible member is proposed; an ineligible one is refused; one open vote per member', { skip }, async () => {
  assert.equal((await propose('oth', M.mem, 'grant')).status, 409, 'score 10 is below the curator threshold');
  assert.equal((await propose('out', M.cand, 'grant')).status, 403, 'not a member: cannot propose');
  const p = await propose('oth', M.cand, 'grant');
  assert.equal(p.status, 200, JSON.stringify(p.json));
  motionIds.cand = p.json.id;
  assert.equal((await propose('mem', M.cand, 'grant')).status, 409, 'one open vote per member');
  assert.equal((await voteOn('cand', motionIds.cand, 'grant')).status, 403, 'the candidate does not vote for herself');
  assert.equal((await voteOn('out', motionIds.cand, 'grant')).status, 403, 'a non-member does not vote');
  assert.equal((await voteOn('oth', motionIds.cand, 'maybe')).status, 409, 'a choice: grant or reject');
});

test('curator vote: grant with a majority of yes, and the role is set only after the vote ends', { skip }, async () => {
  const id = motionIds.cand;
  for (const [who, c] of [['owner', 'grant'], ['mgr', 'grant'], ['ed', 'grant'], ['cur', 'grant'], ['trust', 'reject']]) {
    assert.equal((await voteOn(who, id, c)).status, 200, who);
  }
  const open = await call('GET', tt('/api/gov/curators'), undefined, ck.oth);
  assert.equal(open.json.motions.find((m) => m.id === id).status, 'voting', 'still open before the 14 days end');
  assert.equal(await roleOf(M.cand), 'member', 'no promotion before the vote ends');
  await endVote(id);
  const done = await settle();
  assert.equal(done.json.motions.find((m) => m.id === id).status, 'granted');
  assert.equal(await roleOf(M.cand), 'curator');
  assert.equal((await motionOf(id)).rule, 'vote_grant');
  assert.equal((await motionOf(id)).from_role, 'member', 'the role before, for a later removal');
});

test('curator vote: reject (majority no), tie and no quorum all leave the role as it was', { skip }, async () => {
  const r = await propose('oth', M.cand2, 'grant'); motionIds.cand2 = r.json.id;
  for (const [who, c] of [['owner', 'reject'], ['mgr', 'reject'], ['ed', 'reject'], ['trust', 'reject'], ['oth', 'grant']]) await voteOn(who, motionIds.cand2, c);
  const t = await propose('mgr', M.cand4, 'grant'); motionIds.cand4 = t.json.id;
  for (const [who, c] of [['owner', 'grant'], ['mgr', 'grant'], ['ed', 'reject'], ['trust', 'reject']]) await voteOn(who, motionIds.cand4, c);
  const s = await propose('mgr', M.cand5, 'grant'); motionIds.cand5 = s.json.id;
  for (const [who, c] of [['owner', 'grant'], ['mgr', 'grant']]) await voteOn(who, motionIds.cand5, c);
  for (const id of [motionIds.cand2, motionIds.cand4, motionIds.cand5]) await endVote(id);
  await settle();
  assert.deepEqual([await motionOf(motionIds.cand2), await motionOf(motionIds.cand4), await motionOf(motionIds.cand5)].map((m) => [m.status, m.rule]),
    [['rejected', 'vote_reject'], ['rejected', 'vote_tie'], ['rejected', 'vote_no_quorum']]);
  assert.equal(await roleOf(M.cand2), 'member'); assert.equal(await roleOf(M.cand4), 'member'); assert.equal(await roleOf(M.cand5), 'member');
});

test('curator vote: a curator is voted out by the same engine; a tie keeps the curator', { skip }, async () => {
  const r = await propose('oth', M.cand, 'remove'); motionIds.rem = r.json.id;
  for (const [who, c] of [['owner', 'grant'], ['mgr', 'grant'], ['ed', 'grant'], ['trust', 'reject']]) await voteOn(who, motionIds.rem, c);
  await endVote(motionIds.rem); await settle();
  assert.equal((await motionOf(motionIds.rem)).status, 'granted');
  assert.equal(await roleOf(M.cand), 'member', 'back to the role before the curator vote');
  // a tie keeps the curator (cand3 is a curator from the start)
  const t = await propose('oth', M.cand3, 'remove'); motionIds.tie = t.json.id;
  for (const [who, c] of [['owner', 'grant'], ['mgr', 'grant'], ['ed', 'reject'], ['trust', 'reject']]) await voteOn(who, motionIds.tie, c);
  await endVote(motionIds.tie); await settle();
  assert.equal((await motionOf(motionIds.tie)).rule, 'vote_tie');
  assert.equal(await roleOf(M.cand3), 'curator', 'a tie does not remove');
  assert.equal((await propose('oth', M.mem, 'remove')).status, 409, 'not a curator: nothing to remove');
});

test('curator: merges duplicates like an editor; no manager-only action (members, roles, thresholds, trusted list, the curator role itself)', { skip }, async () => {
  assert.equal((await call('GET', tt('/api/members'), undefined, ck.cur)).status, 403);
  assert.equal((await call('POST', tt('/api/gov/settings'), { editor_at: 10, curator_at: 50 }, ck.cur)).status, 403);
  assert.equal((await call('GET', tt(`/api/persons/${P1}/trusted`), undefined, ck.cur)).status, 403);
  const memberId = (await q('select id from members where family_id=$1 and email=$2', [FAM, M.mem]))[0].id;
  assert.equal((await call('POST', tt(`/api/members/${memberId}/role`), { role: 'editor' }, ck.cur)).status, 403, 'a curator cannot change roles');
  assert.equal((await call('POST', tt(`/api/members/${memberId}/role`), { role: 'curator' }, ck.owner)).status, 400, 'the curator role is only set by a vote');
  const pv = await call('GET', `/api/merge/preview?family=${FAM}&keep=${P1}&drop=${P2}`, undefined, ck.cur);
  assert.equal(pv.status, 200, 'a curator may preview a merge: ' + pv.text);
  const pr = await call('POST', '/api/merge/propose', { family: FAM, keep: P1, drop: P2, reason: 'Hai hồ sơ cùng một người' }, ck.cur);
  assert.equal(pr.status, 200, 'a curator may propose a merge: ' + pr.text);
  assert.equal((await call('POST', '/api/merge/propose', { family: FAM, keep: P1, drop: P2, reason: 'Thử lần hai' }, ck.mem)).status, 403, 'a member may not');
});

test('the signed-in person proposes a curator (members and managers); a guest proposes nothing', { skip }, async () => {
  const oneMore = await propose('mgr', M.cand2, 'grant');
  assert.equal(oneMore.status, 200, 'a manager proposes too (cand2 is eligible, and no vote is open for her)');
  assert.equal((await propose('out', M.cand2, 'grant')).status, 403);
  const guest = await call('GET', tt('/api/gov/curators'));
  assert.equal(guest.status, 401);
});
