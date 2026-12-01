// /v1 (server/v1): the alias answers exactly like /api, unknown paths are a 404 JSON, the OpenAPI document lists every
// mounted route and nothing else; the trash MCP tools (ai-mcp.js -> ai-tools.trashTool -> trash.js services) refuse a
// non-admin and, for an admin, write the same history / trash_audit rows as the app.
// Needs a SCRATCH database: GP_TEST_DATABASE_URL=postgres://... (the DB tests are skipped otherwise; the spec test always runs).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { z } = require('zod');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const V1 = require('../v1');
const { spec } = require('../v1/openapi');

const URL_ = process.env.GP_TEST_DATABASE_URL || '';
const skip = URL_ ? false : 'set GP_TEST_DATABASE_URL (scratch DB) to run';
const TAG = crypto.randomBytes(3).toString('hex');
const FAM = `v1-${TAG}`;
const rid = () => 'P' + (700000 + crypto.randomInt(99000));
const PA = rid(); const PB = rid(); const PC = rid();
const EMAIL = { owner: `owner.${TAG}@example.test`, admin: `admin.${TAG}@example.test`, editor: `editor.${TAG}@example.test`, member: `member.${TAG}@example.test` };
const SECRET = crypto.randomBytes(24).toString('hex');
const REDIRECT = 'http://localhost:4567/cb';
const op = () => `op-${TAG}-${crypto.randomBytes(4).toString('hex')}`;
let base; let pool; let close; const sess = {};

async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}
const cookieFrom = (r) => (r.headers.getSetCookie() || []).find((c) => c.startsWith('gp_s=') && !/Max-Age=0/.test(c)).split(';')[0];
const signIn = async (email, name) => cookieFrom(await call('POST', '/api/test/session', { email, name }));
const one = (sql, p) => pool.query(sql, p).then((r) => r.rows[0]);

async function connect(session, scopes) {
  const reg = await call('POST', '/oauth/register', { client_name: 'Trợ lý v1', redirect_uris: [REDIRECT] });
  const cid = reg.json.client_id;
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id: cid, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 's', scope: scopes.join(' '), resource: base + '/mcp' });
  const auth = await call('GET', '/oauth/authorize?' + q, undefined);
  const oa = /gp_oa=([^;]+)/.exec(auth.headers.get('set-cookie'))[1];
  const cons = await call('POST', '/api/oauth/consent', { family: FAM, scopes, decision: 'allow' }, `${session}; gp_oa=${oa}`);
  assert.equal(cons.status, 200, cons.text);
  const form = new URLSearchParams({ grant_type: 'authorization_code', code: new URL(cons.json.redirect).searchParams.get('code'), client_id: cid, redirect_uri: REDIRECT, code_verifier: verifier });
  const t = await fetch(base + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
  const client = new Client({ name: 'v1-test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), { requestInit: { headers: { authorization: 'Bearer ' + (await t.json()).access_token } } }));
  return client;
}
const tool = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text || ''; let data; try { data = JSON.parse(text); } catch { data = { error: text }; } // SDK refusals are plain text
  return { isError: !!r.isError, data };
};
// An event deleted by the owner: a trash row in state 'trash'.
async function trashedEvent() {
  const add = await call('POST', `/api/events?family=${FAM}`, { op_id: op(), person_id: PA, event: { type: 'hoc', date_kind: 'exact', date_from: '1950', date_text: '1950', sources: [], people: [] } }, sess.owner);
  assert.equal(add.status, 200, add.text);
  const del = await call('POST', `/api/events/${add.json.event.id}/delete?family=${FAM}`, { op_id: op() }, sess.owner);
  assert.equal(del.status, 200, del.text);
  return Number((await one("select id from trash where family_id=$1 and kind='event' and item_id=$2", [FAM, String(add.json.event.id)])).id);
}
// A person delete requested by the editor, waiting for a second manager.
const pendingPerson = async (pid) => Number((await one(`insert into trash (family_id, kind, item_id, person_id, label, reason, state, impact, requested_by, requested_key)
  values ($1,'person',$2,$2,$3,'nhập nhầm','pending','{}','Biên v1',$4) returning id`, [FAM, pid, 'Người ' + pid, EMAIL.editor])).id);

test.before(async () => {
  if (skip) return;
  Object.assign(process.env, { DATABASE_URL: URL_, NODE_ENV: 'test', SESSION_SECRET: SECRET, EDITORS: '', AI_REG_PER_HOUR: '100000' });
  const { app, pool: p } = require('../server');
  pool = p;
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((x) => x.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8'));
  await pool.query("insert into families (id, slug, name, visibility) values ($1,$1,'Họ v1 thử','public')", [FAM]);
  await pool.query(`insert into persons (id, family_id, data) values ($1,$4,'{"name":"Dương Văn A","gen":2,"sex":"m","living":"dead","died":"1990"}'),
    ($2,$4,'{"name":"Dương Văn B","gen":3,"sex":"m","living":"dead","died":"1995"}'), ($3,$4,'{"name":"Dương Văn C","gen":3,"sex":"m","living":"dead","died":"1996"}')`, [PA, PB, PC, FAM]);
  await pool.query(`insert into members (email, name, role, status, family_id) values ($1,'Chủ v1','owner','active',$5), ($2,'Quản v1','admin','active',$5),
    ($3,'Biên v1','editor','active',$5), ($4,'Thành v1','member','active',$5)`, [EMAIL.owner, EMAIL.admin, EMAIL.editor, EMAIL.member, FAM]);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  close = () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
  for (const k of Object.keys(EMAIL)) sess[k] = await signIn(EMAIL[k], k);
});
test.after(async () => { if (close) await close(); if (pool) await pool.end(); });

// ---- the spec and the route table cannot drift (no DB needed) ----
const oaPath = (p) => p.replace(/:([a-z_]+)/gi, '{$1}');
test('every mounted /v1 route is in the OpenAPI document and nothing else is', () => {
  const mounted = new Set([...V1.ROUTES.map((r) => `${r.method} ${oaPath(r.path)}`), 'GET /openapi.json']);
  const documented = new Set(Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`)));
  assert.deepEqual([...mounted].filter((x) => !documented.has(x)), [], 'mounted but not documented');
  assert.deepEqual([...documented].filter((x) => !mounted.has(x)), [], 'documented but not mounted');
  assert.equal(spec.openapi, '3.1.0');
  for (const [p, ops] of Object.entries(spec.paths)) {
    const want = [...p.matchAll(/\{([a-z_]+)\}/gi)].map((m) => m[1]).sort();
    for (const [m, o] of Object.entries(ops)) {
      assert.deepEqual(o.parameters.filter((x) => x.in === 'path').map((x) => x.name).sort(), want, `${m} ${p}: path params`);
      if (o['x-mcp-tool']) assert.ok(require('../ai-perm').TOOL_POLICY[o['x-mcp-tool']], `${m} ${p}: unknown MCP tool ${o['x-mcp-tool']}`);
    }
  }
  const inv = spec.paths['/invites'].post.requestBody.content['application/json'].schema;
  const fromZod = z.toJSONSchema(require('../invite-rules').CreateSchema, { target: 'draft-2020-12', io: 'input' }); delete fromZod.$schema;
  assert.deepEqual(inv, fromZod, 'the invite body is the zod schema');
  assert.ok(spec.components.securitySchemes.cookieSession && spec.components.securitySchemes.aiBearer);
});

// ---- the alias ----
test('/v1 reads answer exactly like /api', { skip }, async () => {
  const reads = [`/me`, `/families`, `/families/${FAM}`, `/persons?family=${FAM}`, `/events?family=${FAM}&person=${PA}`, `/events/titles?family=${FAM}`,
    `/families/${FAM}/sources`, `/history/${PA}`, `/council-setting?family=${FAM}`, `/trash?family=${FAM}`, `/invites?family=${FAM}`, `/ai/requests`];
  for (const who of ['owner', 'member', null]) {
    for (const r of reads) {
      const a = await call('GET', '/api' + r, undefined, sess[who]); const b = await call('GET', '/v1' + r, undefined, sess[who]);
      assert.equal(b.status, a.status, `${who} ${r}`);
      assert.deepEqual(b.json, a.json, `${who} ${r}`);
    }
  }
  assert.equal((await call('GET', `/v1/trash?family=${FAM}`, undefined, sess.member)).status, 403, 'same role check');
});

test('/v1 admin writes run the same handler: role check and audit row', { skip }, async () => {
  const denied = await call('POST', `/v1/council-setting?family=${FAM}`, { rule: 'members' }, sess.admin);
  assert.equal(denied.status, (await call('POST', `/api/council-setting?family=${FAM}`, { rule: 'members' }, sess.admin)).status);
  assert.equal(denied.status, 403);
  const r = await call('POST', `/v1/council-setting?family=${FAM}`, { rule: 'members' }, sess.owner);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, vote_rule: 'members', changed: true });
  const h = await one("select old_value, new_value from family_history where family_id=$1 and field='vote_rule' order by at desc limit 1", [FAM]);
  assert.deepEqual([h.old_value, h.new_value], ['council', 'members']);
  const id = await trashedEvent();
  const back = await call('POST', `/v1/trash/${id}/restore?family=${FAM}`, {}, sess.owner);
  assert.equal(back.status, 200, back.text);
  assert.equal((await one('select state from trash where id=$1', [id])).state, 'restored');
});

test('unknown /v1 paths are a 404 JSON; a listed path with another method is a 405', { skip }, async () => {
  for (const p of ['/v1', '/v1/', '/v1/nope', '/v1/members', `/v1/families/${FAM}/emblem`, '/v1/api/me', '/v1/me/prefs']) {
    const r = await call('GET', p, undefined, sess.owner);
    assert.equal(r.status, 404, p);
    assert.match(r.headers.get('content-type'), /json/, p);
    assert.ok(r.json.error, p);
  }
  const m = await call('DELETE', `/v1/trash?family=${FAM}`, undefined, sess.owner);
  assert.equal(m.status, 405);
  assert.equal(m.headers.get('allow'), 'GET');
  const doc = await call('GET', '/v1/openapi.json');
  assert.equal(doc.status, 200);
  assert.deepEqual(doc.json, JSON.parse(JSON.stringify(spec)));
});

// ---- MCP twins of the trash admin routes ----
test('MCP trash tools: a non-admin is refused', { skip }, async () => {
  const ed = await connect(sess.editor, ['admin']); // an editor with the admin scope: the role still decides
  const id = await trashedEvent();
  const pend = await pendingPerson(PB);
  for (const [name, args] of [['restore_trash_item', { trash_id: id }], ['approve_trash_request', { trash_id: pend }], ['reject_trash_request', { trash_id: pend }], ['archive_trash_items', { trash_id: id }]]) {
    const r = await tool(ed, name, args);
    assert.equal(r.isError, true, name);
    assert.match(r.data.error, /quyền/, name);
  }
  assert.equal((await one('select state from trash where id=$1', [id])).state, 'trash', 'nothing changed');
  assert.equal((await one('select state from trash where id=$1', [pend])).state, 'pending', 'nothing changed');
  const mem = await connect(sess.member, ['write']);
  const l = await tool(mem, 'list_trash');
  assert.equal(l.isError, true, 'list_trash needs an editor');
  await pool.query("update trash set state='cancelled' where id=$1", [pend]);
});

test('MCP trash tools: an admin succeeds and each write leaves its audit row', { skip }, async () => {
  const c = await connect(sess.admin, ['admin']);
  const id = await trashedEvent();
  const list = await tool(c, 'list_trash');
  assert.equal(list.isError, false, JSON.stringify(list.data));
  assert.ok(list.data.items.some((t) => t.id === Number(id)) && list.data.can_archive === true);
  const ai = (row) => assert.match(row.by_user, /qua AI · Trợ lý v1$/);
  const histOf = (pid, action) => one("select by_user, coalesce(new_value, old_value) v from history where person_id=$1 and field='thung_rac' and coalesce(new_value, old_value)::jsonb->>'action'=$2 order by at desc limit 1", [pid, action]);

  const arc = await tool(c, 'archive_trash_items', { trash_id: Number(id) });
  assert.deepEqual(arc.data, { ok: true, archived: 1 });
  ai(await histOf(PA, 'archive'));
  const au = await one("select actor_key, detail from trash_audit where family_id=$1 and action='archive' order by id desc limit 1", [FAM]);
  assert.equal(au.actor_key, EMAIL.admin); assert.deepEqual(au.detail, { ids: [Number(id)] });

  const res = await tool(c, 'restore_trash_item', { trash_id: Number(id) });
  assert.equal(res.isError, false, JSON.stringify(res.data));
  assert.equal(res.data.kind, 'event');
  ai(await histOf(PA, 'restore'));
  assert.equal((await one('select state, restored_by from trash where id=$1', [id])).state, 'restored');

  const p1 = await pendingPerson(PB);
  const ok = await tool(c, 'approve_trash_request', { trash_id: Number(p1) });
  assert.deepEqual(ok.data, { ok: true, trash_id: Number(p1) });
  ai(await histOf(PB, 'approve'));
  assert.equal((await one('select deleted from persons where id=$1', [PB])).deleted, true);

  const p2 = await pendingPerson(PC);
  const no = await tool(c, 'reject_trash_request', { trash_id: Number(p2) });
  assert.deepEqual(no.data, { ok: true });
  ai(await histOf(PC, 'reject'));
  assert.equal((await one('select state from trash where id=$1', [p2])).state, 'rejected');
  assert.equal((await one('select deleted from persons where id=$1', [PC])).deleted, false);

  const again = await tool(c, 'reject_trash_request', { trash_id: Number(p2) });
  assert.equal(again.isError, true, 'a decided request is a 409');
});
