// Governance G1 on a SCRATCH database (GP_TEST_DATABASE_URL, skipped without it): the Honor Code is stored on the account
// (pledged, /api/me), a change and a góp ý keep their reason (history, suggestions, review queue), watching a profile
// makes at most one notice per person per watcher per day, the actor is not told, and a watcher who may not see a living
// person gets the notice without the name.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `g1-${TAG}`;
const OWNER = `g1.owner.${TAG}@example.test`; const EDITOR = `g1.editor.${TAG}@example.test`;
const WATCHER = `g1.watcher.${TAG}@example.test`; const OUTSIDER = `g1.outsider.${TAG}@example.test`;
const LIVING = 'P' + String(crypto.randomInt(10000, 99999)); const DECEASED = 'P' + String(crypto.randomInt(10000, 99999) + 1);
let base, pool, close; const ck = {};

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
}
const session = async (email, pledged = true) => (await fetch(base + '/api/test/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, name: email, pledged }) })).headers.get('set-cookie').split(';')[0];

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  const { app, pool: p } = require('../server'); pool = p;
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  await pool.query("insert into families (id, slug, name, han, visibility) values ($1,$1,'Họ G1 Thử','',  'public')", [FAM]);
  await pool.query("insert into relation_migrations (family_id, migrated_by) values ($1, 'test') on conflict do nothing", [FAM]); // relation writes need the table form
  await pool.query(`insert into persons (id, data, updated_by, family_id) values
    ($1, $3, 'test', $4), ($2, $5, 'test', $4)`, [LIVING, DECEASED,
    { name: 'Lê Thị Sống', sex: 'f', born: '1990' }, FAM, { name: 'Dương Văn Mất', sex: 'm', born: '1930', died: '1990' }]);
  await pool.query(`insert into members (email, name, role, status, family_id) values ($1,'owner','owner','active',$4),
    ($2,'editor','editor','active',$4), ($3,'watcher','member','active',$4)`, [OWNER, EDITOR, WATCHER, FAM]);
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`; close = () => new Promise((r) => srv.close(r));
  for (const e of [OWNER, EDITOR, WATCHER, OUTSIDER]) ck[e] = await session(e, e !== EDITOR); // EDITOR has not agreed to the pledge yet
});
test.after(async () => { if (skip) return; if (close) await close(); if (pool) await pool.end(); });

const q = (sql, args) => pool.query(sql, args).then((r) => r.rows);
const q1 = `?family=${FAM}`;

test('reason: an editor change keeps it in history; the history of a person shows it', { skip }, async () => {
  const r = await call('POST', `/api/ops${q1}`, { family: FAM, ops: [{ op_id: 'g1-op-' + TAG, id: LIVING, fields: { note: 'Ghi chú thử' }, reason: '  Theo sổ gia phả năm 1960  ' }] }, ck[EDITOR]);
  assert.equal(r.status, 200); assert.deepEqual(r.json.applied, ['g1-op-' + TAG]);
  const h = await call('GET', `/api/history/${LIVING}`, undefined, ck[OWNER]);
  const row = h.json.find((x) => x.field === 'note');
  assert.ok(row, 'history row for the field');
  assert.equal(row.reason, 'Theo sổ gia phả năm 1960');
});


test('agreement: given with the account (signup), /api/me reports the date and how; a guest has none', { skip }, async () => {
  const guest = await call('GET', '/api/me');
  assert.equal(guest.json.pledged_at, null, 'no account on this device');
  const me = await call('GET', '/api/me', undefined, ck[EDITOR]);
  assert.ok(me.json.pledged_at, 'the account has its date');
  assert.equal(me.json.pledged_how, 'khi tạo tài khoản', 'created by sign-up');
});

test('write gate: an account without the pledge reads but gets 428 on a write; POST /api/me/pledge records it once', { skip }, async () => {
  const NEWCOMER = `g1.new.${TAG}@example.test`;
  await pool.query("insert into members (email, name, role, status, family_id) values ($1,'newcomer','editor','active',$2)", [NEWCOMER, FAM]);
  const cookie = await session(NEWCOMER);
  const sub = 'test-' + crypto.createHash('sha256').update(NEWCOMER).digest('hex').slice(0, 20);
  const [{ account_id: aid }] = await q("select account_id from identities where type = 'google' and provider_sub = $1", [sub]);
  await pool.query('update accounts set pledged_at = null where id = $1', [aid]); // an account from before the pledge (no backfill)
  const me = await call('GET', '/api/me', undefined, cookie);
  assert.equal(me.json.pledge_required, true, '/api/me asks for it'); assert.equal(me.json.pledged_at, null);
  const op = () => call('POST', `/api/ops${q1}`, { family: FAM, ops: [{ op_id: 'g1-gate-' + TAG, id: LIVING, fields: { job: 'Sau khi đồng ý' } }] }, cookie);
  const blocked = await op();
  assert.equal(blocked.status, 428, 'a write is refused'); assert.deepEqual(blocked.json, { error: 'pledge_required' });
  assert.equal((await call('POST', `/api/persons/${DECEASED}/watch${q1}`, { on: true }, cookie)).status, 428, 'every write, not only /api/ops');
  assert.equal((await call('GET', `/api/history/${LIVING}`, undefined, cookie)).status, 200, 'reads still work');
  const atSignin = async () => (await q("select 1 from pledge_audit where account_id=$1 and note='đồng ý khi đăng nhập'", [aid])).length;
  const agreed = await call('POST', '/api/me/pledge', {}, cookie);
  assert.equal(agreed.status, 200); assert.equal(agreed.json.pledge_required, false); assert.equal(agreed.json.pledged_how, 'khi đăng nhập');
  assert.ok((await q('select pledged_at from accounts where id=$1', [aid]))[0].pledged_at, 'pledged_at is set');
  assert.equal(await atSignin(), 1, 'one audit row');
  assert.equal((await call('POST', '/api/me/pledge', {}, cookie)).status, 200, 'idempotent');
  assert.equal(await atSignin(), 1, 'a second agree adds no row');
  const edited = await op();
  assert.equal(edited.status, 200, 'the write goes through once agreed'); assert.deepEqual(edited.json.applied, ['g1-gate-' + TAG]);
  const guest = await call('POST', '/api/suggest', { family: FAM, person_id: DECEASED, changes: { note: 'Khách không cần cờ' }, by_name: 'Khách', reason: 'Nghe kể' });
  assert.equal(guest.status, 200, 'a guest góp ý is not gated: ' + JSON.stringify(guest.json));
  assert.equal((await call('POST', '/api/me/pledge', {})).status, 401, 'no account, nothing to agree');
});

test('the Honor Code is recorded once at creation: the audit names how; a second sign-in does not add one', { skip }, async () => {
  const EMAIL = `g1.audit.${TAG}@example.test`;
  await session(EMAIL, false);
  const sub = 'test-' + crypto.createHash('sha256').update(EMAIL).digest('hex').slice(0, 20);
  const [{ account_id: aid }] = await q("select account_id from identities where type = 'google' and provider_sub = $1", [sub]);
  assert.deepEqual((await q('select note from pledge_audit where account_id=$1', [aid])).map((x) => x.note), ['đồng ý cam kết qua signup']);
  await session(EMAIL, false);
  assert.equal((await q('select note from pledge_audit where account_id=$1', [aid])).length, 1, 'recorded once');
});

test('migration 061 records no consent for existing accounts (MASTER 2026-12-01): pledged_at stays NULL, no audit row; new accounts default to now(); a re-run changes nothing', { skip }, async () => {
  const OLD = `g1.old.${TAG}@example.test`;
  const { rows: [acc] } = await pool.query("insert into accounts (name, created_at, pledged_at) values ('cũ', now() - interval '400 days', null) returning id, created_at");
  await pool.query("insert into identities (account_id, type, value_norm, verified_at, is_primary) values ($1, 'email', $2, now(), true)", [acc.id, OLD]);
  const file = fs.readFileSync(path.join(__dirname, '..', 'migrations', '061_pledge_at_creation.sql'), 'utf8');
  await pool.query(file); await pool.query(file);
  const [a] = await q('select pledged_at from accounts where id=$1', [acc.id]);
  assert.equal(a.pledged_at, null, 'no backfilled consent: the account pledges itself at its next sign-in');
  assert.equal((await q('select 1 from pledge_audit where account_id=$1', [acc.id])).length, 0, 'no audit row written for it');
  const { rows: [fresh] } = await pool.query("insert into accounts (name) values ('mới') returning pledged_at");
  assert.ok(fresh.pledged_at, 'a new account gets pledged_at by default');
});

test('reason and pledge on a góp ý: stored, shown to the editors in the queue, kept when the editor approves', { skip }, async () => {
  const s = await call('POST', '/api/suggest', { family: FAM, person_id: DECEASED, changes: { note: 'Góp ý thử' }, by_name: 'Khách', reason: 'Nghe kể lại', pledged: true });
  assert.equal(s.status, 200, JSON.stringify(s.json));
  const list = await call('GET', `/api/suggestions?status=pending&family=${FAM}`, undefined, ck[OWNER]);
  const item = list.json.items.find((x) => x.id === s.json.id);
  assert.ok(item, 'in the review queue');
  assert.equal(item.why, 'Nghe kể lại'); assert.equal(item.pledged, true);
  const ok = await call('POST', `/api/suggestions/${s.json.id}/approve`, {}, ck[OWNER]);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const h = await call('GET', `/api/history/${DECEASED}`, undefined, ck[OWNER]);
  assert.equal(h.json.find((x) => x.field === 'note').reason, 'Nghe kể lại', 'the approved change keeps the reason');
});

test('watch: a member watches a profile; the list and the toggle show it; off removes it', { skip }, async () => {
  const on = await call('POST', `/api/persons/${DECEASED}/watch${q1}`, { on: true }, ck[WATCHER]);
  assert.equal(on.status, 200); assert.equal(on.json.watching, true);
  assert.deepEqual((await call('GET', `/api/watches${q1}`, undefined, ck[WATCHER])).json.ids, [DECEASED]);
  const guest = await call('POST', `/api/persons/${DECEASED}/watch${q1}`, { on: true });
  assert.equal(guest.status, 401, 'a guest cannot watch');
  await call('POST', `/api/persons/${DECEASED}/watch${q1}`, { on: false }, ck[WATCHER]);
  assert.deepEqual((await call('GET', `/api/watches${q1}`, undefined, ck[WATCHER])).json.ids, []);
  await call('POST', `/api/persons/${DECEASED}/watch${q1}`, { on: true }, ck[WATCHER]); // on again for the notice tests
});

test('notice: a change makes one notice per watcher per person per day; the actor is not told', { skip }, async () => {
  const before = (await call('GET', '/api/notices' + q1, undefined, ck[WATCHER])).json.items.length;
  const edit = (n) => call('POST', `/api/ops${q1}`, { family: FAM, ops: [{ op_id: `g1-n-${TAG}-${n}`, id: DECEASED, fields: { job: 'Thợ mộc ' + n } }] }, ck[EDITOR]);
  assert.equal((await edit(1)).status, 200);
  assert.equal((await edit(2)).status, 200, 'a second change the same day');
  const [{ n }] = await q("select count(*)::int n from notices where email=$1 and kind=$2", [WATCHER, 'watch:' + DECEASED]);
  assert.equal(n, 1, 'one notice per person per watcher per day');
  const items = (await call('GET', '/api/notices' + q1, undefined, ck[WATCHER])).json.items;
  assert.equal(items.length, before + 1, 'the notice shows in the notices banner');
  assert.match(items[0].body, /Dương Văn Mất/, 'a member sees the name of a deceased person');
  // the actor who watches the profile is not told about their own change
  await call('POST', `/api/persons/${DECEASED}/watch${q1}`, { on: true }, ck[EDITOR]);
  assert.equal((await edit(3)).status, 200);
  const own = await q("select count(*)::int n from notices where email=$1 and kind=$2", [EDITOR, 'watch:' + DECEASED]);
  assert.equal(own[0].n, 0, 'no notice for the actor');
});

test('privacy: a watcher who may not see a living person gets the notice without the name', { skip }, async () => {
  await call('POST', `/api/persons/${LIVING}/watch${q1}`, { on: true }, ck[OUTSIDER]);
  assert.equal((await call('POST', `/api/ops${q1}`, { family: FAM, ops: [{ op_id: `g1-p-${TAG}`, id: LIVING, fields: { job: 'Kỹ sư' } }] }, ck[EDITOR])).status, 200);
  const items = (await call('GET', '/api/notices' + q1, undefined, ck[OUTSIDER])).json.items;
  assert.equal(items.length, 1);
  assert.equal(items[0].body, 'Một hồ sơ bạn theo dõi vừa được cập nhật.');
  assert.ok(!items[0].body.includes('Lê Thị Sống'));
});

test('reason on a life event (an editor writes it at once): kept on its history row', { skip }, async () => {
  const body = { op_id: 'g1-ev-' + TAG, person_id: DECEASED, reason: 'Ông cháu kể lại', event: { type: 'mat', date_text: '1990', place: '', description: 'Thử', people: [], sources: [], photos: [], is_preferred: true } };
  const r = await call('POST', `/api/events${q1}`, body, ck[EDITOR]);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const rows = await q("select reason from history where person_id=$1 and by_user=$2 and reason is not null order by at desc limit 1", [DECEASED, 'editor']);
  assert.equal(rows[0] && rows[0].reason, 'Ông cháu kể lại');
});

test('watch notice on a relation change and on an event delete (one per person per day, the same privacy)', { skip }, async () => {
  const A = 'P' + String(crypto.randomInt(10000, 99999) + 2); const B = 'P' + String(crypto.randomInt(10000, 99999) + 3);
  await pool.query("insert into persons (id, data, updated_by, family_id) values ($1, $3, 'test', $4), ($2, $3, 'test', $4)",
    [A, B, { name: 'Trần Văn Quan', sex: 'm', born: '1930', died: '1990' }, FAM]);
  await call('POST', `/api/persons/${A}/watch${q1}`, { on: true }, ck[WATCHER]);
  const rel = await call('POST', `/api/relations${q1}`, { action: 'add', kind: 'parent_child', parent_id: DECEASED, child_id: A, pc_kind: 'ruot', op_id: 'g1-rel-' + TAG }, ck[EDITOR]);
  assert.equal(rel.status, 200, JSON.stringify(rel.json));
  const [{ n: nRel }] = await q("select count(*)::int n from notices where email=$1 and kind=$2", [WATCHER, 'watch:' + A]);
  assert.equal(nRel, 1, 'a relation change notifies the watcher of the person it joins');
  await call('POST', `/api/persons/${B}/watch${q1}`, { on: true }, ck[WATCHER]);
  const ev = await call('POST', `/api/events${q1}`, { op_id: 'g1-evd-' + TAG, person_id: B, event: { type: 'mat', date_text: '1990', place: '', description: 'Thử xóa', people: [], sources: [], photos: [], is_preferred: true } }, ck[EDITOR]);
  assert.equal(ev.status, 200, JSON.stringify(ev.json));
  const [{ n: n0 }] = await q("select count(*)::int n from notices where email=$1 and kind=$2", [WATCHER, 'watch:' + B]);
  assert.equal(n0, 1, 'the add notifies');
  await q('delete from notices where email=$1 and kind=$2', [WATCHER, 'watch:' + B]);
  const del = await call('POST', `/api/events/${ev.json.event.id}/delete${q1}`, { op_id: 'g1-evdel-' + TAG }, ck[EDITOR]);
  assert.equal(del.status, 200, JSON.stringify(del.json));
  const [{ n: n1 }] = await q("select count(*)::int n from notices where email=$1 and kind=$2", [WATCHER, 'watch:' + B]);
  assert.equal(n1, 1, 'an event delete notifies the watcher too');
});
