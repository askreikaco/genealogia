// Governance G2 in the browser: the trusted list (profile ⋯ "Người tin cậy", a sheet), the reputation line on
// "Góp ý của tôi" (the person's own number only), the managers' suggestion and thresholds on the members page, and the
// curator vote page ("Người hiệu đính"). Server: server/gov-g2.js. Copy: gov-vi.js (G2 keys, from vi.json).
import { GOV_VI as V } from './gov-vi.js';
import { sheet, KEEP, toast, fmtDate, calmRow, tag } from './ui.js';
import { choiceRow } from './choice.js';
import { voteCardHtml, doneRowHtml } from './vote-card.js';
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

// ---- the curator vote page ("Người hiệu đính"): the curators (rows), the open motions (the shared vote card, vote-card.js),
// the finished motions (dense rows, six at most), and one primary "Đề nghị" that opens the proposal sheet.
const RULE_TXT = { vote_reject: 'cur_rule_vote_reject', vote_tie: 'cur_rule_vote_tie', vote_no_quorum: 'cur_rule_vote_no_quorum', target_changed: 'cur_rule_target_changed' };
const motionTitle = (m) => fmt(m.kind === 'grant' ? V.cur_grant_for : V.cur_remove_for, { name: m.name || m.email });
const passedWord = (m) => m.status === 'granted';
function motionCard(m, mine) {
  const voting = m.status === 'voting' && m.email !== mine;
  const choices = voting ? choiceRow({ label: V.cur_open, cls: 'vc-row-2', items: [
    { word: V.cur_yes, icon: 'check', tone: 'yes', on: m.my_vote === 'grant', attrs: `data-g2-vote="${m.id}" data-choice="grant"` },
    { word: V.cur_no, icon: 'x', tone: 'no', on: m.my_vote === 'reject', attrs: `data-g2-vote="${m.id}" data-choice="reject"` }] }) : '';
  const meta = [fmt(V.cur_count, { y: m.yes, n: m.no }), m.vote_until && m.status === 'voting' ? fmt(V.cur_ends, { date: fmtDate(m.vote_until) }) : ''];
  const note = m.my_vote ? `<p class="sub">${esc(fmt(V.cur_mine, { c: m.my_vote === 'grant' ? V.cur_mine_yes : V.cur_mine_no }))}</p>` : '';
  return voteCardHtml({ id: m.id, attr: 'data-motion', label: `Biểu quyết: ${motionTitle(m)}`, title: motionTitle(m), meta,
    rule: `${fmt(V.cur_by, { name: m.proposed_by || '' })} · ${V.cur_rule_line}`, choices, note });
}
function resultRow(m) {
  const won = passedWord(m);
  const head = won ? (m.kind === 'grant' ? V.cur_granted : V.cur_removed) : V.cur_rejected;
  const why = !won && RULE_TXT[m.rule] ? ` (${V[RULE_TXT[m.rule]]})` : "";
  return doneRowHtml({ id: m.id, attr: "data-motion", title: motionTitle(m), when: m.decided_at ? fmtDate(m.decided_at) : "",
    tagHtml: tag(won ? "Đã thông qua" : "Không thông qua", { tone: won ? "green" : "gray", sm: true }), body: `<p class="sub">${esc(head + why)}</p>` });
}
function proposeSheet(box, fam) {
  const d = sheet(`<h2>${esc(V.cur_propose_h)}</h2>
      <label class="fld">${esc(V.cur_propose_ph)}<input name="email" type="email" required maxlength="200"></label>
      <label class="fld"><select name="kind"><option value="grant">${esc(V.cur_propose_grant)}</option><option value="remove">${esc(V.cur_propose_remove)}</option></select></label>
      <div class="row end"><button type="button" class="btn ter" data-cancel>Hủy</button><button type="submit" class="btn">${esc(V.cur_send)}</button></div>`,
  async (fd) => {
    await api('POST', '/api/gov/motions', { email: String(fd.get('email') || '').trim(), kind: String(fd.get('kind') || 'grant') }, fam);
    toast(V.cur_proposed);
  }, { cls: 'g2prop', after: () => paintCurators(box, fam) });
  d.id = 'g2prop';
  return d;
}
async function paintCurators(box, fam) {
  let j;
  try { j = await api('GET', '/api/gov/curators', null, fam); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const open = j.motions.filter((m) => m.status === 'voting');
  const done = j.motions.filter((m) => m.status !== 'voting').slice(0, 6);
  const curRows = j.curators.length
    ? `<div class="mg-g">${j.curators.map((c) => calmRow({ dense: true, trailing: 'none', title: c.name, subtitle: esc(c.email) })).join('')}</div>`
    : `<p class="sub">${esc(V.cur_none)}</p>`;
  box.innerHTML = `<div class="mg-row"><h2 class="mg-h">${esc(V.cur_curators)} · ${j.curators.length}</h2>${j.can_propose ? `<button type="button" class="btn" data-g2-propose>Đề nghị</button>` : ''}</div>${curRows}
    <h2 class="mg-h">Đang biểu quyết · ${open.length}</h2>${open.map((m) => motionCard(m, j.my_email)).join('') || `<p class="sub">${esc(V.cur_none_open)}</p>`}
    <h2 class="mg-h">Đã kết thúc · ${done.length}</h2>${done.length ? `<div class="vdone-list">${done.map(resultRow).join('')}</div>` : ''}`;
  return j;
}
export async function curatorPage(main, { fam }) {
  main.innerHTML = `<p class="sub">${esc(V.cur_lead)}</p><div id="g2cur"><p class="sub pad">Đang tải…</p></div>`;
  const box = main.querySelector('#g2cur');
  await paintCurators(box, fam).catch(() => {});
  if (!box.innerHTML) return;
  box.addEventListener('click', async (e) => {
    if (e.target.closest('[data-g2-propose]')) { proposeSheet(box, fam); return; }
    const b = e.target.closest('[data-g2-vote]'); if (!b) return;
    try { await api('POST', `/api/gov/motions/${enc(b.dataset.g2Vote)}/vote`, { choice: b.dataset.choice }, fam); toast(V.cur_voted); await paintCurators(box, fam); }
    catch (err) { toast(err.message); }
  });
}
