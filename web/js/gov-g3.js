// Governance G3 in the browser: "Đã xác minh" (the badge on the profile, the vote sheet from the profile ⋯), the lock notice
// on a profile whose field is locked, the "Thảo luận" tab (threads, comments, edit and withdraw, a manager's hide with a
// reason, invite up to two mediators) and the mediator opt-in on Cài đặt. Server: server/gov-g3.js. Copy: gov-vi.js (G3 keys).
import { GOV_VI as V } from './gov-vi.js';
import { sheet, KEEP, toast, fmtDate } from './ui.js';
import { dangerButton, confirmDanger } from './danger.js';
import { retryOn428 } from './pledge.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const fmt = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => (o[k] ?? ''));
const FIELD_LABEL = { note: 'Ghi chú', birth_place: 'Nơi sinh', birth_date: 'Ngày sinh', died: 'Ngày mất', name: 'Họ tên', occupation: 'Nghề', residence: 'Nơi ở' };
const fieldName = (k) => FIELD_LABEL[k] || k;

// One JSON call to this family's API; throws with the server's message.
async function api(method, path, body, fam) {
  const r = await retryOn428(() => fetch(`${path}${path.includes('?') ? '&' : '?'}family=${enc(fam)}`, { method, cache: 'no-store',
    headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Không thực hiện được.'); e.status = r.status; throw e; }
  return j;
}

// The profile's status (verified, locks, the open vote, the threads). Read once per open; the slots are filled from it.
const state = new Map(); // fam|id -> status
export async function loadGov(fam, id) {
  try { const s = await api('GET', `/api/persons/${enc(id)}/gov`, null, fam); state.set(`${fam}|${id}`, s); return s; }
  catch { return state.get(`${fam}|${id}`) || null; }
}
export const isVerified = (fam, id) => !!state.get(`${fam}|${id}`)?.verified;

// ---- the profile header: the badge and the lock notices (slot: [data-g3-status] in the profile)
const lockHtml = (l) => `<div class="ntc warn g3-lock" role="note"><b>${esc(fmt(V.lock_title, { field: fieldName(l.field) }))}</b>`
  + `<span class="sub">${esc(V.lock_body)}</span> <button type="button" class="btn ter sm" data-g3-open-thread="lock:${esc(l.field)}">${esc(V.lock_open)}</button></div>`;
export async function decorateProfile(main, fam, id, { onThread } = {}) {
  const slot = main.querySelector('[data-g3-status]'); if (!slot) return;
  const s = await loadGov(fam, id);
  if (!slot.isConnected || !s) return;
  slot.innerHTML = `${s.verified ? `<p class="g3-badge-row"><span class="g3-badge" data-g3-badge title="${esc(V.verified_badge)}">✓ ${esc(V.verified_badge)}</span></p>` : ''}`
    + (s.locks || []).map(lockHtml).join('');
  slot.querySelectorAll('[data-g3-open-thread]').forEach((b) => b.addEventListener('click', () => onThread?.()));
}

// ---- the vote sheet (profile ⋯ "Xác minh hồ sơ"): status, the open vote, a proposal (grant needs a goc source)
const countsLine = (m) => fmt(V.verify_count, { y: m.yes, n: m.no });
const kindOpen = (m) => (m.kind === 'grant' ? V.verify_open_grant : V.verify_open_remove);
function sheetBody(s, name) {
  const m = s.motion;
  const status = `<p class="${s.verified ? 'g3-on' : 'sub'}">${esc(s.verified ? V.verify_on : V.verify_off)}</p>`;
  let action = '';
  if (!s.member) action = `<p class="sub">${esc(s.signed_in ? V.verify_members_only : V.verify_login)}</p>`;
  else if (m) {
    const mine = m.my_vote ? fmt(V.verify_mine, { c: m.my_vote === 'grant' ? V.verify_mine_yes : V.verify_mine_no }) : '';
    action = `<div class="g3-vote"><p><strong>${esc(kindOpen(m))}</strong></p><p class="sub">${esc(countsLine(m))} · ${esc(fmt(V.verify_ends, { date: fmtDate(new Date(m.vote_until)) }))}</p>`
      + `<div class="row"><button type="button" class="btn${m.my_vote === 'grant' ? '' : ' ter'}" data-g3-vote="yes" data-id="${m.id}">${esc(V.verify_vote_yes)}</button>`
      + `<button type="button" class="btn${m.my_vote === 'reject' ? '' : ' ter'}" data-g3-vote="no" data-id="${m.id}">${esc(V.verify_vote_no)}</button></div>`
      + `${mine ? `<p class="sub">${esc(mine)}</p>` : ''}</div>`;
  } else {
    const kind = s.verified ? 'remove' : 'grant';
    const label = s.verified ? V.verify_propose_remove : V.verify_propose;
    const blocked = !s.verified && !s.has_goc;
    action = `<div class="row"><button type="button" class="btn" data-g3-propose="${kind}" ${blocked ? 'disabled' : ''}>${esc(label)}</button></div>`
      + (blocked ? `<p class="sub">${esc(V.verify_need_goc)}</p>` : '');
  }
  return `<h2>${esc(V.verify_title)}: ${esc(name || '')}</h2><p class="sub">${esc(V.verify_lead)}</p>${status}${action}`;
}
export async function openVerify(fam, id, name, { onChange, onThread } = {}) {
  let s;
  try { s = await loadGov(fam, id); if (!s) throw new Error('Không mở được.'); } catch (e) { toast(e.message); return null; }
  const d = sheet(`<div class="g3-sheet">${sheetBody(s, name)}</div><div class="row end"><button type="button" class="btn ter" data-cancel>Đóng</button>`
    + `${s.member ? `<button type="button" class="btn ter" data-g3-go-thread>${esc(V.thread_tab)}</button>` : ''}</div>`, KEEP, { cls: 'g3' });
  const repaint = async () => {
    const fresh = await loadGov(fam, id); if (!fresh) return;
    d.querySelector('.g3-sheet').innerHTML = sheetBody(fresh, name); onChange?.();
  };
  d.addEventListener('click', async (e) => {
    const v = e.target.closest('[data-g3-vote]'); const p = e.target.closest('[data-g3-propose]'); const go = e.target.closest('[data-g3-go-thread]');
    try {
      if (go) { d.close(); d.remove(); onThread?.(); return; }
      if (v) { await api('POST', `/api/gov/verify-motions/${enc(v.dataset.id)}/vote`, { choice: v.dataset.g3Vote }, fam); toast(V.verify_voted); await repaint(); }
      if (p) { await api('POST', `/api/persons/${enc(id)}/verify-motion`, { kind: p.dataset.g3Propose }, fam); toast(V.verify_proposed); await repaint(); }
    } catch (err) { toast(err.message); }
  });
  return d;
}

// ---- the "Thảo luận" tab: the threads of this profile; one thread opened inline
const threadList = (items) => (items.length ? `<ul class="g3-threads">${items.map((t) => `<li><button type="button" class="btn ter" data-g3-thread-id="${t.id}">`
  + `${esc(t.title)}${t.auto ? ' · tự mở' : ''} <span class="sub">(${t.count})</span></button></li>`).join('')}</ul>` : `<p class="sub">${esc(V.thread_none)}</p>`);
function commentHtml(c, can) {
  const meta = `<span class="sub">${esc(c.name)}${c.mediator ? ` <span class="g3-med">${esc(V.thread_mediator)}</span>` : ''}${c.edited ? ` · ${esc(V.thread_edited)}` : ''}</span>`;
  let text;
  if (c.hidden) text = `<p class="g3-hidden sub">${esc(fmt(V.thread_hidden, { reason: c.hidden_reason || '' }))}</p>`;
  else if (c.withdrawn) text = `<p class="sub">${esc(V.thread_withdrawn)}</p>`;
  else text = `<p class="g3-body">${esc(c.body)}</p>`;
  const acts = [];
  if (c.can_edit) acts.push(`<button type="button" class="btn ter sm" data-g3-edit="${c.id}">${esc(V.thread_edit)}</button>`, dangerButton(V.thread_withdraw, `data-g3-withdraw="${c.id}"`, { size: 'sm' }));
  if (can && !c.hidden && !c.withdrawn) acts.push(dangerButton(V.hide_btn, `data-g3-hide="${c.id}"`, { size: 'sm' }));
  return `<li class="g3-c${c.hidden ? ' hid' : ''}">${meta}${text}${acts.length ? `<div class="row">${acts.join('')}</div>` : ''}</li>`;
}
function threadHtml(t, can) {
  const meds = t.mediators.length ? fmt(V.thread_mediators, { names: t.mediators.map((m) => m.name || m.email).join(', ') }) : V.thread_mediators_none;
  return `<div class="g3-thread" data-g3-tid="${t.thread.id}"><p><button type="button" class="btn ter sm" data-g3-back>← ${esc(V.thread_back)}</button></p>`
    + `<h3>${esc(t.thread.title)}</h3><p class="sub g3-meds">${esc(meds)} · ${esc(V.thread_mediator_note)}</p>`
    + `${t.can_invite ? `<p><button type="button" class="btn ter sm" data-g3-invite>${esc(V.thread_invite)}</button></p>` : ''}`
    + `<ul class="g3-comments">${t.comments.length ? t.comments.map((c) => commentHtml(c, t.can_hide)).join('') : `<li class="sub">${esc(V.thread_empty)}</li>`}</ul>`
    + `${t.can_comment ? `<form class="g3-compose" data-g3-compose><label class="fld"><span class="vh">${esc(V.thread_ph)}</span><textarea name="body" rows="3" maxlength="2000" placeholder="${esc(V.thread_ph)}"></textarea></label>`
      + `<div class="row end"><button type="submit" class="btn">${esc(V.thread_send)}</button></div></form>` : `<p class="sub">${esc(V.thread_only_members)}</p>`}</div>`;
}
export const threadSectionHtml = () => `<section class="g3-sec" aria-labelledby="g3-thread-h"><h2 id="g3-thread-h">${esc(V.thread_tab)}</h2><div data-g3-thread></div></section>`;
export async function mountThreadTab(main, fam, id, { onChange } = {}) {
  const slot = main.querySelector('[data-g3-thread]'); if (!slot) return;
  const paintList = async () => {
    const s = await loadGov(fam, id);
    if (!slot.isConnected) return;
    if (!s || !s.member) {
      // a claimant or an objector takes part in the claim's thread without being a member (the server lists theirs)
      const mine = s?.claim_threads || [];
      slot.innerHTML = mine.length ? `<p class="sub">${esc(V.thread_claim_lead)}</p>${threadList(mine)}<div class="g3-box"></div>` : `<p class="sub">${esc(V.thread_login)}</p>`;
      return;
    }
    slot.innerHTML = `<p class="sub">${esc(V.thread_lead)}</p><div class="row"><button type="button" class="btn ter" data-g3-new-profile>${esc(V.thread_open_profile)}</button></div>${threadList(s.threads || [])}<div class="g3-box"></div>`;
  };
  const openThread = async (tid) => {
    const box = slot.querySelector('.g3-box') || slot;
    try { const t = await api('GET', `/api/threads/${enc(tid)}`, null, fam); box.innerHTML = threadHtml(t, t.can_hide); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
  const refresh = async (tid) => { await openThread(tid); onChange?.(); };
  await paintList();
  // A link from the review queue opens its thread: the profile page with ?thread=sug:<id> (the thread is got or made here)
  const want = new URLSearchParams((location.hash.split('?')[1] || '')).get('thread') || '';
  if (/^(sug|claim|verify):\d{1,12}$/.test(want)) {
    try {
      const r = await api('POST', `/api/persons/${enc(id)}/threads`, { key: want }, fam);
      await openThread(r.id); slot.dataset.open = String(r.id); slot.scrollIntoView?.({ block: 'start' });
    } catch (e) { toast(e.message); }
  }
  slot.addEventListener('click', async (e) => {
    const open = e.target.closest('[data-g3-thread-id]'); const back = e.target.closest('[data-g3-back]');
    const newP = e.target.closest('[data-g3-new-profile]'); const tidEl = e.target.closest('[data-g3-tid]');
    try {
      if (open) { await openThread(Number(open.dataset.g3ThreadId)); slot.dataset.open = open.dataset.g3ThreadId; }
      if (newP) { const r = await api('POST', `/api/persons/${enc(id)}/threads`, { key: 'profile' }, fam); await openThread(r.id); slot.dataset.open = String(r.id); }
      if (back) { slot.dataset.open = ''; await paintList(); }
      const tid = Number(tidEl?.dataset.g3Tid || slot.dataset.open || 0);
      if (!tid) return;
      const inv = e.target.closest('[data-g3-invite]');
      if (inv) return inviteSheet(fam, tid, () => refresh(tid));
      const hide = e.target.closest('[data-g3-hide]');
      if (hide) return confirmDanger({ title: V.hide_title, lose: V.hide_lose, confirm: V.hide_confirm, reason: V.hide_reason,
        onConfirm: async ({ reason }) => { await api('POST', `/api/comments/${enc(hide.dataset.g3Hide)}/hide`, { reason }, fam); toast(V.hide_done); await refresh(tid); } });
      const wd = e.target.closest('[data-g3-withdraw]');
      if (wd) return confirmDanger({ title: V.withdraw_title, lose: V.withdraw_lose, confirm: V.thread_withdraw,
        onConfirm: async () => { await api('POST', `/api/comments/${enc(wd.dataset.g3Withdraw)}/withdraw`, {}, fam); toast(V.thread_withdrawn_done); await refresh(tid); } });
      const ed = e.target.closest('[data-g3-edit]');
      if (ed) return editSheet(fam, ed.dataset.g3Edit, ed.closest('.g3-c')?.querySelector('.g3-body')?.textContent || '', () => refresh(tid));
    } catch (err) { toast(err.message); }
  });
  slot.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-g3-compose]'); if (!form) return;
    e.preventDefault();
    const tid = Number(form.closest('[data-g3-tid]')?.dataset.g3Tid || 0); const ta = form.querySelector('textarea');
    try { await api('POST', `/api/threads/${enc(tid)}/comments`, { body: ta.value }, fam); toast(V.thread_sent); await refresh(tid); }
    catch (err) { toast(err.status === 429 ? V.thread_rate : err.message); }
  });
}
function editSheet(fam, cid, text, done) {
  sheet(`<h2>${esc(V.thread_edit_title)}</h2><label class="fld"><span class="vh">${esc(V.thread_ph)}</span><textarea name="body" rows="4" maxlength="2000">${esc(text)}</textarea></label>`
    + `<div class="row end"><button type="button" class="btn ter" data-cancel>Đóng</button><button type="submit" class="btn">${esc(V.thread_send)}</button></div>`,
  async (fd) => { await api('PATCH', `/api/comments/${enc(cid)}`, { body: String(fd.get('body') || '') }, fam); toast(V.thread_saved); await done?.(); return undefined; });
}
async function inviteSheet(fam, tid, done) {
  let items = [];
  try { items = (await api('GET', '/api/mediators', null, fam)).items; } catch (e) { toast(e.message); return; }
  const rows = items.length ? items.map((m) => `<label class="radio"><input type="checkbox" name="med" value="${esc(m.email)}"> ${esc(m.name)}</label>`).join('') : `<p class="sub">${esc(V.thread_invite_none)}</p>`;
  const d = sheet(`<h2>${esc(V.thread_invite_title)}</h2><p class="sub">${esc(V.thread_invite_lead)}</p><div class="g3-pick">${rows}</div>`
    + `<div class="row end"><button type="button" class="btn ter" data-cancel>Đóng</button><button type="submit" class="btn">${esc(V.thread_invite_send)}</button></div>`,
  async (fd, dlg) => {
    const picked = fd.getAll('med');
    if (picked.length > 2) throw new Error('Chọn tối đa 2 hòa giải viên.');
    await api('POST', `/api/threads/${enc(tid)}/mediators`, { emails: picked }, fam);
    toast(V.thread_invited); dlg.close(); dlg.remove(); await done?.(); return undefined;
  });
  return d;
}

// ---- Cài đặt: the mediator opt-in (signed-in people; the list is shown to signed-in people only)
export const mediatorHtml = () => `<label class="radio"><input type="checkbox" id="g3-med" disabled> ${esc(V.med_toggle)}</label><p class="sub">${esc(V.med_hint)}</p><p class="sub" id="g3-meds" aria-live="polite"></p>`;
export async function wireMediator(root) {
  const box = root.querySelector('#g3-med'); const note = root.querySelector('#g3-meds'); if (!box) return;
  try {
    const j = await (await fetch('/api/me/mediator', { cache: 'no-store' })).json();
    if (!j.signed_in) { note.textContent = V.med_need_login; return; }
    box.checked = !!j.on; box.disabled = false;
  } catch { note.textContent = V.med_need_login; return; }
  box.onchange = async () => {
    box.disabled = true;
    try {
      const r = await fetch('/api/me/mediator', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: box.checked }) });
      if (!r.ok) throw new Error(String(r.status));
      note.textContent = V.med_saved;
    } catch { box.checked = !box.checked; note.textContent = V.med_need_login; }
    box.disabled = false;
  };
}
