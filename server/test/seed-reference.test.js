// Reference-tree seed (scripts/seed-reference.js) on a SCRATCH database: the dry run writes nothing; apply creates the
// expected rows; a re-run creates 0; a person with another QID, or a QID held by a non-reference family, is never
// touched; no living people. Builder rules (scripts/build-reference-specs.js) on a synthetic dataset.
// Needs GP_TEST_DATABASE_URL (scratch DB); skipped otherwise.
'use strict';
process.env.NODE_ENV = 'test'; // the app's test-only session route (POST /api/test/session) is registered at require time
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { Pool } = require('pg');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const SERVER = path.resolve(__dirname, '..');
const TAG = crypto.randomBytes(3).toString('hex');
const BASE = 900000000 + Math.floor(Math.random() * 50000000); // QIDs unique per run (matching is global by QID)
const qid = (i) => `Q${BASE + i}`;
const SLUG1 = `ref-test-${TAG}`; const SLUG2 = `ref-test2-${TAG}`;
const DEMO = 'duong'; // the app's seeded family: must never change
let pool, dir, specFile, specRedo;

const run = (args) => new Promise((resolve) => execFile(process.execPath, args, { cwd: SERVER, env: { ...process.env, DATABASE_URL: URL_ }, timeout: 120000 },
  (err, stdout, stderr) => resolve({ code: err ? err.code || 1 : 0, out: `${stdout}${stderr}` })));
const total = (out) => { const m = /TOTAL create=(\d+) update=(\d+) skip=(\d+) conflict=(\d+)/.exec(out); return m ? m.slice(1).map(Number) : null; };
const yearOf = (s) => {
  if (/^trước CN/.test(s || '')) return -Infinity;
  const m = /(\d+)/.exec(s || '');
  return m ? parseInt(m[1], 10) : null;
};

const A = qid(1); const B = qid(2); const C = qid(3); const D = qid(4); const E = qid(5); const OTHER = qid(6);
function spec(withB) {
  const persons = [
    { ref: A, name: 'Tổ A', alt_names: ['A-romaji', '甲'], sex: 'm', group: A, order: 1, born: '900', died: '950', source_url: 'https://example.test/A' },
    { ref: B, name: 'Con B', sex: 'f', born: '920', died: '970', ...(withB ? { note: 'đổi' } : {}) },
    { ref: C, name: 'Vợ C', born: 'khoảng 905' },
    { ref: D, name: 'Thần D', note: 'Truyền thuyết. Không có ngày chính xác.' },
  ];
  return { trees: [{ slug: SLUG1, name: `Họ Thử ${TAG}`, surname: 'Thử', han: '試', country: 'VN', visibility: 'public',
    tags: ['tham-khao', 'chua-xac-minh'], source: 'test', persons,
    links: [{ parent: A, child: B }, { a: A, b: C, kind: 'couple' }] }] };
}
const conflictTree = { trees: [{ slug: SLUG2, name: `Họ Thử 2 ${TAG}`, visibility: 'public', tags: [], source: 'test',
  persons: [{ ref: E, name: 'Người E' }], links: [] }] };

test.before(async () => {
  if (skip) return;
  pool = new Pool({ connectionString: URL_ });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refseed-'));
  specFile = path.join(dir, 'spec.json'); specRedo = path.join(dir, 'spec-redo.json');
  fs.writeFileSync(specFile, JSON.stringify({ trees: [...spec(false).trees, ...conflictTree.trees] }));
  fs.writeFileSync(specRedo, JSON.stringify(spec(true)));
  // a QID already held by the seeded (non-reference) family: the tree that wants it must be refused, not touched
  await pool.query("insert into persons (id, data, family_id) values ($1, $2, $3) on conflict do nothing",
    [`X${TAG}e`, { name: 'Người E gốc', ext: { wikidata: E } }, DEMO]);
});
test.after(async () => {
  if (skip) return;
  await pool.end();
  fs.rmSync(dir, { recursive: true, force: true });
});

const count = async (sql, args) => Number((await pool.query(sql, args)).rows[0].n);

test('dry run (default) writes nothing and reports the plan', { skip }, async () => {
  const before = await count('select count(*)::int n from persons where family_id = $1', [SLUG1]);
  const r = await run(['scripts/seed-reference.js', specFile]);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /DRY RUN: nothing written/);
  assert.match(r.out, new RegExp(`\\[${SLUG1}\\][\\s\\S]*persons {7}create 4 \\| update 0 \\| skip 0 \\| conflict 0`));
  assert.match(r.out, new RegExp(`\\[${SLUG2}\\][\\s\\S]*conflict 1`));
  assert.match(r.out, /CONFLICT .*is in family duong/);
  // creates: tree 1 only (family 1 + persons 4 + parent_child 1 + couple 1); tree 2 is blocked, so it adds 1 conflict
  assert.deepStrictEqual(total(r.out), [7, 0, 0, 1]);
  assert.strictEqual(await count('select count(*)::int n from families where id = $1', [SLUG1]), 0);
  assert.strictEqual(await count('select count(*)::int n from persons where family_id = $1', [SLUG1]), before);
});

test('apply creates the expected rows; the conflicting tree is skipped whole', { skip }, async () => {
  const r = await run(['scripts/seed-reference.js', specFile, '--apply']);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /APPLIED: 1 of 2 tree\(s\)/);
  assert.match(r.out, /tree skipped \(conflicts\)/);
  const fam = (await pool.query('select id, visibility, han, name from families where id = $1', [SLUG1])).rows[0];
  assert.deepStrictEqual([fam.id, fam.visibility, fam.han], [SLUG1, 'public', '試']);
  const owner = (await pool.query("select m.role, m.status, a.id as acc from members m join accounts a on a.id = m.account_id where m.family_id = $1 and m.email = 'reference@giapha.invalid'", [SLUG1])).rows[0];
  assert.deepStrictEqual([owner.role, owner.status], ['owner', 'active']);
  assert.strictEqual(await count('select count(*)::int n from persons where family_id = $1', [SLUG1]), 4);
  assert.strictEqual(await count('select count(*)::int n from parent_child where family_id = $1', [SLUG1]), 1);
  assert.strictEqual(await count('select count(*)::int n from couple where family_id = $1', [SLUG1]), 1);
  assert.strictEqual(await count('select count(*)::int n from relation_migrations where family_id = $1', [SLUG1]), 1);
  const ext = (await pool.query("select data->'ext' as e from persons where data->'ext'->>'wikidata' = $1", [A])).rows[0].e;
  assert.deepStrictEqual([ext.group, ext.order], [A, 1], 'group and order stored in ext');
  assert.strictEqual(await count('select count(*)::int n from families where id = $1', [SLUG2]), 0);
  // the conflicting person in the seeded family is unchanged
  const e = (await pool.query('select data, version, family_id from persons where id = $1', [`X${TAG}e`])).rows[0];
  assert.strictEqual(e.family_id, DEMO);
  assert.strictEqual(e.data.name, 'Người E gốc');
});

test('a person with another QID in the reference family is never touched', { skip }, async () => {
  const other = await pool.query('insert into persons (id, data, family_id) values ($1, $2, $3) returning version', [`X${TAG}o`, { name: 'Tổ A', ext: { wikidata: OTHER } }, SLUG1]);
  const r = await run(['scripts/seed-reference.js', specFile, '--apply']);
  assert.strictEqual(r.code, 0, r.out);
  const row = (await pool.query('select data, version from persons where id = $1', [`X${TAG}o`])).rows[0];
  assert.deepStrictEqual(row.data, { name: 'Tổ A', ext: { wikidata: OTHER } });
  assert.strictEqual(Number(row.version), Number(other.rows[0].version));
});

test('re-run creates nothing and updates nothing', { skip }, async () => {
  const persons = await count('select count(*)::int n from persons where family_id = $1', [SLUG1]);
  const r = await run(['scripts/seed-reference.js', specFile, '--apply']);
  assert.strictEqual(r.code, 0, r.out);
  const [create, update] = total(r.out);
  assert.strictEqual(create, 0);
  assert.strictEqual(update, 0);
  assert.strictEqual(await count('select count(*)::int n from persons where family_id = $1', [SLUG1]), persons);
  assert.strictEqual(await count("select count(*)::int n from persons where data->'ext'->>'wikidata' = any($1)", [[A, B, C, D]]), 4);
});

test('a changed spec field updates the matched person (history row), omitted fields stay', { skip }, async () => {
  const r = await run(['scripts/seed-reference.js', specRedo, '--apply']);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /persons {7}create 0 \| update 1 \| skip 3/);
  const b = (await pool.query("select data from persons where data->'ext'->>'wikidata' = $1", [B])).rows[0].data;
  assert.strictEqual(b.note, 'đổi');
  assert.strictEqual(b.name, 'Con B');
  assert.strictEqual(await count("select count(*)::int n from history where person_id = (select id from persons where data->'ext'->>'wikidata' = $1) and field = 'note' and source = 'seed'", [B]), 1);
});

test('no living people in the reference tree', { skip }, async () => {
  const rows = (await pool.query("select data from persons where family_id = $1 and data->'ext'->>'wikidata' = any($2)", [SLUG1, [A, B, C, D]])).rows;
  assert.strictEqual(rows.length, 4);
  for (const { data } of rows) {
    const ok = data.died || /^Truyền thuyết\./.test(data.note || '') || (yearOf(data.born) !== null && yearOf(data.born) <= 1926);
    assert.ok(ok, `living or unknown: ${data.name}`);
  }
});

test('a grown spec adds only the new person and link: matched persons keep their rows and versions', { skip }, async () => {
  // the seeded tree gains one legendary person (F) under A: F is created, A..D and the old links are skipped
  const F = qid(7);
  const grown = JSON.parse(JSON.stringify(spec(true)));
  grown.trees[0].persons.push({ ref: F, name: 'Thần F', note: 'Truyền thuyết. Không có ngày chính xác.' });
  grown.trees[0].links.push({ parent: A, child: F });
  const growFile = path.join(dir, 'spec-grow.json');
  fs.writeFileSync(growFile, JSON.stringify(grown));
  const versions = async () => Object.fromEntries((await pool.query('select data->\'ext\'->>\'wikidata\' as q, version from persons where family_id = $1', [SLUG1])).rows.map((r) => [r.q, Number(r.version)]));
  const beforeV = await versions();
  const beforeLinks = await count('select count(*)::int n from parent_child where family_id = $1', [SLUG1]);
  const dry = await run(['scripts/seed-reference.js', growFile]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, new RegExp(`\\[${SLUG1}\\][\\s\\S]*persons {7}create 1 \\| update 0 \\| skip 4 \\| conflict 0`));
  assert.match(dry.out, /parent_child  create 1 \| skip 1/);
  assert.match(dry.out, /couple        create 0 \| skip 1/);
  assert.deepStrictEqual(total(dry.out), [2, 0, 7, 0]); // create: person + parent_child; skip: 4 persons, 1 link, 1 couple, the family
  const r = await run(['scripts/seed-reference.js', growFile, '--apply']);
  assert.strictEqual(r.code, 0, r.out);
  const afterV = await versions();
  assert.strictEqual(Object.keys(afterV).length, Object.keys(beforeV).length + 1);
  for (const q of [A, B, C, D]) assert.strictEqual(afterV[q], beforeV[q], `${q} row version must not change`);
  assert.strictEqual(await count('select count(*)::int n from parent_child where family_id = $1', [SLUG1]), beforeLinks + 1);
  // a second run of the grown spec is a no-op
  const again = await run(['scripts/seed-reference.js', growFile, '--apply']);
  assert.deepStrictEqual(total(again.out), [0, 0, 9, 0]);
});

test('an emblem PNG is stored once (create, then skip) and replaced when the file changes; a non-PNG is refused', { skip }, async () => {
  const png1 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('emblem-one')]);
  const png2 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('emblem-two')]);
  fs.writeFileSync(path.join(dir, 'e1.png'), png1);
  fs.writeFileSync(path.join(dir, 'e2.png'), png2);
  fs.writeFileSync(path.join(dir, 'bad.png'), Buffer.from('<svg></svg>'));
  const withEmblem = (file) => { const sp = JSON.parse(JSON.stringify(spec(true))); sp.trees[0].emblem = file; const f = path.join(dir, `emb-${file}.json`); fs.writeFileSync(f, JSON.stringify(sp)); return f; };
  const row = async () => (await pool.query("select mime, length(data) n, encode(sha256(data), 'hex') h from family_emblems where family_id = $1", [SLUG1])).rows[0];
  const e1 = withEmblem('e1.png');
  const dry = await run(['scripts/seed-reference.js', e1]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, new RegExp(`\\[${SLUG1}\\][\\s\\S]*emblem        create`));
  assert.strictEqual(await row(), undefined, 'dry run writes nothing');
  const r1 = await run(['scripts/seed-reference.js', e1, '--apply']);
  assert.strictEqual(r1.code, 0, r1.out);
  let got = await row();
  assert.deepStrictEqual([got.mime, Number(got.n)], ['image/png', png1.length]);
  const again = await run(['scripts/seed-reference.js', e1, '--apply']);
  assert.match(again.out, /emblem        skip/);
  const e2 = withEmblem('e2.png');
  const r2 = await run(['scripts/seed-reference.js', e2, '--apply']);
  assert.match(r2.out, /emblem        update/);
  got = await row();
  assert.strictEqual(Number(got.n), png2.length);
  const bad = withEmblem('bad.png');
  const rb = await run(['scripts/seed-reference.js', bad]);
  assert.notStrictEqual(rb.code, 0, 'a non-PNG emblem is refused');
  assert.match(rb.out, /emblem must be a PNG/);
});

test('builder: one Vietnam family, groups ordered by year, undated last, no cross-group links, living excluded', { skip }, async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'refseed-src-'));
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'refseed-raw-'));
  const vi = fs.mkdtempSync(path.join(os.tmpdir(), 'refseed-vi-'));
  const out = path.join(dir, 'out');
  const p = (qid_, extra) => ({ qid: qid_, label: { vi: `Người ${qid_}` }, description: {}, wikidata_url: `https://www.wikidata.org/wiki/${qid_}`, ...extra });
  const dt = (y) => ({ time: `${y < 0 ? '-' : '+'}${String(Math.abs(y)).padStart(4, '0')}-00-00T00:00:00Z`, precision: 9 });
  const claim = (id) => [{ mainsnak: { datavalue: { value: { id } } } }];
  const vnp = (qid_, vi_, extra) => ({ qid: qid_, label: { vi: vi_ }, description: {}, wikidata_url: `https://www.wikidata.org/wiki/${qid_}`,
    wikipedia: { vi: `https://vi.wikipedia.org/wiki/${vi_.replace(/ /g, '_')}` }, ...extra });
  fs.writeFileSync(path.join(src, 'duong-vn.json'), JSON.stringify({ people: [
    vnp('Q1', 'Dương Tổ', { birth: dt(900), death: dt(950) }), vnp('Q2', 'Dương Con', { birth: dt(920), death: dt(960) }),
    vnp('Q5', 'Vợ Q5', { birth: dt(905), death: dt(940) }), vnp('Q9', 'Dương Lẻ', { birth: dt(1500), death: dt(1550) }),
    vnp('Q6772049', 'Dương Ngạn Địch', { birth: dt(1600), death: dt(1670) }), vnp('Q40', 'Dương Ngoại', { birth: dt(1600), death: dt(1670) }),
    p('Q7', { label: { vi: 'Wang Seven' }, birth: dt(950), death: dt(990) }), p('Q8', { label: { vi: 'Wang Eight' }, birth: dt(950), death: dt(990) }),
    p('Q3', { birth: dt(1980) }), p('Q4', {}),
  ], edges: [{ from: 'Q1', rel: 'children', to: 'Q2' }, { from: 'Q2', rel: 'father', to: 'Q1' }, { from: 'Q1', rel: 'spouses', to: 'Q5' },
    { from: 'Q3', rel: 'children', to: 'Q1' }, { from: 'Q7', rel: 'children', to: 'Q8' }] }));
  fs.writeFileSync(path.join(src, 'japan-imperial.json'), JSON.stringify({ emperors: [
    p('J1', { ordinal: 1, legendary_flag_heuristic: false, birth: dt(-711), death: dt(-585) }), p('J2', { birth: dt(1675), death: dt(1710) }),
    p('J3', { birth: dt(1990) }),
  ], edges: [{ from: 'J1', rel: 'children', to: 'J2' }, { from: 'J2', rel: 'father', to: 'J1' }] }));
  fs.writeFileSync(path.join(src, 'hwasan-ly.json'), JSON.stringify({ people: [
    p('H1', { birth: [dt(1000)], death: [dt(1054)] }), p('Q16181054', { label: { vi: 'Dòng họ Lý Hoa Sơn' } }),
  ], edges: [] }));
  fs.writeFileSync(path.join(raw, 'cache.json'), JSON.stringify({ entities: {
    Q6772049: { claims: { P27: claim('Q9903') }, labels: {}, sitelinks: { viwiki: { title: 'Dương Ngạn Địch' } } },
    Q40: { claims: { P27: claim('Q148') }, labels: {}, sitelinks: { viwiki: { title: 'Dương Ngoại' } } },
    J1: { claims: { P39: [{ mainsnak: { datavalue: { value: { id: 'Q208233' } } }, qualifiers: { P580: [{ datavalue: { value: dt(-660) } }] } }] }, labels: {}, sitelinks: {} },
    J2: { claims: { P39: [{ mainsnak: { datavalue: { value: { id: 'Q208233' } } }, qualifiers: { P580: [{ datavalue: { value: dt(1700) } }] } }], P21: claim('Q6581072') }, labels: {}, sitelinks: {} },
  } }));
  // vi.wikipedia pageprops (title -> QID) and Wikidata claims for the widening; Dương Tự Minh is the owner's undated case
  const page = (title, q) => ({ title, pageprops: { wikibase_item: q } });
  fs.writeFileSync(path.join(vi, 'pp-0.json'), JSON.stringify({ query: { pages: [
    page('Dương Tự Minh', 'Q10757626'), page('Dương Trước', 'Q50'), page('Ngô Quyền', 'Q60'), page('Dương Sống', 'Q70'), page('Dương Không Rõ', 'Q71'),
  ] } }));
  // the surname article: Dương Trước, Dương Tự Minh, Dương Sống, Dương Không Rõ are in its Vietnamese section (Chinese section after it)
  fs.writeFileSync(path.join(vi, 'surname.json'), JSON.stringify({ parse: { wikitext: '== Người Việt Nam ==\n[[Dương Trước]] [[Dương Tự Minh]] [[Dương Sống]] [[Dương Không Rõ]]\n== Người Trung Quốc ==\n[[Dương Lệ Hoa]]' } }));
  const ent = (labels, claims) => ({ labels, claims, sitelinks: { viwiki: { title: 'x' } } });
  fs.writeFileSync(path.join(vi, 'wb-0.json'), JSON.stringify({ entities: {
    Q10757626: ent({ vi: { value: 'Dương Tự Minh' } }, { P31: claim('Q5') }),
    Q50: ent({ vi: { value: 'Dương Trước' } }, { P31: claim('Q5'), P569: [{ mainsnak: { datavalue: { value: dt(1700) } } }] }),
    Q60: ent({ vi: { value: 'Ngô Quyền' } }, { P31: claim('Q5'), P569: [{ mainsnak: { datavalue: { value: dt(898) } } }] }),
    Q70: ent({ vi: { value: 'Dương Sống' } }, { P31: claim('Q5'), P569: [{ mainsnak: { datavalue: { value: dt(1990) } } }] }),
    Q71: ent({ vi: { value: 'Dương Không Rõ' } }, { P31: claim('Q5') }),
  } }));
  const r = await run(['scripts/build-reference-specs.js', src, out, '--raw', raw, '--vi', vi]);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /vn wiki: pageprops QIDs 5 \(new 5\), added 2/);
  const files = fs.readdirSync(out).map((f) => JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')).trees[0]);
  const vnTree = files.filter((t) => t.slug.startsWith('ref-duong-'));
  assert.deepStrictEqual(vnTree.map((t) => t.slug), ['ref-duong-vn'], 'one Vietnam family');
  const vn = vnTree[0];
  const byRef = new Map(vn.persons.map((x) => [x.ref, x]));
  // groups by year: Q1 group (900), Q9 (1500), Q50 (1700), owner-undated Q10757626 last
  const orderOf = (q) => byRef.get(q).order;
  assert.deepStrictEqual(['Q1', 'Q9', 'Q6772049', 'Q50', 'Q10757626'].map(orderOf), [1, 2, 3, 4, 5]);
  // owner keep list: a foreign P27 with a Vietnam life tie is kept with its note; a foreign P27 with none is excluded
  assert.match(byRef.get('Q6772049').note, /định cư Đàng Trong 1679/);
  assert.strictEqual(byRef.get('Q2').group, 'Q1'); assert.strictEqual(byRef.get('Q5').group, 'Q1');
  assert.strictEqual(byRef.get('Q2').order, 1, 'every person of a group carries the group order');
  // links stay inside a group: Q1->Q2 and Q1-Q5 only, and no link leaves the Q1 group
  assert.deepStrictEqual(vn.links.filter((l) => l.parent), [{ parent: 'Q1', child: 'Q2' }]);
  assert.deepStrictEqual(vn.links.filter((l) => l.kind), [{ a: 'Q1', b: 'Q5', kind: 'couple' }]);
  const undated = byRef.get('Q10757626');
  assert.match(undated.note, /không rõ năm/i);
  assert.strictEqual(undated.source_url, 'https://vi.wikipedia.org/wiki/' + encodeURI('Dương_Tự_Minh'));
  const all = [...files.flatMap((t) => t.persons.map((x) => x.ref))];
  for (const bad of ['Q3', 'Q4', 'Q7', 'Q8', 'Q40', 'Q60', 'Q70', 'Q71', 'Q16181054', 'J3']) assert.ok(!all.includes(bad), `${bad} must not be in a tree`);
  const jp = files.find((t) => t.slug === 'ref-jp-imperial');
  const jimmu = jp.persons.find((x) => x.ref === 'J1');
  assert.match(jimmu.note, /^Truyền thuyết\./, 'reign start -660 is before 539: legendary');
  assert.ok(!('born' in jimmu) && !('died' in jimmu), 'legendary: no exact dates');
  assert.strictEqual(jimmu.sex, 'm', 'no P21 and no empress label: male by default');
  const h = jp.persons.find((x) => x.ref === 'J2');
  assert.strictEqual(h.born, '1675');
  assert.strictEqual(h.sex, 'f', 'P21 female from the cache');
  assert.deepStrictEqual(files.map((t) => t.slug).sort(), ['ref-duong-vn', 'ref-jp-imperial', 'ref-ly-hoa-son']);
  fs.rmSync(src, { recursive: true, force: true });
  fs.rmSync(raw, { recursive: true, force: true });
  fs.rmSync(vi, { recursive: true, force: true });
});

test('builder --myth adds dateless legendary people, their edges and source; without it the tree is unchanged', { skip }, async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'refmyth-src-'));
  const out1 = fs.mkdtempSync(path.join(os.tmpdir(), 'refmyth-out1-'));
  const out2 = fs.mkdtempSync(path.join(os.tmpdir(), 'refmyth-out2-'));
  const dt = (y) => ({ time: `${y < 0 ? '-' : '+'}${String(Math.abs(y)).padStart(4, '0')}-00-00T00:00:00Z`, precision: 9 });
  const p = (qid_, extra) => ({ qid: qid_, label: { vi: `Người ${qid_}` }, description: {}, wikidata_url: `https://www.wikidata.org/wiki/${qid_}`, ...extra });
  fs.writeFileSync(path.join(src, 'duong-vn.json'), JSON.stringify({ people: [], edges: [] }));
  fs.writeFileSync(path.join(src, 'hwasan-ly.json'), JSON.stringify({ people: [], edges: [] }));
  fs.writeFileSync(path.join(src, 'japan-imperial.json'), JSON.stringify({ emperors: [
    p('J1', { ordinal: 1, birth: dt(-711), death: dt(-585) }), p('J2', { ordinal: 40, birth: dt(1675), death: dt(1710) }),
  ], edges: [{ from: 'J1', rel: 'children', to: 'J2' }, { from: 'J2', rel: 'father', to: 'J1' }] }));
  const myth = path.join(src, 'japan-myth.json');
  fs.writeFileSync(myth, JSON.stringify({
    persons: [
      { qid: 'M1', label: { vi: 'Thần M', en: 'God M' }, description: { vi: 'thần thoại' }, source_url: 'https://en.wikipedia.org/wiki/M', sex: 'f' },
      { qid: 'M2', label: { vi: 'Thần N' }, description: {}, source_url: 'https://en.wikipedia.org/wiki/N', sex: 'm' },
    ],
    edges: [{ from: 'M1', rel: 'children', to: 'J1' }],
  }));
  const r1 = await run(['scripts/build-reference-specs.js', src, out1, '--myth', myth]);
  assert.strictEqual(r1.code, 0, r1.out);
  assert.match(r1.out, /japan: kept 2 of 2, myth 2, legendary 3/);
  const jp = JSON.parse(fs.readFileSync(path.join(out1, 'ref-jp-imperial.json'), 'utf8')).trees[0];
  const m1 = jp.persons.find((x) => x.ref === 'M1');
  assert.match(m1.note, /^Truyền thuyết\. thần thoại$/);
  assert.ok(!('born' in m1) && !('died' in m1), 'myth people: no dates');
  assert.deepStrictEqual([m1.sex, m1.source_url], ['f', 'https://en.wikipedia.org/wiki/M']);
  assert.deepStrictEqual(jp.links.filter((l) => l.parent === 'M1'), [{ parent: 'M1', child: 'J1' }]);
  assert.strictEqual(jp.persons.length, 4);
  const r2 = await run(['scripts/build-reference-specs.js', src, out2]);
  assert.strictEqual(r2.code, 0, r2.out);
  const plain = JSON.parse(fs.readFileSync(path.join(out2, 'ref-jp-imperial.json'), 'utf8')).trees[0];
  assert.deepStrictEqual(plain.persons.map((x) => x.ref), ['J1', 'J2']);
  for (const d of [src, out1, out2]) fs.rmSync(d, { recursive: true, force: true });
});

// ---- book-sourced people (src: refs) next to Wikidata QIDs -----------------------------------------------------------
const seedLib = require('../scripts/seed-reference.js');
const SRC_A = `src:hdvn-${TAG}-a`; const SRC_B = `src:hdvn-${TAG}-b`;
const SLUG3 = `ref-test3-${TAG}`;
const tmpSpec = (obj) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'refseed-pure-')); const f = path.join(d, 'spec.json'); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
const oneTree = (persons, extra = {}) => ({ trees: [{ slug: SLUG3, name: `Họ Thử 3 ${TAG}`, visibility: 'public', tags: ['sach-ho-duong'], source: 'test',
  persons, links: [], ...extra }] });

test('book src refs are accepted: stored in ext.src_ref, QIDs keep ext.wikidata; tags merged, living and ext extras kept', () => {
  const trees = seedLib.loadSpec(tmpSpec(oneTree([
    { ref: SRC_A, name: 'Dương Sách', sex: 'f', living: 'dead', tags: ['chi-nam'], note: 'Theo sách.', ext: { branch: 'Chi A', as_written: 'DƯƠNG SÁCH', book_gen: 3 } },
    { ref: A, name: 'Tổ A' },
  ])));
  const [sa, qa] = trees[0].persons;
  const d1 = seedLib.personData(sa, trees[0]);
  assert.strictEqual(d1.ext.src_ref, SRC_A);
  assert.ok(!('wikidata' in d1.ext), 'a book person has no wikidata key');
  assert.deepStrictEqual(d1.ext.tags, ['sach-ho-duong', 'chi-nam'], 'tree tags first, person tags merged');
  assert.deepStrictEqual([d1.ext.branch, d1.ext.as_written, d1.ext.book_gen], ['Chi A', 'DƯƠNG SÁCH', 3]);
  assert.deepStrictEqual([d1.living, d1.sex, d1.note], ['dead', 'f', 'Theo sách.']);
  assert.strictEqual(d1.source, `book:${SRC_A}`);
  const d2 = seedLib.personData(qa, trees[0]);
  assert.strictEqual(d2.ext.wikidata, A);
  assert.ok(!('src_ref' in d2.ext), 'a QID person has no src_ref key');
  assert.deepStrictEqual(d2.ext.tags, ['sach-ho-duong']);
  assert.match(seedLib.personId(SRC_A, SLUG3), /^N[0-9a-z-]{6,40}$/, 'id fits the app id rule');
});

test('bad src refs are rejected (too short, upper case, underscore, no prefix)', () => {
  for (const bad of ['src:ab', 'src:HDVN-x1', 'src:hdvn_x1', 'hdvn-x1', 'src:' + 'a'.repeat(81)]) {
    assert.throws(() => seedLib.loadSpec(tmpSpec(oneTree([{ ref: bad, name: 'X' }]))), /bad ref/, bad);
  }
});

test('a book person with an ext key outside {branch, as_written, book_gen} is rejected', () => {
  for (const ext of [{ wikidata: A }, { src_ref: SRC_A }, { tree: 'x' }]) {
    assert.throws(() => seedLib.loadSpec(tmpSpec(oneTree([{ ref: SRC_A, name: 'X', ext }]))), /ext key not allowed/, JSON.stringify(ext));
  }
  assert.throws(() => seedLib.loadSpec(tmpSpec(oneTree([{ ref: SRC_A, name: 'X', ext: { book_gen: '3' } }]))), /book_gen must be an integer/);
  assert.throws(() => seedLib.loadSpec(tmpSpec(oneTree([{ ref: SRC_A, name: 'X', living: 'alive' }]))), /living must be 'dead'/);
});

test('book people: apply, then a re-run matches by src_ref (no duplicates); a mixed QID/src link is written', { skip }, async () => {
  const B8 = qid(8);
  const mixed = oneTree([
    { ref: SRC_A, name: 'Dương Sách A', ext: { branch: 'Chi A', book_gen: 1 } },
    { ref: B8, name: 'Dương Sách B', ext: { book_gen: 2 } },
    { ref: SRC_B, name: 'Dương Sách C' },
  ]).trees[0];
  mixed.links = [{ parent: SRC_A, child: B8 }, { parent: B8, child: SRC_B }];
  const f = tmpSpec({ trees: [mixed] });
  const dry = await run(['scripts/seed-reference.js', f]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.deepStrictEqual(total(dry.out), [6, 0, 0, 0], 'family 1 + persons 3 + parent_child 2');
  const ap = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  assert.match(ap.out, /APPLIED: 1 of 1 tree\(s\)/);
  const srcRows = (await pool.query("select id, data from persons where family_id = $1 and data->'ext'->>'src_ref' = any($2)", [SLUG3, [SRC_A, SRC_B]])).rows;
  assert.strictEqual(srcRows.length, 2);
  const idA = srcRows.find((r) => r.data.ext.src_ref === SRC_A).id;
  const idB8 = (await pool.query("select id from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG3, B8])).rows[0].id;
  const links = (await pool.query('select parent_id, child_id from parent_child where family_id = $1 order by parent_id', [SLUG3])).rows;
  assert.strictEqual(links.length, 2);
  assert.ok(links.some((l) => l.parent_id === idA && l.child_id === idB8), 'src parent -> QID child');
  // re-run: src and QID persons both match; nothing is created
  const again = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.deepStrictEqual(total(again.out), [0, 0, 6, 0]);
  assert.strictEqual(await count('select count(*)::int n from persons where family_id = $1', [SLUG3]), 3);
  // a changed note on the src person updates that row only; the id is unchanged (no duplicate)
  mixed.persons[0].note = 'đổi theo sách';
  fs.writeFileSync(f, JSON.stringify({ trees: [mixed] }));
  const upd = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.match(upd.out, /persons {7}create 0 \| update 1 \| skip 2/);
  const after = (await pool.query("select id, data from persons where family_id = $1 and data->'ext'->>'src_ref' = $2", [SLUG3, SRC_A])).rows;
  assert.deepStrictEqual(after.map((r) => [r.id, r.data.note]), [[idA, 'đổi theo sách']]);
});

test('an existing person keeps its ext (group, order), tags and source when the spec gives only {ref, name}; same version', { skip }, async () => {
  const SLUG4 = `ref-test4-${TAG}`; const Q9 = qid(9);
  const withRef = (persons) => { const f = tmpSpec({ trees: [{ slug: SLUG4, name: `Họ Thử 4 ${TAG}`, visibility: 'public', tags: ['tham-khao'], source: 'test', persons, links: [] }] }); return f; };
  const first = withRef([{ ref: Q9, name: 'Người Chín' }]);
  const ap = await run(['scripts/seed-reference.js', first, '--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  // what the live rows look like: group, order and an extra tag in ext, a non-wikidata source
  await pool.query("update persons set data = $2 where family_id = $1 and data->'ext'->>'wikidata' = $3",
    [SLUG4, { name: 'Người Chín', living: 'dead', source: 'https://vi.wikipedia.org/wiki/Người_Chín',
      ext: { wikidata: Q9, tree: SLUG4, group: Q9, order: 4, tags: ['a', 'tham-khao'] } }, Q9]);
  const before = (await pool.query("select data, version from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG4, Q9])).rows[0];
  const r = await run(['scripts/seed-reference.js', withRef([{ ref: Q9, name: 'Người Chín' }]), '--apply']);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /persons {7}create 0 \| update 0 \| skip 1 \| conflict 0/);
  const after = (await pool.query("select data, version from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG4, Q9])).rows[0];
  assert.deepStrictEqual(after.data, before.data, 'data unchanged: ext, source and tags kept');
  assert.strictEqual(Number(after.version), Number(before.version), 'row version unchanged');
  // a spec that adds a tag merges it into the set (existing first, no duplicate)
  const r2 = await run(['scripts/seed-reference.js', withRef([{ ref: Q9, name: 'Người Chín', tags: ['tham-khao', 'b'] }]), '--apply']);
  assert.match(r2.out, /persons {7}create 0 \| update 1 \| skip 0/);
  const merged = (await pool.query("select data from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG4, Q9])).rows[0].data;
  assert.deepStrictEqual(merged.ext.tags, ['a', 'tham-khao', 'b']);
  assert.deepStrictEqual([merged.ext.group, merged.ext.order, merged.source], [Q9, 4, 'https://vi.wikipedia.org/wiki/Người_Chín']);
});

// ---- sourced events and stories (per person, matched by key) ----------------------------------------------------------
const SLUG5 = `ref-test5-${TAG}`; const EQ1 = qid(10);
const srcUrl = (q) => `https://www.wikidata.org/wiki/${q}`;
const storyOk = { key: 'tom-tat', kind: 'tom_tat', title: 'Tóm tắt', body: 'Ông làm việc trong bộ máy huyện.\n\nNguồn: Wikipedia tiếng Việt (CC BY-SA 4.0).', source_url: 'https://vi.wikipedia.org/wiki/Th%E1%BB%AD' };
const personEv = (over = {}) => ({ ref: EQ1, name: 'Người có sự kiện', born: '1900', died: '1970', events: [
  { key: 'pos-1', type: 'nghe', date_text: '1945–1950', description: 'Chủ tịch huyện', source_url: srcUrl(EQ1) },
  { key: 'pos-2', type: 'nghe', date_text: '1960', description: 'Đại biểu Quốc hội', source_url: srcUrl(EQ1) },
], stories: [{ ...storyOk }], ...over });
const evFile = (persons) => tmpSpec({ trees: [{ slug: SLUG5, name: `Họ Thử 5 ${TAG}`, visibility: 'public', tags: ['tham-khao'], source: 'test', persons, links: [] }] });
const refuse = (person, re) => assert.rejects(async () => seedLib.checkSeedContent(seedLib.loadSpec(evFile([person]))), re);

test('events and stories: the app rules pass a good spec and refuse a bad one before any write', async () => {
  await seedLib.checkSeedContent(seedLib.loadSpec(evFile([personEv()])));
  const cases = [
    [(p) => { p.events[0].source_url = 'http://www.wikidata.org/wiki/Q1'; }, /source_url must be an https link/],
    [(p) => { p.events[0].source_url = undefined; }, /source_url must be an https link/],
    [(p) => { p.events[0].date_text = 'mùa xuân'; }, /not a date the app reads/],
    [(p) => { p.events[0].type = 'bogus'; }, /not an event type/],
    [(p) => { p.events[0].description = '  '; }, /needs a title or a description/],
    [(p) => { p.events[0].description = 'x'.repeat(2001); }, /quá dài/],
    [(p) => { p.events[1].key = 'pos-1'; }, /repeated/],
    [(p) => { p.events[0].key = 'Bad Key'; }, /must be a-z/],
    [(p) => { p.events[0].date_cal = 'mars'; }, /date_cal "mars" not allowed/],
    [(p) => { p.stories[0].body = 'Ông <b>giỏi</b>.'; }, /plain text/],
    [(p) => { p.stories[0].body = ''; }, /body missing/],
    [(p) => { p.stories[0].kind = 'foo'; }, /kind must be/],
    [(p) => { p.stories.push({ ...storyOk, key: 'tom-tat-2' }); }, /one tom_tat/],
    [(p) => { p.stories[0].source_url = 'ftp://example.test/x'; }, /source_url must be an https link/],
  ];
  for (const [mut, re] of cases) {
    const p = personEv(); mut(p);
    await refuse(p, re);
  }
});

test('events and stories: created once; re-run skips; a changed spec updates; a hand-written row is never touched', { skip }, async () => {
  const f = evFile([personEv()]);
  const dry = await run(['scripts/seed-reference.js', f]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, /events        create 2 \| update 0 \| skip 0/);
  assert.match(dry.out, /stories       create 1 \| update 0 \| skip 0/);
  assert.deepStrictEqual(total(dry.out), [5, 0, 0, 0], 'family 1 + person 1 + events 2 + story 1');
  assert.strictEqual(await count('select count(*)::int n from events where family_id = $1', [SLUG5]), 0, 'dry run writes nothing');
  const ap = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  const pid = (await pool.query("select id from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG5, EQ1])).rows[0].id;
  const evRows = (await pool.query('select type, date_kind, date_from, date_to, date_text, legacy_key, created_by, sources from events where person_id = $1 order by legacy_key', [pid])).rows;
  assert.deepStrictEqual(evRows.map((r) => [r.legacy_key, r.type, r.date_kind, r.date_from, r.date_to, r.created_by]), [
    ['seed:pos-1', 'nghe', 'between', '1945', '1950', 'seed-reference'],
    ['seed:pos-2', 'nghe', 'exact', '1960', null, 'seed-reference'],
  ]);
  assert.deepStrictEqual(evRows[0].sources, [{ title: 'Wikidata', url: srcUrl(EQ1) }]);
  const st = (await pool.query('select kind, title, legacy_key, sources, created_by from stories where person_id = $1', [pid])).rows;
  assert.deepStrictEqual(st.map((r) => [r.kind, r.title, r.legacy_key, r.created_by, r.sources]), [['tom_tat', 'Tóm tắt', 'seed:tom-tat', 'seed-reference',
    [{ title: 'Wikipedia tiếng Việt', url: storyOk.source_url }]]]);
  assert.strictEqual(await count("select count(*)::int n from history where person_id = $1 and field = 'su_kien' and source = 'seed' and by_user = 'seed-reference'", [pid]), 2);
  assert.strictEqual(await count("select count(*)::int n from history where person_id = $1 and field = 'cau_chuyen' and source = 'seed'", [pid]), 1);
  // a re-run of the same spec: everything skipped, nothing written
  const again = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.deepStrictEqual(total(again.out), [0, 0, 5, 0]);
  assert.match(again.out, /events        create 0 \| update 0 \| skip 2/);
  assert.match(again.out, /stories       create 0 \| update 0 \| skip 1/);
  // a hand-written event on the same person (no key) is not touched by the seed
  const manualId = 'E' + crypto.randomBytes(6).toString('hex');
  await pool.query("insert into events (id, family_id, person_id, type, description, people, created_by) values ($1, $2, $3, 'khac', 'Ghi chép tay', '[]', 'owner')", [manualId, SLUG5, pid]);
  // a change in the spec updates that key's row only
  const changed = personEv(); changed.events[1].description = 'Đại biểu Quốc hội khóa II';
  const f2 = evFile([changed]);
  const up = await run(['scripts/seed-reference.js', f2, '--apply']);
  assert.strictEqual(up.code, 0, up.out);
  assert.match(up.out, /events        create 0 \| update 1 \| skip 1/);
  assert.strictEqual(await count("select count(*)::int n from history where person_id = $1 and field = 'su_kien' and old_value->>'description' = 'Đại biểu Quốc hội'", [pid]), 1);
  const manual = (await pool.query('select description, created_by, legacy_key from events where id = $1', [manualId])).rows[0];
  assert.deepStrictEqual(manual, { description: 'Ghi chép tay', created_by: 'owner', legacy_key: null });
  assert.strictEqual(await count('select count(*)::int n from events where person_id = $1', [pid]), 3);
  const seeded = (await pool.query("select description from events where person_id = $1 and legacy_key = 'seed:pos-2'", [pid])).rows[0];
  assert.strictEqual(seeded.description, 'Đại biểu Quốc hội khóa II');
});

// ---- generation (person.gen, data.gen: the app's "Đời n") ------------------------------------------------------------
test('gen: an integer from 1 to 60 is accepted; anything else is refused (pure, no database)', () => {
  for (const gen of [1, 2, 60]) {
    const trees = seedLib.loadSpec(tmpSpec(oneTree([{ ref: SRC_A, name: 'X', gen }])));
    assert.strictEqual(seedLib.personData(trees[0].persons[0], trees[0]).gen, gen);
  }
  for (const gen of [0, 61, 2.5, '3', null]) {
    assert.throws(() => seedLib.loadSpec(tmpSpec(oneTree([{ ref: SRC_A, name: 'X', gen }]))), /gen must be an integer from 1 to 60/, String(gen));
  }
});

test('gen: left out of the spec, it is not written (personData has no gen key)', () => {
  const trees = seedLib.loadSpec(tmpSpec(oneTree([{ ref: A, name: 'Tổ A' }])));
  assert.ok(!('gen' in seedLib.personData(trees[0].persons[0], trees[0])));
});

test('gen: a spec value overwrites the stored one; left out, the stored gen stays (mergeExisting)', () => {
  const trees = seedLib.loadSpec(tmpSpec(oneTree([{ ref: A, name: 'Tổ A', gen: 4 }, { ref: B, name: 'Con B' }])));
  const cur = { name: 'Tổ A', gen: 2, ext: { wikidata: A, tags: [] } };
  assert.strictEqual(seedLib.mergeExisting(cur, seedLib.personData(trees[0].persons[0], trees[0]), trees[0].persons[0]).gen, 4);
  const kept = { name: 'Con B', gen: 3, ext: { wikidata: B, tags: [] } };
  assert.strictEqual(seedLib.mergeExisting(kept, seedLib.personData(trees[0].persons[1], trees[0]), trees[0].persons[1]).gen, 3);
});

const SLUG6 = `ref-test6-${TAG}`;
const genSpec = (gens) => ({ trees: [{ slug: SLUG6, name: `Họ Thử 6 ${TAG}`, visibility: 'public', tags: [], source: 'test',
  persons: [{ ref: `src:hdvn-${TAG}-g`, name: 'Đời thử', ext: { branch: 'Chi G', as_written: '3.1 Đời thử', book_gen: 3 }, ...gens }], links: [] }] });

test('gen: applied to a person, a changed gen updates (history row), a spec without gen keeps it', { skip }, async () => {
  const f3 = tmpSpec(genSpec({ gen: 3 })); const f4 = tmpSpec(genSpec({ gen: 4 })); const f5 = tmpSpec(genSpec({}));
  const dry = await run(['scripts/seed-reference.js', f3]);
  assert.match(dry.out, new RegExp(`\\[${SLUG6}\\][\\s\\S]*persons {7}create 1 \\| update 0`));
  assert.strictEqual(await count('select count(*)::int n from persons where family_id = $1', [SLUG6]), 0);
  const first = await run(['scripts/seed-reference.js', f3, '--apply']);
  assert.strictEqual(first.code, 0, first.out);
  const gen = async () => (await pool.query("select data->'gen' as g from persons where family_id = $1 and data->'ext'->>'src_ref' = $2", [SLUG6, `src:hdvn-${TAG}-g`])).rows[0].g;
  assert.strictEqual(Number(await gen()), 3);
  const up = await run(['scripts/seed-reference.js', f4, '--apply']);
  assert.match(up.out, /persons {7}create 0 \| update 1 \| skip 0/);
  assert.strictEqual(Number(await gen()), 4);
  assert.strictEqual(await count("select count(*)::int n from history where field = 'gen' and source = 'seed' and new_value = '4'::jsonb and person_id = (select id from persons where family_id = $1)", [SLUG6]), 1);
  const keep = await run(['scripts/seed-reference.js', f5, '--apply']);
  assert.strictEqual(keep.code, 0, keep.out);
  assert.strictEqual(Number(await gen()), 4, 'a spec without gen never clears it');
});

// ---- person and event photos (hotlinked Wikimedia Commons; the profile mirrors persons.data.photo) -------------------
const SLUG7 = `ref-test7-${TAG}`; const SLUG8 = `ref-test8-${TAG}`; const PQ = qid(20); const PQ2 = qid(21);
const PH_URL = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Portrait_Test.jpg';
const PH_URL2 = 'https://upload.wikimedia.org/wikipedia/commons/c/cd/Portrait_Test2.jpg';
const PH_HAND = 'https://upload.wikimedia.org/wikipedia/commons/e/ef/Hand_Set.jpg';
const PH_SRC = 'https://commons.wikimedia.org/wiki/File:Portrait_Test.jpg';
const photo = (over = {}) => ({ key: 'anh-chinh', url: PH_URL, caption: 'Ảnh: Tác giả X, CC BY-SA 4.0', source_url: PH_SRC, year: 1860, is_profile: true, ...over });
const photoTree = (slug, persons) => ({ trees: [{ slug, name: `Họ Thử ${slug} ${TAG}`, visibility: 'public', tags: [], source: 'test', persons, links: [] }] });
const photoPerson = (photos, over = {}) => ({ ref: PQ, name: 'Người ảnh', born: '1800', died: '1870', photos, ...over });

test('photos: the rules refuse a bad item before any write (pure, no database)', () => {
  assert.doesNotThrow(() => seedLib.loadSpec(tmpSpec(photoTree(SLUG7, [photoPerson([photo()])]))));
  const cases = [
    [photoPerson([photo({ url: 'https://example.org/a.jpg' })]), /url must be https:\/\/upload\.wikimedia\.org/],
    [photoPerson([photo({ url: 'https://upload.wikimedia.org.evil.test/a.jpg' })]), /url must be https:\/\/upload\.wikimedia\.org/],
    [photoPerson([photo({ url: 'http://upload.wikimedia.org/a.jpg' })]), /url must be https:\/\/upload\.wikimedia\.org/],
    [photoPerson([photo({ url: 'https://commons.wikimedia.org/wiki/File:A.jpg' })]), /url must be https:\/\/upload\.wikimedia\.org/],
    [photoPerson([photo({ source_url: 'https://example.org/x' })]), /source_url must be https:\/\/commons\.wikimedia\.org/],
    [photoPerson([photo({ caption: '  ' })]), /caption missing/],
    [photoPerson([photo({ caption: 'x'.repeat(201) })]), /longer than 200/],
    [photoPerson([photo({ caption: 'Ảnh <b>x</b>' })]), /plain text/],
    [photoPerson([photo({ year: 1700 })]), /year must be an integer/],
    [photoPerson([photo({ key: 'anh-a' }), photo({ key: 'anh-b', url: PH_URL2 })]), /one is_profile photo per person/],
    [photoPerson([photo({ key: 'anh-a', is_profile: false }), photo({ key: 'anh-a', url: PH_URL2, is_profile: false })]), /key anh-a is repeated/],
    [photoPerson([photo({ is_profile: 'yes' })]), /is_profile must be true or false/],
    [{ ref: PQ, name: 'Người sống', born: '1980', photos: [photo()] }, /need a died date/],
    [{ ref: PQ, name: 'Người ảnh', died: '1870', events: [{ key: 'su-kien', type: 'nghe', date_text: '1860', description: 'Việc', source_url: srcUrl(PQ), photos: [photo()] }] }, /event photos not supported for reference seeds/],
  ];
  for (const [person, re] of cases) assert.throws(() => seedLib.loadSpec(tmpSpec(photoTree(SLUG7, [person]))), re, re.source);
});

test('photos: a profile photo is written once and sets an empty data.photo; a re-run skips; a changed caption updates the row', { skip }, async () => {
  const f = tmpSpec(photoTree(SLUG7, [photoPerson([photo()])]));
  const dry = await run(['scripts/seed-reference.js', f]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, /photos        create 1 \| update 0 \| skip 0/);
  assert.strictEqual(await count('select count(*)::int n from person_photos where family_id = $1', [SLUG7]), 0, 'dry run writes nothing');
  const ap = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  const p = (await pool.query("select id, data from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG7, PQ])).rows[0];
  const rows = (await pool.query('select id, url, caption, year, is_profile, source_url, created_by from person_photos where person_id = $1', [p.id])).rows;
  const wantId = crypto.createHash('md5').update(`${SLUG7}|${p.id}|seed:anh-chinh`).digest('hex').slice(0, 24);
  assert.deepStrictEqual(rows.map((r) => [r.id, r.url, r.caption, r.year, r.is_profile, r.source_url, r.created_by]),
    [[wantId, PH_URL, 'Ảnh: Tác giả X, CC BY-SA 4.0', 1860, true, PH_SRC, 'seed-reference']]);
  assert.strictEqual(p.data.photo, PH_URL, 'data.photo set from the profile photo (it was empty)');
  assert.strictEqual(await count("select count(*)::int n from history where person_id = $1 and field = 'photo' and source = 'seed'", [p.id]), 1);
  // re-run: nothing created, the photo is skipped
  const again = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.strictEqual(again.code, 0, again.out);
  assert.strictEqual(total(again.out)[0], 0, 'a re-run creates 0');
  assert.match(again.out, /photos        create 0 \| update 0 \| skip 1/);
  // a changed caption updates that row only: same id, data.photo kept
  const f2 = tmpSpec(photoTree(SLUG7, [photoPerson([photo({ caption: 'Ảnh: Tác giả Y, CC BY 4.0' })])]));
  const up = await run(['scripts/seed-reference.js', f2, '--apply']);
  assert.match(up.out, /photos        create 0 \| update 1 \| skip 0/);
  const after = (await pool.query('select id, caption, source_url from person_photos where person_id = $1', [p.id])).rows;
  assert.deepStrictEqual(after, [{ id: wantId, caption: 'Ảnh: Tác giả Y, CC BY 4.0', source_url: PH_SRC }]);
  // a re-run of the changed spec is a skip (the credit link is written once, then matched)
  const third = await run(['scripts/seed-reference.js', f2, '--apply']);
  assert.match(third.out, /photos        create 0 \| update 0 \| skip 1/);
  assert.strictEqual((await pool.query('select data->>\'photo\' as ph from persons where id = $1', [p.id])).rows[0].ph, PH_URL);
});

test('photos: a hand-set persons.data.photo is never replaced; a hand-added gallery row with the same url is a conflict (nothing written)', { skip }, async () => {
  const persons0 = tmpSpec(photoTree(SLUG8, [{ ref: PQ2, name: 'Người tay', born: '1800', died: '1870' }]));
  assert.strictEqual((await run(['scripts/seed-reference.js', persons0, '--apply'])).code, 0);
  const pid = (await pool.query("select id from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG8, PQ2])).rows[0].id;
  await pool.query("update persons set data = jsonb_set(data, '{photo}', to_jsonb($2::text)) where id = $1", [pid, PH_HAND]);
  const f = tmpSpec(photoTree(SLUG8, [photoPerson([photo({ url: PH_URL })], { ref: PQ2 })]));
  const ap = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  assert.strictEqual((await pool.query('select data->>\'photo\' as ph from persons where id = $1', [pid])).rows[0].ph, PH_HAND, 'hand-set photo kept');
  assert.strictEqual(await count('select count(*)::int n from person_photos where person_id = $1', [pid]), 1, 'the gallery row is written');
  // a hand-added gallery row with another url, same as a new spec photo: the tree is refused, nothing new is written
  await pool.query("insert into person_photos (id, family_id, person_id, url, caption, year, is_profile, position, created_by) values ($1, $2, $3, $4, '', null, false, 9, 'owner')",
    [`H${TAG}pp`, SLUG8, pid, PH_URL2]);
  const f2 = tmpSpec(photoTree(SLUG8, [photoPerson([photo({ key: 'anh-moi', url: PH_URL2, is_profile: false })], { ref: PQ2 })]));
  const dry = await run(['scripts/seed-reference.js', f2]);
  assert.match(dry.out, /CONFLICT .*already in its gallery \(not written by the seed\)/);
  const ap2 = await run(['scripts/seed-reference.js', f2, '--apply']);
  assert.match(ap2.out, /tree skipped \(conflicts\)/);
  assert.strictEqual(await count('select count(*)::int n from person_photos where person_id = $1', [pid]), 2, 'still the seeded row and the hand row only');
});

// ---- living people: a placeholder for guests (living: 'living'); the default stays 'dead' for a new person ----------
const SLUG9 = `ref-test9-${TAG}`; const LQ = qid(30); const LQ2 = qid(31);
const livingSpec = () => ({ trees: [{ slug: SLUG9, name: `Họ Thử 9 ${TAG}`, visibility: 'public', tags: [], source: 'test', links: [], persons: [
  { ref: LQ, name: 'Người còn sống', sex: 'f', gen: 5, born: '1990', living: 'living' },
  { ref: LQ2, name: 'Người đã mất', sex: 'm', gen: 4, born: '1900', died: '1950' },
] }] });

test('living: the rules (pure): dead, living or left out; any other value, living with died, or living with events is refused', () => {
  const one = (p) => tmpSpec({ trees: [{ slug: SLUG9, name: 'x', visibility: 'public', tags: [], source: 'test', links: [], persons: [p] }] });
  for (const living of ['dead', 'living', undefined]) assert.doesNotThrow(() => seedLib.loadSpec(one({ ref: LQ, name: 'X', living })), String(living));
  assert.throws(() => seedLib.loadSpec(one({ ref: LQ, name: 'X', living: 'alive' })), /living must be 'dead' or 'living'/);
  assert.throws(() => seedLib.loadSpec(one({ ref: LQ, name: 'X', living: true })), /living must be 'dead' or 'living'/);
  assert.throws(() => seedLib.loadSpec(one({ ref: LQ, name: 'X', living: 'living', died: '1950' })), /living but has died set/);
  assert.throws(() => seedLib.loadSpec(one({ ref: LQ, name: 'X', living: 'living', stories: [{ ...storyOk, key: 'st-1' }] })), /no events, stories or photos/);
});

test('living: the default (pure): a new person without a living field is dead; living is written only when the spec gives it; a stored value is kept', () => {
  const t = (p) => { const trees = seedLib.loadSpec(tmpSpec({ trees: [{ slug: SLUG9, name: 'x', visibility: 'public', tags: [], source: 'test', links: [], persons: [p] }] })); return [trees[0].persons[0], trees[0]]; };
  const [p0, t0] = t({ ref: LQ, name: 'X' });
  assert.strictEqual(seedLib.personData(p0, t0).living, 'dead');
  const [p1, t1] = t({ ref: LQ, name: 'X', living: 'living' });
  assert.strictEqual(seedLib.personData(p1, t1).living, 'living');
  const cur = { name: 'X', living: 'living', ext: { wikidata: LQ, tags: [] } };
  assert.strictEqual(seedLib.mergeExisting(cur, seedLib.personData(p0, t0), p0).living, 'living', 'an omitted living keeps the stored living');
  assert.strictEqual(seedLib.mergeExisting(cur, seedLib.personData(p1, t1), p1).living, 'living');
  assert.strictEqual(seedLib.mergeExisting({ ...cur, living: 'dead' }, seedLib.personData(p1, t1), p1).living, 'living');
});

test('living: created without a dead flag, a re-run skips, and an anonymous guest sees the placeholder (no name, dates, events, stories or photos)', { skip }, async () => {
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(24).toString('hex');
  const f = tmpSpec(livingSpec());
  const dry = await run(['scripts/seed-reference.js', f]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, /persons {7}create 2 \| update 0 \| skip 0/);
  const ap = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  const row = (await pool.query("select id, data from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG9, LQ])).rows[0];
  assert.strictEqual(row.data.living, 'living', 'stored as living, not dead');
  assert.strictEqual(row.data.died, undefined);
  const again = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.match(again.out, /persons {7}create 0 \| update 0 \| skip 2/, 'a re-run is a skip');
  const { app } = require('../server');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/persons?family=${SLUG9}&since=0`);
    const body = await r.json();
    assert.ok(body.items, r.status);
    const v = body.items.find((x) => x.id === row.id).data;
    assert.strictEqual(v.hidden_living, true);
    assert.strictEqual(v.name, '', 'no name for a guest');
    for (const k of ['born', 'died', 'events', 'stories', 'photos', 'photo', 'note', 'source']) assert.strictEqual(v[k], undefined, `guest sees no ${k}`);
    const dead = body.items.find((x) => x.id !== row.id).data;
    assert.strictEqual(dead.hidden_living, undefined, 'the dead person is public');
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

// ---- the credit link (person_photos.source_url): the API returns it read-only; an edit of caption and year keeps it ----
test('gallery: the API returns source_url; an edit of caption and year keeps it', { skip }, async () => {
  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(24).toString('hex');
  const p = (await pool.query("select id from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG7, PQ])).rows[0];
  const G = require('../gallery.js');
  const [ph] = await G.listPhotos(pool, SLUG7, p.id);
  assert.strictEqual(ph.source_url, PH_SRC);
  assert.strictEqual(ph.caption, 'Ảnh: Tác giả Y, CC BY 4.0');
  const edited = await G.updatePhoto(pool, SLUG7, p.id, ph.id, { caption: 'Ảnh: Tác giả Z', year: 1861 }, 'tester');
  assert.strictEqual(edited.caption, 'Ảnh: Tác giả Z');
  assert.strictEqual(edited.source_url, PH_SRC, 'the edit keeps the credit link');
  const { app } = require('../server');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/persons/${p.id}/photos?family=${SLUG7}`);
    const body = await r.json();
    assert.ok(body.items, r.status);
    assert.strictEqual(body.items[0].source_url, PH_SRC, 'the API returns source_url');
  } finally {
    await new Promise((r) => srv.close(r));
  }
  // the same spec again: the seed writes its caption and year back (they differ from the edit), and the credit link stays
  const f = tmpSpec(photoTree(SLUG7, [photoPerson([photo({ caption: 'Ảnh: Tác giả Y, CC BY 4.0' })])]));
  const again = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.match(again.out, /photos        create 0 \| update 1 \| skip 0/, 'the seeded caption differs from the edit: updated back to the spec');
  assert.strictEqual((await pool.query('select source_url from person_photos where person_id = $1', [p.id])).rows[0].source_url, PH_SRC);
});

// ---- undated events, event title, event sources (the app's own event model: cleanEvent) ------------------------------
const SLUG10 = `ref-test10-${TAG}`; const OQ = qid(40);
const oneEv = (ev) => tmpSpec({ trees: [{ slug: SLUG10, name: `Họ Thử 10 ${TAG}`, visibility: 'public', tags: [], source: 'test', links: [],
  persons: [{ ref: OQ, name: 'Người chức vụ', born: '1900', died: '1970', events: [ev] }] }] });
const evBase = (over = {}) => ({ key: 'chuc-vu', type: 'nghe', description: 'Giữ chức vụ', source_url: srcUrl(OQ), ...over });

test('events: undated (empty or missing date_text) passes; a non-empty date that does not parse is still refused; title and sources are checked (pure)', async () => {
  for (const ev of [evBase({ date_text: '' }), evBase({ date_text: '   ' }), evBase()]) {
    await seedLib.checkSeedContent(seedLib.loadSpec(oneEv(ev)));
  }
  await assert.rejects(async () => seedLib.checkSeedContent(seedLib.loadSpec(oneEv(evBase({ date_text: 'mùa xuân' })))), /not a date the app reads/);
  const bad = [
    [evBase({ title: 'x'.repeat(81) }), /title must be plain text/],
    [evBase({ title: 'Chức <b>vụ</b>' }), /title must be plain text/],
    [evBase({ sources: Array.from({ length: 21 }, () => ({ title: 'S', url: 'https://example.test/s' })) }), /at most 20/],
    [evBase({ sources: [{ title: '', url: 'https://example.test/s' }] }), /title missing/],
    [evBase({ sources: [{ title: 'S', url: 'http://example.test/s' }] }), /url must be https/],
    [evBase({ sources: [{ title: 'S', url: 'https://example.test/s', page: 'p'.repeat(201) }] }), /page longer than 200/],
  ];
  for (const [ev, re] of bad) await assert.rejects(async () => seedLib.checkSeedContent(seedLib.loadSpec(oneEv(ev))), re, re.source);
  // with sources given, source_url is not needed
  const noUrl = evBase({ source_url: undefined, sources: [{ title: 'Sách X', url: 'https://example.test/x' }] });
  await seedLib.checkSeedContent(seedLib.loadSpec(oneEv(noUrl)));
});

test('events: an empty description is allowed with a title (stored as \'\'); neither a title nor a description is refused (pure)', async () => {
  const R = await import(require('url').pathToFileURL(path.resolve(SERVER, '..', 'web', 'js', 'events.js')).href);
  const ok = seedLib.buildEvent(R, { key: 'chuc-vu', type: 'nghe', title: 'Tổng thống Việt Nam Cộng hòa', description: '', source_url: srcUrl(OQ) }, 'w');
  assert.strictEqual(ok.description, '');
  assert.strictEqual(ok.title, 'Tổng thống Việt Nam Cộng hòa');
  await seedLib.checkSeedContent(seedLib.loadSpec(oneEv(evBase({ title: 'Tổng thống Việt Nam Cộng hòa', description: '' }))));
  assert.throws(() => seedLib.buildEvent(R, { key: 'chuc-vu', type: 'nghe', description: '  ', source_url: srcUrl(OQ) }, 'w'), /needs a title or a description/);
  await assert.rejects(async () => seedLib.checkSeedContent(seedLib.loadSpec(oneEv(evBase({ description: '', title: undefined })))), /needs a title or a description/);
});

test('events: an undated event with a title and sources is created (date_kind null), stored, a re-run skips, a changed source updates', { skip }, async () => {
  const ev = evBase({ title: 'Tổng thống Việt Nam Cộng hòa', date_text: '', sources: [{ title: 'Sách X', url: 'https://example.test/x', page: 'tr. 12' }] });
  const f = oneEv(ev);
  const dry = await run(['scripts/seed-reference.js', f]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, /events        create 1 \| update 0 \| skip 0/);
  const ap = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  const pid = (await pool.query("select id from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUG10, OQ])).rows[0].id;
  const row = (await pool.query('select title, date_text, date_kind, date_from, date_to, sources from events where person_id = $1 and legacy_key = $2', [pid, 'seed:chuc-vu'])).rows[0];
  assert.deepStrictEqual(row, { title: 'Tổng thống Việt Nam Cộng hòa', date_text: '', date_kind: null, date_from: null, date_to: null,
    sources: [{ title: 'Sách X', url: 'https://example.test/x', quality: null, page: 'tr. 12' }] });
  const again = await run(['scripts/seed-reference.js', f, '--apply']);
  assert.match(again.out, /events        create 0 \| update 0 \| skip 1/, 're-run is a skip');
  // a changed source updates the event (sources are compared)
  const up = await run(['scripts/seed-reference.js', oneEv(evBase({ title: 'Tổng thống Việt Nam Cộng hòa', date_text: '', sources: [{ title: 'Sách X', url: 'https://example.test/y', page: 'tr. 12' }] })), '--apply']);
  assert.match(up.out, /events        create 0 \| update 1 \| skip 0/);
  assert.strictEqual((await pool.query('select sources->0->>\'url\' as u from events where person_id = $1 and legacy_key = $2', [pid, 'seed:chuc-vu'])).rows[0].u, 'https://example.test/y');
});

// ---- orphans: a seeded event the spec no longer plans is reported (dry run, apply, JSON) and never deleted ---------------
const SLUGO = `ref-orphan-${TAG}`; const OQO = qid(70);
const orphanSpec = (keys) => tmpSpec({ trees: [{ slug: SLUGO, name: `Họ Thử 6 ${TAG}`, visibility: 'public', tags: [], source: 'test',
  persons: [{ ref: OQO, name: 'Người mồ côi', born: '1900', died: '1970', events: keys.map((k) => ({ key: k, type: 'nghe', date_text: '1960', description: `Việc ${k}`, source_url: srcUrl(OQO) })) }],
  links: [] }] });

test('orphans: a seeded event missing from the spec is reported by dry run and apply, listed in --orphans-json, and not deleted', { skip }, async () => {
  const ap = await run(['scripts/seed-reference.js', orphanSpec(['ka', 'kb']), '--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  const pid = (await pool.query("select id from persons where family_id = $1 and data->'ext'->>'wikidata' = $2", [SLUGO, OQO])).rows[0].id;
  const onlyA = orphanSpec(['ka']);
  const json = path.join(dir, 'orphans.json');
  const dry = await run(['scripts/seed-reference.js', onlyA, '--orphans-json', json]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, /orphans \(seeded, not in spec\): events 1 \| stories 0 \| photos 0/);
  assert.match(dry.out, new RegExp(`${OQO} \\| events \\| kb \\| 1960`));
  assert.match(dry.out, /orphans=1\b/);
  assert.match(dry.out, /DRY RUN: nothing written/);
  const doc = JSON.parse(fs.readFileSync(json, 'utf8'));
  assert.deepStrictEqual([doc.orphans, doc.events, doc.stories, doc.photos], [1, 1, 0, 0]);
  assert.deepStrictEqual(doc.list.map((o) => [o.tree, o.table, o.key, o.ref]), [[SLUGO, 'events', 'kb', OQO]]);
  assert.strictEqual(await count("select count(*)::int n from events where person_id = $1 and legacy_key = 'seed:kb'", [pid]), 1, 'dry run deletes nothing');
  const ap2 = await run(['scripts/seed-reference.js', onlyA, '--apply']);
  assert.strictEqual(ap2.code, 0, ap2.out);
  assert.match(ap2.out, /orphans \(seeded, not in spec\): events 1 \| stories 0 \| photos 0/);
  assert.match(ap2.out, /orphans=1\b/);
  assert.strictEqual(await count("select count(*)::int n from events where person_id = $1 and legacy_key = 'seed:kb'", [pid]), 1, 'apply deletes nothing');
  assert.strictEqual(await count("select count(*)::int n from events where person_id = $1 and legacy_key = 'seed:ka'", [pid]), 1, 'planned key ka stays');
  assert.match(ap2.out, /events        create 0 \| update 0 \| skip 1/);
});

// ---- --trash-orphans: a listed orphan goes to the app trash (full row kept), restores through the API; a non-orphan refuses the run
test('trash-orphans: dry run lists, apply moves the orphan to trash with its full row, a non-orphan in the list refuses the run, the trash API restores it', { skip }, async () => {
  const TEDITOR = `seed-editor.${TAG}@example.test`;
  await pool.query("insert into members (email, name, family_id, role, status) values ($1, 'editor', $2, 'editor', 'active')", [TEDITOR, SLUGO]);
  const onlyA = orphanSpec(['ka']);
  const idB = (await pool.query("select id from events where family_id = $1 and legacy_key = 'seed:kb'", [SLUGO])).rows[0].id;
  const bad = await run(['scripts/seed-reference.js', onlyA, '--apply', '--trash-orphans', `${OQO}:kb,${OQO}:ka`]);
  assert.notStrictEqual(bad.code, 0, bad.out);
  assert.match(bad.out, new RegExp(`not an orphan.*${OQO}:ka`));
  assert.strictEqual(await count('select count(*)::int n from events where id = $1', [idB]), 1, 'refused run writes nothing');
  assert.strictEqual(await count('select count(*)::int n from trash where family_id = $1', [SLUGO]), 0);
  const dry = await run(['scripts/seed-reference.js', onlyA, '--trash-orphans', `${OQO}:kb`]);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, /WOULD TRASH .* \| events \| kb \| id /);
  assert.strictEqual(await count('select count(*)::int n from trash where family_id = $1', [SLUGO]), 0, 'dry run trashes nothing');
  const ap = await run(['scripts/seed-reference.js', onlyA, '--apply', '--trash-orphans', `${OQO}:kb`]);
  assert.strictEqual(ap.code, 0, ap.out);
  assert.match(ap.out, /TRASHED 1 orphan row/);
  assert.strictEqual(await count('select count(*)::int n from events where id = $1', [idB]), 0, 'source row is gone');
  const t = (await pool.query("select * from trash where family_id = $1 and kind = 'event' and item_id = $2", [SLUGO, idB])).rows[0];
  assert.ok(t, 'trash row written');
  assert.strictEqual(t.state, 'trash');
  assert.strictEqual(t.reason, 'seed orphan');
  assert.strictEqual(t.deleted_key, 'reference@giapha.invalid', 'actor is the reference account');
  assert.deepStrictEqual([t.payload.rows[0].id, t.payload.rows[0].legacy_key, t.payload.rows[0].description], [idB, 'seed:kb', 'Việc kb'], 'full row in the payload');
  // restore through the app's trash API (the same route the app's undo uses)

  process.env.DATABASE_URL = URL_;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(24).toString('hex');
  const { app } = require('../server');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    const login = await fetch(`${base}/api/test/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: TEDITOR, name: 'editor' }) });
    assert.strictEqual(login.status, 200, await login.clone().text());
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const r = await fetch(`${base}/api/trash/${t.id}/restore?family=${SLUGO}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{}' });
    assert.strictEqual(r.status, 200, await r.text());
  } finally {
    await new Promise((r) => srv.close(r));
  }
  assert.strictEqual(await count('select count(*)::int n from events where id = $1 and legacy_key = $2', [idB, 'seed:kb']), 1, 'restored by the API');
  assert.strictEqual((await pool.query('select state from trash where id = $1', [t.id])).rows[0].state, 'restored');
});
