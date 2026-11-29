// Nhận quản lý (claim a tree with no active owner) by community rules: the banner on a tree page, the claim sheet (a
// checklist: relation, evidence of 40+ characters, one file), the claim status sheet (notice, objections, the stakeholder
// vote, the timeline, the trial), the objection sheet, the join sheet (Kết nối cây của tôi), and the moderation screen
// (#nhan-quan-ly: remove a claim for an illegal or privacy violation; nobody approves or rejects one).
// Talks to /api/claims, /api/claims/:id (server/claim-routes.js) and /api/links (server/links-routes.js).
// Copy: claim-vi.js (generated from vi.json). app.js calls init() once with what it owns (dialog, render, S).
import { esc } from './model.js';
import { toast } from './ui.js';
import { CLAIM_VI as V } from './claim-vi.js';
import { FED_GRACE_VI as GV } from './fed-grace-vi.js';
import { confirmDanger, dangerButton } from './danger.js';

const deps = { dialog: null, render: () => {}, S: null, fieldLabel: (k) => k };
export function init(d) { Object.assign(deps, d); }

const MAX_FILE = 700 * 1024; // raw bytes; the server refuses more (claim-rules.js MAX_FILE_BYTES)
const MIN_EVIDENCE = 40;     // claim-rules.js MIN_EVIDENCE
const enc = encodeURIComponent;
const fmt = (s, v = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? ''));
const DATE_VN = (ms) => new Date(ms).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
const RELATIONS = [['con_chau', V.rel_con_chau], ['ho_hang', V.rel_ho_hang], ['giu_gia_pha', V.rel_giu_gia_pha], ['khac', V.rel_khac]];
const STATE_TXT = { unowned: V.state_unowned, abandoned: V.state_abandoned, owned: V.state_owned };
const STATUS_TXT = { notice: V.status_notice, voting: V.status_voting, approved: V.status_approved, rejected: V.status_rejected,
  withdrawn: V.status_withdrawn, removed: V.status_removed };
const EVENT_TXT = { open: V.ev_open, objection: V.ev_objection, vote_grant: V.ev_vote_grant, vote_reject: V.ev_vote_reject,
  vote_tie: V.ev_vote_tie, vote_no_quorum: V.ev_vote_no_quorum, no_objection: V.ev_no_objection, trial_end: V.ev_trial_end,
  withdraw: V.ev_withdraw, moderation: V.ev_moderation };

async function api(method, url, body) {
  const r = await fetch(url, { method, cache: 'no-store', headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || V.err_generic); e.status = r.status; throw e; }
  return j;
}

// The tree's claim state, cached for 20 seconds (the banner reads it on every paint of the tree page).
const cache = new Map();
export async function claimState(fam, { fresh = false } = {}) {
  const hit = cache.get(fam);
  if (!fresh && hit && Date.now() - hit.at < 20e3) return hit.st;
  const st = await api('GET', `/api/claims?family=${enc(fam)}`);
  cache.set(fam, { at: Date.now(), st });
  return st;
}
const drop = (fam) => cache.delete(fam);

const readFile = (f) => new Promise((ok, err) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] || '');
  r.onerror = () => err(new Error(V.err_read));
  r.readAsDataURL(f);
});
const evidenceCount = (n) => fmt(V.count_line, { n: Math.min(n, MIN_EVIDENCE), min: MIN_EVIDENCE });

// The banner for the tree page: the unclaimed notice, the public notice and any vote, the trial, and the claim actions.
// Nothing is shown for a tree with an active manager and no notice, vote or trial.
export function bannerHtml(st, fam) {
  const lines = []; const acts = [];
  if (st.state !== 'owned') lines.push(`<p class="cl-line"><b>${esc(V.banner_unclaimed)}</b></p>`);
  if (st.state !== 'owned' && st.state && STATE_TXT[st.state]) lines.push(`<p class="cl-line sub">${esc(STATE_TXT[st.state])}.</p>`);
  if (st.notice) {
    lines.push(`<p class="cl-line">${esc(V.banner_notice)} · ${esc(fmt(V.banner_days, { n: st.notice.days_left }))}</p>`);
    if (st.notice.id) acts.push(`<button type="button" class="btn ter sm" data-claim-view="${st.notice.id}" data-fam="${esc(fam)}">${esc(V.btn_view)}</button>`);
  }
  if (st.contest) {
    lines.push(`<p class="cl-line">${esc(fmt(V.banner_contest, { date: DATE_VN(st.contest.vote_until) }))}</p>`);
    acts.push(`<button type="button" class="btn ter sm" data-claim-view="${st.contest.id}" data-fam="${esc(fam)}">${esc(V.btn_view_vote)}</button>`);
  }
  if (st.trial) lines.push(`<p class="cl-line">${esc(fmt(V.banner_trial, { date: DATE_VN(st.trial.until) }))}</p>`);
  if (st.state === 'owned' && !lines.length) return '';
  if (st.my_claim) {
    if (st.my_claim.status === 'notice') {
      lines.push(`<p class="cl-line">${esc(fmt(V.my_claim_notice, { date: DATE_VN(st.my_claim.notice_until) }))}</p>`);
      acts.push(`<button type="button" class="btn ter sm" data-claim-withdraw="${st.my_claim.id}" data-fam="${esc(fam)}">${esc(V.btn_withdraw)}</button>`);
    } else if (st.my_claim.status === 'voting') {
      lines.push(`<p class="cl-line">${esc(V.my_claim_voting)}</p>`);
    }
  } else if (st.can_claim) {
    acts.push(`<button type="button" class="btn sm" data-claim-open data-fam="${esc(fam)}">${esc(V.btn_claim)}</button>`);
  } else if (st.block && st.state !== 'owned') {
    lines.push(`<p class="cl-line sub">${esc(st.block)}</p>`);
  }
  if (deps.S?.signedIn?.()) acts.push(`<button type="button" class="btn ter sm" data-join-open data-fam="${esc(fam)}">${esc(V.btn_join)}</button>`);
  return `<div class="ntc claim-banner" role="status">${lines.join('')}${acts.length ? `<div class="cl-acts">${acts.join('')}</div>` : ''}</div>`;
}

// The unread notices of the claim kind for this viewer in this family (F1c: a copy's managers are told when its home is back).
// Read on the close button (POST /api/notices/read). Nothing for a guest or when there are none.
async function noticesHtml(fam) {
  let items = [];
  try { items = (await api('GET', `/api/notices?family=${enc(fam)}`)).items || []; } catch { return ''; }
  if (!items.length) return '';
  return `<div class="ntc claim-notices" role="status" data-notices>${items.map((n) => `<p class="cl-line">${esc(n.body)}</p>`).join('')}`
    + `<div class="cl-acts"><button type="button" class="btn ter sm" data-notices-read="${esc(items.map((n) => n.id).join(','))}">${esc(GV.notice_close)}</button></div></div>`;
}

// Decorates the tree page (app.js calls it after every paint of the tree view).
// copy: a read-only copy of a tree on another server (F1b) takes no claim and no link, so it gets no claim banner; a copy
// the community holds (orphaned, F1c) gets the claim entry under its banner (orphaned: true).
// Several tree paints can overlap (a sync, a store change, a resize): each call removes the old notices only after its awaits,
// in the same step as its insert, so the page ends with one copy whichever call finishes last.
export async function decorate(main, { fam, copy = false, orphaned = false }) {
  const notes = await noticesHtml(fam);
  let html = '';
  if (!copy || orphaned) {
    try { html = bannerHtml(await claimState(fam), fam) || ''; } catch { html = ''; }
  }
  const out = `${notes}${html}`;
  main.querySelectorAll(':scope > .claim-banner, :scope > .claim-notices').forEach((el) => el.remove());
  if (!out) return;
  const anchor = main.querySelector(':scope > [data-follow-orphan], :scope > [data-follow-copy]');
  if (anchor) anchor.insertAdjacentHTML('afterend', out); else main.insertAdjacentHTML('afterbegin', out);
}

// The relation's note field exists only while the relation is Khác (no hidden field left in the page).
function syncRelationNote(d) {
  const slot = d.querySelector('[data-relnote-slot]'); const sel = d.querySelector('select[name=relation]');
  if (!slot || !sel) return;
  const has = !!slot.querySelector('input[name=relation_note]');
  if (sel.value === 'khac' && !has) slot.innerHTML = `<label class="fld">${esc(V.relation_note)}<input name="relation_note" maxlength="120" autocomplete="off"></label>`;
  if (sel.value !== 'khac' && has) slot.innerHTML = '';
}

// The claim sheet: a checklist (relation, evidence of 40+ characters, one file) ticks as each is met; all three are
// needed. The notice starts when the claim is sent and runs 90 days on the tree page.
export function openClaimSheet(fam) {
  const rel = RELATIONS.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
  const d = deps.dialog(`<h2>${esc(fmt(V.sheet_title, { family: deps.S.familyName(fam) }))}</h2>
    <p class="sub">${esc(V.sheet_intro)}</p>
    <ul class="cl-checks" data-checks>
      <li data-k="relation"><b>${esc(V.check_relation)}</b> <span class="cl-tick" data-tick>${esc(V.tick_todo)}</span></li>
      <li data-k="evidence"><b>${esc(fmt(V.check_evidence, { min: MIN_EVIDENCE }))}</b> <span class="cl-tick" data-tick>${esc(V.tick_todo)}</span> <span class="sub" data-count></span></li>
      <li data-k="file"><b>${esc(V.check_file)}</b> <span class="cl-tick" data-tick>${esc(V.tick_todo)}</span></li>
    </ul>
    <label class="fld">${esc(V.relation_label)}<select name="relation"><option value="">${esc(V.pick)}</option>${rel}</select></label>
    <div data-relnote-slot></div>
    <label class="fld">${esc(V.evidence_label)}<textarea name="evidence" rows="4" maxlength="2000"></textarea></label>
    <label class="fld">${esc(V.file_label)}<input name="file" type="file" accept="application/pdf,image/jpeg,image/png"></label>
    <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.cancel)}</button><button class="btn">${esc(V.btn_send)}</button></div>`,
  async (f) => {
    const relation = String(f.get('relation') || '');
    const note = String(f.get('relation_note') || '').trim();
    const evidence = String(f.get('evidence') || '').trim();
    const file = f.get('file');
    if (!relation) throw new Error(V.err_relation);
    if (relation === 'khac' && !note) throw new Error(V.err_relation_note);
    if (evidence.length < MIN_EVIDENCE) throw new Error(V.err_evidence);
    if (!(file && file.size)) throw new Error(V.err_file);
    if (file.size > MAX_FILE) throw new Error(V.err_size);
    const payload = { name: file.name, type: file.type, data: await readFile(file) };
    const r = await api('POST', `/api/claims?family=${enc(fam)}`, { relation, relation_note: note, evidence, file: payload });
    drop(fam); toast(fmt(V.toast_sent, { date: DATE_VN(r.notice_until) }));
    deps.render();
  });
  wireClaimChecks(d);
}
function wireClaimChecks(d) {
  const sel = d.querySelector('select[name=relation]'); const ev = d.querySelector('textarea[name=evidence]');
  const file = d.querySelector('input[name=file]');
  const tick = (k, ok) => { const li = d.querySelector(`[data-checks] [data-k="${k}"]`); if (li) { li.dataset.done = ok ? '1' : ''; li.querySelector('[data-tick]').textContent = ok ? V.tick_done : V.tick_todo; } };
  const upd = () => {
    syncRelationNote(d);
    const note = d.querySelector('input[name=relation_note]');
    tick('relation', !!sel.value && (sel.value !== 'khac' || !!(note && note.value.trim())));
    const n = ev.value.trim().length;
    tick('evidence', n >= MIN_EVIDENCE);
    d.querySelector('[data-count]').textContent = evidenceCount(n);
    tick('file', !!(file.files && file.files[0] && file.files[0].size > 0 && file.files[0].size <= MAX_FILE));
  };
  d.querySelector('form').addEventListener('input', upd);
  d.querySelector('form').addEventListener('change', upd);
  upd();
}

// The objection sheet: evidence of 40+ characters; a file is optional. An objection opens the vote (30 days).
export function openObjectionSheet(id, fam, name) {
  const d = deps.dialog(`<h2>${esc(fmt(V.obj_title, { name }))}</h2>
    <p class="sub">${esc(V.obj_intro)}</p>
    <label class="fld">${esc(V.obj_evidence)}<textarea name="evidence" rows="4" maxlength="2000"></textarea></label>
    <p class="sub" data-count></p>
    <label class="fld">${esc(V.file_optional)}<input name="file" type="file" accept="application/pdf,image/jpeg,image/png"></label>
    <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.cancel)}</button><button class="btn">${esc(V.btn_object_send)}</button></div>`,
  async (f) => {
    const evidence = String(f.get('evidence') || '').trim();
    const file = f.get('file');
    if (evidence.length < MIN_EVIDENCE) throw new Error(V.err_evidence);
    let payload = null;
    if (file && file.size) {
      if (file.size > MAX_FILE) throw new Error(V.err_size);
      payload = { name: file.name, type: file.type, data: await readFile(file) };
    }
    await api('POST', `/api/claims/${Number(id)}/objections`, { evidence, file: payload });
    drop(fam); toast(V.toast_objected);
    deps.render();
  });
  const ev = d.querySelector('textarea[name=evidence]');
  const upd = () => { d.querySelector('[data-count]').textContent = evidenceCount(ev.value.trim().length); };
  ev.addEventListener('input', upd); upd();
}

// The claim status sheet: the claim's state, its evidence and file (stakeholders), the objections, the vote panel (only
// for those who may vote), the timeline and the trial. Buttons appear only when the server says they apply to this viewer.
export async function openClaimStatus(id, fam) {
  const c = await api('GET', `/api/claims/${Number(id)}`);
  const me = c.me || {};
  const status = c.removed ? V.status_removed : (c.status === 'approved' && c.trial_until && c.trial_until > Date.now()
    ? fmt(V.status_trial, { date: DATE_VN(c.trial_until) }) : (STATUS_TXT[c.status] || c.status));
  const objs = (c.objections || []).map((o) => `<li class="cl-obj"><p><b>${esc(o.name)}</b> <span class="sub">${esc(DATE_VN(o.created_ms))}</span></p>
    <p class="cl-ev">${esc(o.evidence)}</p>${o.file ? `<p><a href="/api/claims/${c.id}/objections/${o.id}/file">${esc(fmt(V.file_link, { name: o.file.name }))}</a></p>` : ''}</li>`).join('');
  const timeline = (c.timeline || []).map((e) => `<li><span class="sub">${esc(DATE_VN(e.at))}</span> ${esc(EVENT_TXT[e.rule] || V.ev_other)}${e.note && e.rule !== 'open' && e.rule !== 'objection' ? ` · <span class="sub">${esc(e.note)}</span>` : ''}</li>`).join('');
  const vote = [];
  if (c.status === 'voting' || (me.stakeholder && c.votes && (c.votes.grant || c.votes.reject))) {
    vote.push(`<p class="cl-line">${esc(fmt(V.vote_counts, { grant: c.votes.grant, reject: c.votes.reject, quorum: c.votes.quorum }))}</p>`);
  }
  if (me.can_vote) {
    vote.push(`<p class="cl-line">${esc(c.status === 'voting' ? fmt(V.vote_until, { date: DATE_VN(c.vote_until) }) : '')}</p>`);
    vote.push(`<div class="cl-acts"><button type="button" class="btn sm" data-vote="grant" data-claim="${c.id}" data-fam="${esc(fam)}" aria-pressed="${me.my_vote === 'grant'}">${esc(V.btn_vote_grant)}</button>
      <button type="button" class="btn gh sm" data-vote="reject" data-claim="${c.id}" data-fam="${esc(fam)}" aria-pressed="${me.my_vote === 'reject'}">${esc(V.btn_vote_reject)}</button></div>`);
    if (me.my_vote) vote.push(`<p class="sub">${esc(fmt(V.vote_mine, { choice: me.my_vote === 'grant' ? V.btn_vote_grant : V.btn_vote_reject }))}</p>`);
  } else if (me.stakeholder && c.status === 'voting' && me.vote_block) {
    vote.push(`<p class="sub">${esc(V.vote_closed)}</p>`);
  }
  const acts = [];
  if (me.can_object) acts.push(`<button type="button" class="btn ter sm" data-object-open="${c.id}" data-fam="${esc(fam)}" data-name="${esc(c.claimant_name)}">${esc(V.btn_object)}</button>`);
  if (me.claimant && c.status === 'notice') acts.push(`<button type="button" class="btn ter sm" data-claim-withdraw="${c.id}" data-fam="${esc(fam)}">${esc(V.btn_withdraw)}</button>`);
  deps.dialog(`<h2>${esc(fmt(V.status_title, { name: c.claimant_name }))}</h2>
    <p class="cl-line"><b>${esc(status)}</b></p>
    ${c.notice_until && c.status === 'notice' ? `<p class="sub">${esc(fmt(V.notice_until, { date: DATE_VN(c.notice_until) }))}</p>` : ''}
    ${c.relation ? `<p class="sub">${esc(RELATIONS.find(([v]) => v === c.relation)?.[1] || c.relation)}${c.relation_note ? ` · ${esc(c.relation_note)}` : ''}</p>` : ''}
    ${c.evidence ? `<h3 class="mg-h">${esc(V.evidence_head)}</h3><p class="cl-ev">${esc(c.evidence)}</p>` : ''}
    ${c.file ? `<p><a href="/api/claims/${c.id}/file">${esc(fmt(V.file_link, { name: c.file.name }))}</a></p>` : ''}
    ${c.removed ? `<p class="sub">${esc(c.removed)}</p>` : ''}
    ${objs ? `<h3 class="mg-h">${esc(V.objections_head)}</h3><ul class="cl-list">${objs}</ul>` : ''}
    ${vote.length ? `<h3 class="mg-h">${esc(V.vote_head)}</h3><div class="cl-votes">${vote.join('')}</div>` : ''}
    ${acts.length ? `<div class="cl-acts">${acts.join('')}</div>` : ''}
    ${timeline ? `<h3 class="mg-h">${esc(V.timeline_head)}</h3><ol class="cl-list">${timeline}</ol>` : ''}
    <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.btn_close)}</button></div>`,
  async () => {});
}

// The join sheet: one of my trees (manager, admin or editor), a person in it, and a person of this tree. The link is
// accepted at once only when I am the manager or admin of both trees; otherwise the other tree decides (or the app
// for a tree with no manager, see links-rules).
// One person picker: a search box under a label, results as buttons; the chosen id goes into a hidden field.
function pickerHtml(name, label, fam) {
  return `<div class="cl-pick" data-pick="${name}" data-fam="${esc(fam)}"><label class="fld">${esc(label)}<input type="search" data-pick-q autocomplete="off" maxlength="60" placeholder="${esc(V.pick_placeholder)}"></label>
    <input type="hidden" name="${name}" value=""><ul class="cl-res" data-pick-res></ul><p class="sub" data-pick-chosen></p></div>`;
}
function wirePicker(root) {
  root.querySelectorAll('[data-pick]').forEach((box) => {
    const input = box.querySelector('[data-pick-q]'); const list = box.querySelector('[data-pick-res]');
    let seq = 0;
    input.addEventListener('input', async () => {
      const my = ++seq; const q = input.value.trim();
      if (q.length < 2) { list.innerHTML = ''; return; }
      const j = await api('GET', `/api/links/search?family=${enc(box.dataset.fam)}&q=${enc(q)}`).catch(() => ({ items: [] }));
      if (my !== seq) return;
      list.innerHTML = (j.items || []).map((p) => `<li><button type="button" class="btn ter sm" data-pick-id="${esc(p.id)}" data-pick-name="${esc(p.name)}">${esc(p.name)}${p.years ? ` (${esc(p.years)})` : ''}</button></li>`).join('') || `<li class="sub">${esc(V.pick_none)}</li>`;
    });
    list.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-pick-id]'); if (!b) return;
      box.querySelector('input[type=hidden]').value = b.dataset.pickId;
      box.querySelector('[data-pick-chosen]').textContent = fmt(V.pick_chosen, { name: b.dataset.pickName });
      list.innerHTML = ''; input.value = '';
    });
  });
}
export function openJoinSheet(fam) {
  const mine = deps.S.followedFams().filter((f) => f !== fam && ['owner', 'admin', 'curator', 'editor'].includes(deps.S.roleIn(f)));
  if (!mine.length) { toast(V.join_need_tree); return; }
  const d = deps.dialog(`<h2>${esc(V.join_title)}</h2>
    <p class="sub">${esc(fmt(V.join_intro, { family: deps.S.familyName(fam) }))}</p>
    <label class="fld">${esc(V.join_mine)}<select name="mine">${mine.map((f) => `<option value="${esc(f)}">${esc(deps.S.familyName(f))}</option>`).join('')}</select></label>
    ${pickerHtml('person', V.join_person_mine, mine[0])}
    ${pickerHtml('other_person', fmt(V.join_person_other, { family: deps.S.familyName(fam) }), fam)}
    <label class="fld">${esc(V.join_note)}<input name="reason" maxlength="300"></label>
    <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.cancel)}</button><button class="btn">${esc(V.btn_join_send)}</button></div>`,
  async (f) => {
    const other = String(f.get('other_person') || ''); const person = String(f.get('person') || '');
    if (!person || !other) throw new Error(V.join_pick_both);
    const r = await api('POST', '/api/links', { family: String(f.get('mine')), person, other_family: fam, other_person: other, reason: String(f.get('reason') || '') });
    toast(r.status === 'accepted' ? V.join_done : V.join_pending);
    deps.render();
  });
  wirePicker(d);
  const sel = d.querySelector('select[name=mine]');
  sel.addEventListener('change', () => { const p = d.querySelector('[data-pick="person"]'); p.dataset.fam = sel.value; p.querySelector('input[type=hidden]').value = ''; p.querySelector('[data-pick-chosen]').textContent = ''; });
}

// ---- profile claims (PR B1): "Đây là tôi" (a living person) and "Tôi là con cháu người này" (a deceased person) ----
// The profile's ⋯ menu gets the entry (profileClaimItems); the profile gets its row (decorateProfile): the managers,
// an open claim's notice, the viewer's own claim, and for a manager the pending suggestions (openManagerReview).
const pcache = new Map();
export async function personState(id, { fresh = false } = {}) {
  const hit = pcache.get(id);
  if (!fresh && hit && Date.now() - hit.at < 20e3) return hit.st;
  const st = await api('GET', `/api/persons/${enc(id)}/claim`);
  pcache.set(id, { at: Date.now(), st });
  return st;
}
const pdrop = (id) => pcache.delete(id);
// G2: may this viewer open the trusted list (Người tin cậy) on this profile? From the cached state (decorateProfile fills it)
export const trustedCan = (id) => !!pcache.get(id)?.st?.can_trust;
// The ⋯ entries on a profile: the one that fits the person's life. Guests see it too (it asks them to sign in).
export function profileClaimItems(p) {
  const dead = isDeadData(p);
  return dead ? [['claim_desc', V.menu_desc]] : [['claim_self', V.menu_self]];
}
const isDeadData = (p) => !!(p && (p.living === 'dead' || p.died || p.death_lunar || p.gio_lunar));

// The claim sheet for one person: a checklist (evidence of 40+ characters, one file), then send. The kind is the one
// the person's life implies; the server checks it again and refuses the other.
export function openPersonClaim(id, kind, name, fam) {
  const title = kind === 'desc' ? fmt(V.person_sheet_desc, { name }) : fmt(V.person_sheet_self, { name });
  const intro = kind === 'desc' ? V.person_intro_desc : V.person_intro_self;
  const d = deps.dialog(`<h2>${esc(title)}</h2>
    <p class="sub">${esc(intro)}</p>
    <ul class="cl-checks" data-checks>
      <li data-k="evidence"><b>${esc(fmt(V.check_evidence, { min: MIN_EVIDENCE }))}</b> <span class="cl-tick" data-tick>${esc(V.tick_todo)}</span> <span class="sub" data-count></span></li>
      <li data-k="file"><b>${esc(V.check_file)}</b> <span class="cl-tick" data-tick>${esc(V.tick_todo)}</span></li>
    </ul>
    <label class="fld">${esc(V.person_evidence_label)}<textarea name="evidence" rows="4" maxlength="2000"></textarea></label>
    <label class="fld">${esc(V.file_label)}<input name="file" type="file" accept="application/pdf,image/jpeg,image/png"></label>
    <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.cancel)}</button><button class="btn">${esc(V.btn_send)}</button></div>`,
  async (f) => {
    const evidence = String(f.get('evidence') || '').trim();
    const file = f.get('file');
    if (evidence.length < MIN_EVIDENCE) throw new Error(V.err_evidence);
    if (!(file && file.size)) throw new Error(V.err_file);
    if (file.size > MAX_FILE) throw new Error(V.err_size);
    const payload = { name: file.name, type: file.type, data: await readFile(file) };
    const r = await api('POST', `/api/persons/${enc(id)}/claims`, { evidence, file: payload });
    pdrop(id); toast(fmt(V.person_toast, { date: DATE_VN(r.notice_until) }));
    deps.render();
  });
  const ev = d.querySelector('textarea[name=evidence]'); const file = d.querySelector('input[name=file]');
  const tick = (k, ok) => { const li = d.querySelector(`[data-checks] [data-k="${k}"]`); if (li) { li.dataset.done = ok ? '1' : ''; li.querySelector('[data-tick]').textContent = ok ? V.tick_done : V.tick_todo; } };
  const upd = () => {
    const n = ev.value.trim().length;
    tick('evidence', n >= MIN_EVIDENCE);
    d.querySelector('[data-count]').textContent = evidenceCount(n);
    tick('file', !!(file.files && file.files[0] && file.files[0].size > 0 && file.files[0].size <= MAX_FILE));
  };
  d.querySelector('form').addEventListener('input', upd);
  d.querySelector('form').addEventListener('change', upd);
  upd();
}

// The profile row: "Người quản lý hồ sơ: <names>" (guests: the count), an open claim's notice, the viewer's own claim
// and, for a manager, the review button with the pending count. Empty when there is nothing to say.
export async function decorateProfile(slot, { id, name }) {
  let st;
  try { st = await personState(id); } catch { return; }
  const lines = []; const acts = [];
  if (st.managers) lines.push(`<p class="cl-line">${esc(fmt(V.person_mgr_row, { names: st.managers.map((m) => m.name).join(', ') }))}</p>`);
  else if (st.managers_count) lines.push(`<p class="cl-line">${esc(V.person_mgr_guest)}</p>`);
  if (st.managed_by_me) {
    lines.push(`<p class="cl-line">${esc(V.person_mgr_me)}</p>`);
    if (st.pending_suggestions) {
      lines.push(`<p class="sub">${esc(fmt(V.person_pending, { n: st.pending_suggestions }))}</p>`);
      acts.push(`<button type="button" class="btn ter sm" data-pclaim-review="${esc(id)}" data-name="${esc(name)}">${esc(V.btn_review)}</button>`);
    }
  }
  if (st.open && st.open.status === 'notice') lines.push(`<p class="sub">${esc(fmt(V.person_notice_open, { date: DATE_VN(st.open.notice_until) }))}</p>`);
  if (st.my_claim && st.my_claim.status === 'notice') lines.push(`<p class="sub">${esc(fmt(V.my_claim_notice, { date: DATE_VN(st.my_claim.notice_until) }))}</p>`);
  slot.innerHTML = lines.length || acts.length ? `<div class="claim-prof">${lines.join('')}${acts.length ? `<div class="cl-acts">${acts.join('')}</div>` : ''}</div>` : '';
}

// The manager's review of one person's pending suggestions: approve (the proposed values) or reject, one at a time.
// Only this person's field and event suggestions come here (the server refuses the rest).
export async function openManagerReview(id, name) {
  const j = await api('GET', `/api/persons/${enc(id)}/suggestions`);
  const items = j.items || [];
  const body = items.length ? items.map((it) => {
    const what = it.ev_label ? esc(it.ev_label) : esc(fmt(V.review_fields, { list: it.changes.map((c) => deps.fieldLabel(c.field)).join(', ') }));
    const who = esc(fmt(V.review_from, { name: it.by_name || '' }));
    return `<li class="cl-obj" data-sug="${it.id}"><p><b>${what}</b></p><p class="sub">${who}${it.note ? ` · ${esc(it.note)}` : ''}</p>
      <div class="cl-acts"><button type="button" class="btn sm" data-review-approve="${it.id}">${esc(V.review_approve)}</button>
      <button type="button" class="btn gh sm" data-review-reject="${it.id}">${esc(V.review_reject)}</button></div></li>`;
  }).join('') : `<p class="sub">${esc(V.review_empty)}</p>`;
  const d = deps.dialog(`<h2>${esc(fmt(V.review_title, { name }))}</h2><ul class="cl-list" data-review>${body}</ul>
    <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.btn_close)}</button></div>`, async () => {});
  d.addEventListener('click', async (ev) => {
    const ap = ev.target.closest('[data-review-approve]'); const rj = ev.target.closest('[data-review-reject]');
    if (!ap && !rj) return;
    const sid = Number((ap || rj).dataset.reviewApprove || (ap || rj).dataset.reviewReject);
    const it = items.find((x) => x.id === sid); if (!it) return;
    try {
      if (ap) {
        const fields = it.ev_label ? {} : Object.fromEntries(it.changes.map((c) => [c.field, 'proposed']));
        await api('POST', `/api/suggestions/${sid}/approve`, { fields });
        toast(V.review_done);
      } else {
        await api('POST', `/api/suggestions/${sid}/reject`, { reason: '' });
        toast(V.review_rejected);
      }
      pdrop(id); d.querySelector(`[data-sug="${sid}"]`)?.remove();
      deps.render();
    } catch (e) { toast(e.message); }
  });
}

// Delegated clicks for the banner, the status sheet, the votes and the moderation screen (one listener for the app).
let wired = false;
export function wire() {
  if (wired) return; wired = true;
  document.addEventListener('click', async (ev) => {
    const rd = ev.target.closest('[data-notices-read]');
    if (rd) {
      rd.disabled = true;
      const ids = rd.dataset.noticesRead.split(',').filter(Boolean);
      return api('POST', '/api/notices/read', { ids }).then(() => rd.closest('[data-notices]')?.remove()).catch(() => { rd.disabled = false; });
    }
    const open = ev.target.closest('[data-claim-open]');
    if (open) return openClaimSheet(open.dataset.fam);
    const join = ev.target.closest('[data-join-open]');
    if (join) return openJoinSheet(join.dataset.fam);
    const view = ev.target.closest('[data-claim-view]');
    if (view) return openClaimStatus(view.dataset.claimView, view.dataset.fam).catch((e) => toast(e.message));
    const objOpen = ev.target.closest('[data-object-open]');
    if (objOpen) return openObjectionSheet(objOpen.dataset.objectOpen, objOpen.dataset.fam, objOpen.dataset.name);
    const vote = ev.target.closest('[data-vote]');
    if (vote) {
      try {
        await api('POST', `/api/claims/${Number(vote.dataset.claim)}/vote`, { choice: vote.dataset.vote });
        toast(V.toast_voted); drop(vote.dataset.fam);
        openClaimStatus(vote.dataset.claim, vote.dataset.fam).catch(() => {});
      } catch (e) { toast(e.message); }
      return;
    }
    const pr = ev.target.closest('[data-pclaim-review]');
    if (pr) return openManagerReview(pr.dataset.pclaimReview, pr.dataset.name).catch((e) => toast(e.message));
    const wd = ev.target.closest('[data-claim-withdraw]');
    if (wd) {
      try { await api('POST', `/api/claims/${Number(wd.dataset.claimWithdraw)}/withdraw`, {}); drop(wd.dataset.fam); toast(V.toast_withdrawn); deps.render(); }
      catch (e) { toast(e.message); }
    }
  });
}

// ---- moderation screen (#nhan-quan-ly): remove a claim for an illegal or privacy violation; nobody approves or rejects ----
const claimCard = (c) => `<article class="cl-card" data-claim="${c.id}">
  <h3 class="cl-h">${esc(c.family_name)}</h3>
  <p class="sub">${esc(STATE_TXT[c.tree_state] || '')}${c.abandoned ? ` · ${esc(V.mod_abandoned)}` : ''}</p>
  <p><b>${esc(c.claimant_name || c.claimant_email)}</b> <span class="sub">${esc(c.claimant_email)}</span>${c.relation ? ` <span class="sub">· ${esc(RELATIONS.find(([v]) => v === c.relation)?.[1] || c.relation)}</span>` : ''}</p>
  <p class="sub">${esc(fmt(V.mod_created, { date: DATE_VN(c.created_ms) }))} · ${esc(STATUS_TXT[c.status] || c.status)}${c.status === 'notice' ? ` · ${esc(fmt(V.notice_until, { date: DATE_VN(c.until) }))}` : ''}</p>
  ${c.evidence ? `<p class="cl-ev">${esc(c.evidence)}</p>` : ''}
  ${c.file ? `<p><a href="/api/app/claims/${c.id}/file">${esc(fmt(V.file_link, { name: c.file.name }))}</a></p>` : ''}
  ${c.status !== 'removed' && c.status !== 'withdrawn' ? `<div class="cl-acts">${dangerButton(V.btn_remove, `data-mod-remove="${c.id}"`, { size: 'sm' })}</div>` : ''}
</article>`;
const linkCard = (l) => `<article class="cl-card" data-link="${l.id}">
  <p><b>${esc(l.from_person)}</b> <span class="sub">${esc(l.from_family)}</span> → <b>${esc(l.to_person)}</b> <span class="sub">${esc(l.to_family)}</span></p>
  <p class="sub">${esc(fmt(V.mod_link_sent, { date: DATE_VN(Date.parse(l.created_at)) }))}${l.reason ? ` · ${esc(l.reason)}` : ''}</p>
  <div class="cl-acts"><button type="button" class="btn sm" data-link-accept="${l.id}">${esc(V.btn_link_accept)}</button><button type="button" class="btn gh sm" data-link-reject="${l.id}">${esc(V.btn_link_reject)}</button></div>
</article>`;

export async function reviewPage(main) {
  let j;
  try { j = await api('GET', '/api/app/claims'); }
  catch (e) { main.innerHTML = `<h1>${esc(V.mod_title)}</h1><p class="sub">${esc(e.message)}</p>`; return; }
  const open = j.claims.filter((c) => c.status !== 'removed' && c.status !== 'withdrawn' && c.status !== 'rejected'); const done = j.claims.filter((c) => !open.includes(c));
  main.innerHTML = `<h1>${esc(V.mod_title)}</h1>
    <p class="sub">${esc(V.mod_intro)}</p>
    <h2 class="mg-h">${esc(V.mod_open)}</h2>${open.length ? open.map(claimCard).join('') : `<p class="sub">${esc(V.mod_none)}</p>`}
    <h2 class="mg-h">${esc(V.mod_links)}</h2>${j.links.length ? j.links.map(linkCard).join('') : `<p class="sub">${esc(V.mod_links_none)}</p>`}
    <h2 class="mg-h">${esc(V.mod_done)}</h2>${done.length ? done.map(claimCard).join('') : `<p class="sub">${esc(V.mod_done_none)}</p>`}`;
  if (!main.dataset.claimBound) {
    main.dataset.claimBound = '1';
    main.addEventListener('click', (ev) => reviewClick(ev));
  }
}
async function reviewClick(ev) {
  const rm = ev.target.closest('[data-mod-remove]');
  const la = ev.target.closest('[data-link-accept]'); const lr = ev.target.closest('[data-link-reject]');
  try {
    if (rm) {
      const id = Number(rm.dataset.modRemove);
      deps.dialog(`<h2>${esc(V.remove_title)}</h2><p class="sub">${esc(V.remove_intro)}</p>
        <label class="fld">${esc(V.remove_reason)}<select name="reason" required><option value="illegal">${esc(V.remove_illegal)}</option><option value="privacy">${esc(V.remove_privacy)}</option></select></label>
        <label class="fld">${esc(V.remove_note)}<textarea name="note" rows="3" maxlength="300"></textarea></label>
        <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.cancel)}</button><button class="btn">${esc(V.btn_continue)}</button></div>`,
      async (f) => {
        const reason = String(f.get('reason') || ''); const note = String(f.get('note') || '');
        confirmDanger({ title: V.remove_confirm_title, lose: V.remove_confirm_lose, confirm: V.btn_remove_send,
          onConfirm: async () => {
            try { await api('POST', `/api/app/claims/${id}/remove`, { reason, note }); toast(V.toast_removed); deps.render(); }
            catch (e) { toast(e.message); }
          } });
      });
      return;
    }
    if (la) { await api('POST', `/api/links/${Number(la.dataset.linkAccept)}/accept`, {}); toast(V.toast_link_accepted); deps.render(); return; }
    if (lr) { await api('POST', `/api/links/${Number(lr.dataset.linkReject)}/reject`, {}); toast(V.toast_link_rejected); deps.render(); return; }
  } catch (e) { toast(e.message); }
}
