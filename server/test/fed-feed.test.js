// Federation F1a: the home side's signed public feed against a SCRATCH database (GP_TEST_DATABASE_URL; skipped without it).
// Living people never leave; private fields never leave; edits, deletions and "became private" come back as items or
// tombstones after the cursor; paging; the signature verifies with the well-known key and fails on one changed byte;
// a non-public tree, or allow_mirrors = false, is 404; only managers switch allow_mirrors.
'use strict';
process.env.NODE_ENV = 'test';
process.env.FED_SETTLE_S = '0';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const SIG = require('../fed-sign');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `fdf-${TAG}`; const FAM_PRIV = `fdp-${TAG}`; const FAM_OFF = `fdo-${TAG}`;
const OWNER = `fdf.owner.${TAG}@example.test`; const MEMBER = `fdf.member.${TAG}@example.test`;
const PUBLIC = 'https://gia-pha.example.test';
const LIVING_NAME = 'Lê Văn Sống';
const IDS = { dead: 'F' + TAG.toUpperCase() + 'd', child: 'F' + TAG.toUpperCase() + 'c', living: 'F' + TAG.toUpperCase() + 'l', gone: 'F' + TAG.toUpperCase() + 'g' };
let pool, close, base, ownerC, memberC, uids = {}, evId, stId, srcId;
const UID = {}; // id -> uid

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer()); let json = null; try { json = JSON.parse(buf.toString('utf8')); } catch {}
  return { status: r.status, json, buf, headers: r.headers, text: buf.toString('utf8') };
}
const one = async (sql, args) => (await pool.query(sql, args)).rows[0];
const feedUrl = (fam, q = '') => `/fed/families/${uids[fam]}/feed${q}`;
// Reads the feed from `since` to its end. Returns the items, the family object and the cursor to resume from.
async function feedAll(fam, since = '0', limit = 200) {
  let cur = String(since); const items = []; let family = null;
  for (let i = 0; i < 500; i++) {
    const r = await call('GET', feedUrl(fam, `?since=${cur}&limit=${limit}`));
    assert.equal(r.status, 200, r.text);
    family = r.json.family; items.push(...r.json.items);
    if (r.json.next === null) return { items, family, cursor: cur };
    cur = r.json.next;
  }
  throw new Error('feed did not end');
}
const keyOf = (it) => `${it.kind}:${it.uid || it.id}${it.deleted ? ':deleted' : ''}`;

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.EDITORS = '';
  process.env.PUBLIC_URL = PUBLIC;
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query(`insert into families (id, slug, name, visibility, allow_mirrors) values ($1,$1,'Họ feed thử','public',true), ($2,$2,'Họ feed kín','private',true), ($3,$3,'Họ feed tắt','public',false)`, [FAM, FAM_PRIV, FAM_OFF]);
  const ins = (id, data) => pool.query('insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4)', [id, FAM, data, OWNER]);
  await ins(IDS.dead, { name: 'Dương Văn Một', sex: 'm', born: '1950', died: '1990', gen: 1, phone: '0901234567', birth_date: '1950-03-04', note: 'ghi chú' });
  await ins(IDS.child, { name: 'Dương Thị Con', sex: 'f', born: '1975', died: '2010', gen: 2, parent: IDS.dead });
  await ins(IDS.living, { name: LIVING_NAME, sex: 'm', born: '1990', gen: 2, parent: IDS.dead, living: 'living' });
  await ins(IDS.gone, { name: 'Dương Cũ', sex: 'f', born: '1940', died: '1980', gen: 1 });
  evId = 'E' + TAG + 'ab12'; stId = 'S' + TAG + 'ab12'; srcId = 'D' + TAG + 'ab12';
  await pool.query(`insert into events (id, family_id, person_id, type, date_text, description, people) values ($1,$2,$3,'mat','1990','Mất ở Sài Gòn',$4::jsonb)`, [evId, FAM, IDS.dead, JSON.stringify([IDS.child, IDS.living])]);
  await pool.query(`insert into events (id, family_id, person_id, type, date_text, description) values ($1,$2,$3,'sinh','1990','Sự kiện người sống')`, ['E' + TAG + 'cd34', FAM, IDS.living]);
  await pool.query(`insert into stories (id, family_id, person_id, kind, title, body, people, created_by) values ($1,$2,$3,'chuyen','Chuyện','Kể về ông',$4::jsonb,$5)`, [stId, FAM, IDS.dead, JSON.stringify([IDS.living]), OWNER]);
  await pool.query(`insert into sources (id, family_id, title, kind, author, created_by) values ($1,$2,'Gia phả 1990','gia_pha','Ông Một',$3)`, [srcId, FAM, OWNER]);
  await pool.query("insert into members (email, name, family_id, role, status) values ($1,'Chủ feed',$2,'owner','active'), ($3,'Thành viên feed',$2,'member','active')", [OWNER, FAM, MEMBER]);
  for (const id of [FAM, FAM_PRIV, FAM_OFF]) uids[id] = (await one('select uid from families where id = $1', [id])).uid;
  for (const k of Object.keys(IDS)) UID[IDS[k]] = (await one('select uid from persons where id = $1', [IDS[k]])).uid;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => srv.close(r));
  ownerC = (await call('POST', '/api/test/session', { email: OWNER, name: 'Chủ feed' })).headers.get('set-cookie').split(';')[0];
  memberC = (await call('POST', '/api/test/session', { email: MEMBER, name: 'Thành viên feed' })).headers.get('set-cookie').split(';')[0];
});
test.after(async () => {
  if (skip || !pool) return;
  if (close) await close();
  for (const id of [FAM, FAM_PRIV, FAM_OFF]) {
    await pool.query('delete from fed_changes where family_id = $1', [id]).catch(() => {});
    for (const t of ['stories', 'events', 'sources', 'members', 'persons']) await pool.query(`delete from ${t} where family_id = $1`, [id]).catch(() => {});
    await pool.query('delete from families where id = $1', [id]).catch(() => {});
  }
  await pool.end().catch(() => {});
});

test('living people never appear: not as a person, an event, a story, a link or a name', { skip }, async () => {
  const r = await feedAll(FAM);
  const living = UID[IDS.living];
  assert.equal(r.items.some((i) => i.uid === living || i.person_uid === living), false);
  assert.equal(r.items.some((i) => i.kind === 'event' && i.description === 'Sự kiện người sống'), false);
  assert.equal(r.items.some((i) => (i.people || []).includes(living)), false, 'a tag of a living person is dropped');
  const rel = r.items.find((i) => i.kind === 'relation' && i.uid === UID[IDS.dead]);
  assert.ok(rel, 'the dead parent has a relation item');
  assert.equal(rel.links.some((l) => l.child === living || l.parent === living), false, 'no link to a living person');
  assert.equal(rel.links.some((l) => l.child === UID[IDS.child]), true, 'the dead child link stays');
  assert.equal(JSON.stringify(r.items).includes(LIVING_NAME), false, 'the living name is nowhere in the page');
});

test('private fields never appear: phone, full birth date and the internal relation keys stay home', { skip }, async () => {
  const r = await feedAll(FAM);
  const dead = r.items.find((i) => i.kind === 'person' && i.uid === UID[IDS.dead]);
  assert.ok(dead, 'the dead person is published');
  assert.equal(dead.data.name, 'Dương Văn Một');
  assert.equal(dead.data.born, '1950');
  assert.equal('phone' in dead.data, false);
  assert.equal('birth_date' in dead.data, false);
  assert.equal('parent' in dead.data, false, 'relation keys are sent as links, not as this server\'s ids');
  const text = r.items.map((i) => JSON.stringify(i)).join('\n');
  assert.equal(text.includes('0901234567'), false);
  assert.equal(text.includes('1950-03-04'), false);
  assert.equal(text.includes(IDS.dead), false, 'internal ids do not travel');
  assert.equal(r.items.some((i) => i.kind === 'story' && i.body === 'Kể về ông'), true, 'the public story is there');
  assert.equal(JSON.stringify(r.items).includes(OWNER), false, 'the author of a story stays home');
});

test('edit after the cursor: the new state comes back, the old read did not repeat it', { skip }, async () => {
  const first = await feedAll(FAM);
  await pool.query("update persons set data = data || $2::jsonb where id = $1", [IDS.dead, { name: 'Dương Văn Hai' }]);
  const after = await feedAll(FAM, first.cursor);
  const p = after.items.filter((i) => i.kind === 'person' && i.uid === UID[IDS.dead]);
  assert.equal(p.length, 1);
  assert.equal(p[0].data.name, 'Dương Văn Hai');
  assert.equal(after.items.some((i) => i.kind === 'person' && i.uid === UID[IDS.gone]), false, 'an unchanged person is not sent again');
  const none = await feedAll(FAM, after.cursor);
  assert.deepEqual(none.items, [], 'nothing new after the last cursor');
});

test('a living person changed is silent: no tombstone, the uid stays home', { skip }, async () => {
  const c0 = (await feedAll(FAM)).cursor;
  await pool.query("update persons set data = data || '{\"note\":\"đổi\"}'::jsonb where id = $1", [IDS.living]);
  await pool.query("update persons set deleted = true where id = $1", [IDS.living]);
  const r = await feedAll(FAM, c0);
  assert.equal(JSON.stringify(r.items).includes(UID[IDS.living]), false);
  assert.equal(r.items.some((i) => i.deleted), false, 'no tombstone for a person who was never public');
  assert.equal(r.items.some((i) => i.kind === 'person' && i.uid === UID[IDS.dead] && !i.deleted), true, 'the public parent is refreshed (a neighbour)');
});

test('delete: a removed person, a removed event and a removed source come back as tombstones', { skip }, async () => {
  const c0 = (await feedAll(FAM)).cursor;
  await pool.query('update persons set deleted = true where id = $1', [IDS.gone]);
  await pool.query('delete from events where id = $1', [evId]);
  await pool.query('update sources set deleted_at = now() where id = $1', [srcId]);
  const r = await feedAll(FAM, c0);
  const keys = r.items.map(keyOf);
  assert.ok(keys.includes(`person:${UID[IDS.gone]}:deleted`), 'person tombstone');
  assert.ok(keys.includes(`event:${evId}:deleted`), 'event tombstone');
  assert.ok(keys.includes(`source:${srcId}:deleted`), 'source tombstone');
  assert.equal(r.items.find((i) => i.kind === 'person' && i.uid === UID[IDS.gone]).deleted, true);
});

test('became private: a person who is living again comes back as a tombstone, with the events and stories that hang off them', { skip }, async () => {
  // a new dead person with an event and a story, then made living
  const id = 'F' + TAG.toUpperCase() + 'v';
  await pool.query("insert into persons (id, family_id, data, updated_by) values ($1,$2,$3,$4)", [id, FAM, { name: 'Dương Tạm', sex: 'm', born: '1930', died: '1960' }, OWNER]);
  const evx = 'E' + TAG + 'vv01';
  await pool.query("insert into events (id, family_id, person_id, type, date_text) values ($1,$2,$3,'sinh','1930')", [evx, FAM, id]);
  const c0 = (await feedAll(FAM)).cursor;
  await pool.query("update persons set data = (data - 'died') || '{\"living\":\"living\"}'::jsonb where id = $1", [id]);
  const r = await feedAll(FAM, c0);
  const uid = (await one('select uid from persons where id = $1', [id])).uid;
  assert.ok(r.items.some((i) => i.kind === 'person' && i.uid === uid && i.deleted), 'person tombstone');
  assert.ok(r.items.some((i) => i.kind === 'event' && i.id === evx && i.deleted), 'its event tombstone');
  assert.equal(r.items.some((i) => i.kind === 'person' && i.uid === uid && !i.deleted), false, 'no person data');
});

test('paging: a small limit reaches the same items as one big page', { skip }, async () => {
  const big = await feedAll(FAM, '0', 200);
  const small = await feedAll(FAM, '0', 2);
  assert.deepEqual([...new Set(small.items.map(keyOf))].sort(), [...new Set(big.items.map(keyOf))].sort());
  const p1 = await call('GET', feedUrl(FAM, '?since=0&limit=2'));
  assert.equal(p1.json.items.length > 0 || p1.json.next === null, true);
  assert.ok(p1.json.next !== null, 'a page with changes has a cursor');
  assert.equal((await call('GET', feedUrl(FAM, '?since=0&limit=201'))).status, 400, 'limit above 200');
  assert.equal((await call('GET', feedUrl(FAM, '?since=-1'))).status, 400, 'bad cursor');
});

test('signature: verifies with the well-known key, and fails when one byte changes', { skip }, async () => {
  const wk = await call('GET', '/.well-known/giapha');
  const r = await call('GET', feedUrl(FAM, '?since=0&limit=200'));
  const h = r.headers.get('gp-signature');
  assert.ok(h, 'header present');
  assert.equal(SIG.verify(r.buf, h, wk.json.public_key, PUBLIC + '/.well-known/giapha'), true);
  const t = Buffer.from(r.buf); t[t.length - 3] ^= 1;
  assert.equal(SIG.verify(t, h, wk.json.public_key, PUBLIC + '/.well-known/giapha'), false, 'one byte changed');
  assert.equal(wk.json.feed, PUBLIC + '/fed/families/{uid}/feed');
});

test('a tree that is not public, or whose managers turned mirrors off, is 404; only managers set the switch', { skip }, async () => {
  assert.equal((await call('GET', `/fed/families/${uids[FAM_PRIV]}/feed`)).status, 404, 'private tree');
  assert.equal((await call('GET', `/fed/families/${uids[FAM_OFF]}/feed`)).status, 404, 'allow_mirrors false in the table');
  assert.equal((await call('GET', `/fed/families/00000000-0000-4000-8000-000000000000/feed`)).status, 404, 'unknown tree');
  assert.equal((await call('GET', `/fed/families/not-a-uuid/feed`)).status, 404);
  assert.equal((await call('POST', `/api/families/${FAM}/mirrors`, { allow: false })).status, 401, 'guest');
  assert.equal((await call('POST', `/api/families/${FAM}/mirrors`, { allow: false }, memberC)).status, 403, 'member');
  assert.equal((await call('POST', `/api/families/${FAM}/mirrors`, { allow: 'no' }, ownerC)).status, 400, 'not a boolean');
  const off = await call('POST', `/api/families/${FAM}/mirrors`, { allow: false }, ownerC);
  assert.equal(off.status, 200, off.text);
  assert.equal((await call('GET', feedUrl(FAM))).status, 404, 'switched off: 404');
  const fam = await call('GET', `/api/families/${FAM}`);
  assert.equal(fam.json.allow_mirrors, false, 'the settings show the switch');
  assert.equal((await call('POST', `/api/families/${FAM}/mirrors`, { allow: true }, ownerC)).status, 200);
  assert.equal((await call('GET', feedUrl(FAM))).status, 200, 'switched on again');
});

test('the family object carries uid, slug, name and this server as home', { skip }, async () => {
  const r = await feedAll(FAM);
  assert.deepEqual(r.family, { uid: uids[FAM], slug: FAM, name: 'Họ feed thử', home: PUBLIC });
});
