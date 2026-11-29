// Governance G2 in the browser: the trusted list (profile ⋯ "Người tin cậy", a sheet), the reputation line on
// "Góp ý của tôi" (the person's own number only), the managers' suggestion and thresholds on the members page, and the
// curator vote page ("Người hiệu đính"). Server: server/gov-g2.js. Copy: gov-vi.js (G2 keys, from vi.json).
import { GOV_VI as V } from './gov-vi.js';
import { sheet, KEEP, toast, fmtDate } from './ui.js';
import { retryOn428 } from './pledge.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const fmt = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => (o[k] ?? ''));

// One JSON call to this family's API; throws with the server's message.
async function api(method, path, body, fam) {
  const r = await retryOn428(() => fetch(`${path}${path.includes('?') ? '&' : '?'}family=${enc(fam)}`, { method, cache: 'no-store',
    headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không thực hiện được.');
  return j;
}

// ---- the trusted list: a sheet from the profile ⋯ (managers and family owners, admins; the server checks)
const trustRows = (items) => (items.length ? items.map((i) => `<li class="li trust-row"><span class="grow">${esc(i.name || i.email)}<span class="sub">${esc(i.email)}</span></span>`
  + `<button type="button" class="btn ter sm" data-trust-rm="${esc(i.email)}">${esc(V.trust_remove)}</button></li>`).join('') : `<li class="sub">${esc(V.trust_empty)}</li>`);
export async function openTrusted(fam, personId, personName) {
  let items;
  try { items = (await api('GET', `/api/persons/${enc(personId)}/trusted`, null, fam)).items; } catch (e) { toast(e.message); return null; }
  const paint = (d) => { d.querySelector('#trustlist').innerHTML = trustRows(items); };
  const d = sheet(`<h2>${esc(V.trust_title)}: ${esc(personName || '')}</h2><p class="sub">${esc(V.trust_lead)}</p>
    <ul class="trust-list" id="trustlist"></ul>
    <label class="fld">${esc(V.trust_ph)}<input name="email" type="email" required maxlength="200" autocomplete="off"></label>
    <div class="row end"><button type="button" class="btn ter" data-cancel>Đóng</button><button type="submit" class="btn">${esc(V.trust_add)}</button></div>`,
  async (fd, dlg) => {
    await api('POST', `/api/persons/${enc(personId)}/trusted`, { email: String(fd.get('email') || '').trim(), on: true }, fam);
    items = (await api('GET', `/api/persons/${enc(personId)}/trusted`, null, fam)).items;
    paint(dlg); dlg.querySelector('input[name=email]').value = ''; toast(V.trust_saved); return KEEP;
  }, { cls: 'trust' });
  paint(d);
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-trust-rm]'); if (!b) return;
    try {
      await api('POST', `/api/persons/${enc(personId)}/trusted`, { email: b.dataset.trustRm, on: false }, fam);
      items = items.filter((i) => i.email !== b.dataset.trustRm); paint(d); toast(V.trust_saved);
    } catch (err) { toast(err.message); }
  });
  return d;
}

// ---- reputation: "Góp ý của tôi" shows the signed-in person's own number (the server answers only for the caller)
export async function repLineInto(box, fam) {
  if (!box || !fam) return;
  try {
    const j = await (await fetch(`/api/me/reputation?family=${enc(fam)}`, { cache: 'no-store' })).json();
    box.innerHTML = j.signed_in ? `<div class="g2-rep"><p class="g2-rep-n"><strong>${esc(fmt(V.rep_line, { n: j.score }))}</strong></p>`
      + `<p class="sub">${esc(fmt(V.rep_note, { a: j.accepted, r: j.rejected, d: j.days }))}</p><p class="sub">${esc(V.rep_hint)}</p></div>` : '';
  } catch { box.innerHTML = ''; }
}

// ---- managers' suggestion on the members page (a suggestion only; the manager decides)
export const editorSuggestRow = (m) => (m.editor_suggest ? `<p class="sub g2-sug">${esc(fmt(V.sug_editor, { name: m.name || m.email }))} · `
  + `<button type="button" class="btn ter sm" data-g2-promote="${esc(m.id)}" data-fam="${esc(m.fam)}">${esc(V.sug_editor_btn)}</button>`
  + ` <span class="sub">${esc(V.sug_editor_note)}</span></p>` : '');

// ---- thresholds (owners and admins): the editor suggestion and the curator proposal thresholds
export async function thresholdsInto(box, fam) {
  if (!box || !fam) return;
  let t; try { t = await api('GET', '/api/gov/settings', null, fam); } catch { box.innerHTML = ''; return; }
  box.innerHTML = `<section class="cd g2-thr"><h2>${esc(V.thr_title)}</h2><p class="sub">${esc(V.thr_lead)}</p>
    <form id="g2thr" class="form-stack"><div class="row">
      <label class="fld">${esc(V.thr_editor)}<input name="editor_at" type="number" min="1" max="1000" step="1" value="${esc(t.editor_at)}"></label>
      <label class="fld">${esc(V.thr_curator)}<input name="curator_at" type="number" min="1" max="1000" step="1" value="${esc(t.curator_at)}"></label></div>
      <p class="err" role="alert"></p>
      <div class="row end"><button type="submit" class="btn">${esc(V.thr_save)}</button></div></form></section>`;
  box.querySelector('form').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const err = f.querySelector('.err'); err.textContent = '';
    try {
      await api('POST', '/api/gov/settings', { editor_at: Number(f.editor_at.value), curator_at: Number(f.curator_at.value) }, fam);
      toast(V.thr_saved);
    } catch (x) { err.textContent = x.message; }
  };
}

// ---- the curator vote page ("Người hiệu đính"): the curators, the open votes (14 days), a proposal, the results
const RULE_TXT = { vote_reject: 'cur_rule_vote_reject', vote_tie: 'cur_rule_vote_tie', vote_no_quorum: 'cur_rule_vote_no_quorum', target_changed: 'cur_rule_target_changed' };
const motionTitle = (m) => fmt(m.kind === 'grant' ? V.cur_grant_for : V.cur_remove_for, { name: m.name || m.email });
function motionCard(m, mine) {
  const votes = m.status === 'voting' && m.email !== mine ? `<div class="row end g2-vote"><button type="button" class="btn sm" data-g2-vote="${m.id}" data-choice="grant">${esc(V.cur_yes)}</button>`
    + `<button type="button" class="btn ter sm" data-g2-vote="${m.id}" data-choice="reject">${esc(V.cur_no)}</button></div>` : '';
  return `<article class="cd g2-motion" data-motion="${m.id}"><h3>${esc(motionTitle(m))}</h3>
    <p class="sub">${esc(fmt(V.cur_by, { name: m.proposed_by || '' }))}</p>
    <p class="sub">${esc(fmt(V.cur_count, { y: m.yes, n: m.no }))}${m.vote_until ? ' · ' + esc(fmt(V.cur_ends, { date: fmtDate(m.vote_until) })) : ''}</p>
    ${m.my_vote ? `<p class="sub">${esc(fmt(V.cur_mine, { c: m.my_vote === 'grant' ? V.cur_mine_yes : V.cur_mine_no }))}</p>` : ''}${votes}</article>`;
}
function resultLine(m) {
  const won = m.status === 'granted';
  const head = won ? (m.kind === 'grant' ? V.cur_granted : V.cur_removed) : V.cur_rejected;
  const why = !won && RULE_TXT[m.rule] ? ` (${V[RULE_TXT[m.rule]]})` : '';
  return `<li class="li"><span class="grow">${esc(motionTitle(m))}</span><span class="sub">${esc(head + why)}</span></li>`;
}
async function paintCurators(box, fam) {
  let j;
  try { j = await api('GET', '/api/gov/curators', null, fam); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const open = j.motions.filter((m) => m.status === 'voting');
  const done = j.motions.filter((m) => m.status !== 'voting').slice(0, 6);
  box.innerHTML = `<section><h2>${esc(V.cur_curators)} (${j.curators.length})</h2>
      <ul class="g2-list">${j.curators.length ? j.curators.map((c) => `<li class="li">${esc(c.name)}</li>`).join('') : `<li class="sub">${esc(V.cur_none)}</li>`}</ul></section>
    <section><h2>${esc(V.cur_open)}</h2>${open.map((m) => motionCard(m, j.my_email)).join('') || `<p class="sub">${esc(V.cur_none_open)}</p>`}</section>
    ${j.can_propose ? `<details class="more-fold g2-prop"><summary>${esc(V.cur_propose_h)}</summary>
      <form id="g2prop" class="form-stack"><label class="fld">${esc(V.cur_propose_ph)}<input name="email" type="email" required maxlength="200"></label>
      <label class="fld"><select name="kind"><option value="grant">${esc(V.cur_propose_grant)}</option><option value="remove">${esc(V.cur_propose_remove)}</option></select></label>
      <div class="row end"><button type="submit" class="btn">${esc(V.cur_send)}</button></div></form></details>` : ''}
    ${done.length ? `<section><h2>${esc(V.cur_results)}</h2><ul class="g2-list">${done.map(resultLine).join('')}</ul></section>` : ''}`;
  return j;
}
export async function curatorPage(main, { fam }) {
  main.innerHTML = `<h1>${esc(V.cur_title)}</h1><p class="sub">${esc(V.cur_lead)}</p><div id="g2cur"><p class="sub pad">Đang tải…</p></div>`;
  const box = main.querySelector('#g2cur');
  await paintCurators(box, fam).catch(() => {});
  if (!box.innerHTML) return;
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-g2-vote]'); if (!b) return;
    try { await api('POST', `/api/gov/motions/${enc(b.dataset.g2Vote)}/vote`, { choice: b.dataset.choice }, fam); toast(V.cur_voted); await paintCurators(box, fam); }
    catch (err) { toast(err.message); }
  });
  box.addEventListener('submit', async (e) => {
    if (e.target.id !== 'g2prop') return; e.preventDefault();
    const f = e.target;
    try { await api('POST', '/api/gov/motions', { email: f.email.value.trim(), kind: f.kind.value }, fam); toast(V.cur_proposed); await paintCurators(box, fam); }
    catch (err) { toast(err.message); }
  });
}
