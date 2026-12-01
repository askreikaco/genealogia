// Lazy chunk of app.js (loaded on first use, see CHUNKS in app.js). Moved as is; it reads the app's shared helpers
// and state from app.js (live bindings).
import * as S from './store.js';
import { nameOf, isLabelOnly } from './hidden.js';
import { dangerButton, confirmDanger } from './danger.js';
import { rank, esc } from './model.js';
import { emptyState, ghostLink, cic, toolbar, ltags, fpanel, setUntag, deviceNote, toast, fmtTime, fmtDate, fieldDiff, frow, calmRow, calmAct, surnameTile, tag, section, card } from './ui.js';
import { searchPeople } from './fuzzy.js';
import * as INV from './invite.js';
import * as LK from './links.js';
import { personItem } from './person-item.js';
import * as PL from './places.js';
import * as MT from './match.js';
import * as DP from './dupes.js';
import { fedMineInto } from './fed-suggest.js';
import { GOV_VI as GOVV } from './gov-vi.js';
import * as GG2 from './gov-g2.js';
import { $, FL, JOIN, M, ROLE_DESC, ROLE_LBL, SUG, askSignOut, canAdminHere, chipOf, chrome, dialog, famPicker, famSelect, famsFor, famsHere, fold, goForm, gopyHref, hf, hubTabs, icon, main, multiHere, openAccountSheet, refreshSugCount, render, roleTag, route, rowHref, sugShow } from './app.js';

function gopyHead(tab) {
  if (!canAdminHere()) return '<h1>Góp ý</h1>';
  const t = (k, label) => `<a role="tab" class="ptab${tab === k ? ' on' : ''}" href="${gopyHref(k)}" aria-selected="${tab === k}"${tab === k ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<h1>Góp ý</h1><nav class="ptabs gopy-tabs" role="tablist" aria-label="Góp ý">${t('review', `Cần duyệt${SUG.sugCount ? ` (${SUG.sugCount})` : ''}`)}${t('mine', 'Của tôi')}</nav>`;
}
// The page with no tab: a reviewer lands on Cần duyệt when something waits, else on Của tôi (the address is rewritten).
export function gopy() {
  const tab = route().qs.get('tab');
  if (!tab) { gopyDefault(); return; } // async: the address gets its tab
  if (tab === 'review' && canAdminHere()) return review();
  if (tab !== 'mine') { location.replace(gopyHref('mine', route().qs.get('r') || '')); return; } // members, or a tab that does not exist
  return mine();
}
async function gopyDefault() {
  let n = 0;
  if (canAdminHere()) n = (await Promise.all(famsFor('review').map((f) => S.listSuggestions('pending', f).then((j) => j.counts?.pending || 0, () => 0)))).reduce((a, b) => a + b, 0);
  if (route().view === 'gop-y' && !route().qs.get('tab')) location.replace(gopyHref(n > 0 ? 'review' : 'mine'));
}
export function review(arg) {
  const st = review.st || (review.st = { status: 'pending', qRaw: '', q: '', fam: '' });
  const SL = [['pending', 'Chờ duyệt'], ['approved', 'Đã duyệt'], ['rejected', 'Từ chối']];
  const quick = `<select id="rst" aria-label="Trạng thái">${SL.map(([v, l]) => `<option value="${v}" ${st.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${multiHere() ? famSelect('rfam', st.fam, famsHere()) : ''}`;
  const tags = [st.status !== 'pending' && ['st', SL.find((x) => x[0] === st.status)[1]], st.fam && ['fam', 'Dòng họ: ' + S.familyLabel(st.fam)]].filter(Boolean);
  main.innerHTML = `${gopyHead('review')}${toolbar({ id: 'rq', ph: 'Tìm tên người hoặc nội dung góp ý', val: st.qRaw, active: (st.status !== 'pending' ? 1 : 0) + (st.fam ? 1 : 0), quick: quick })}
   ${ltags(tags)}
   <p class="sub lcount" id="rcount"></p>
   ${fpanel(`${multiHere() ? `<label>Dòng họ${famSelect('rfamp', st.fam, famsHere())}</label>` : ''}<fieldset class="fset"><legend>Trạng thái</legend>${SL.map(([v, l]) => `<label class="radio"><input type="radio" name="rs" value="${v}" ${st.status === v ? 'checked' : ''}> ${l}</label>`).join('')}</fieldset>`)}
   <div id="rlist"><p class="sub pad">Đang tải…</p></div>`;
  const setStatus = (v) => { st.status = v; render(); };
  $('#rst')?.addEventListener('change', (e) => setStatus(e.target.value));
  for (const id of ['#rfam', '#rfamp']) $(id)?.addEventListener('change', (e) => { st.fam = e.target.value; render(); });
  main.querySelectorAll('input[name=rs]').forEach((r) => { r.onchange = () => setStatus(r.value); });
  $('#rq').oninput = (e) => { clearTimeout(review.t); review.t = setTimeout(() => { st.qRaw = e.target.value; st.q = fold(e.target.value).trim(); paintReview(); const i = $('#rq'); i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); }, 200); };
  setUntag((k) => { if (k === '*' || k === 'st') st.status = 'pending'; if (k === '*' || k === 'fam') st.fam = ''; render(); });
  loadReview();
  for (const f of famsHere()) LK.ensure(f);
  const xl = document.createElement('div'); xl.id = 'xlpend'; xl.innerHTML = famsHere().map((f) => LK.pendingHtml(f)).join('');
  main.insertBefore(xl, $('#rlist')); for (const f of famsHere()) LK.wirePending(xl, f);
  PL.reviewSection(main, $('#rlist'));
  MT.reviewSection(main, $('#rlist'), famsHere(), (f, pid) => S.famHash(f, `person/${pid}`));
  DP.reviewSection(main, $('#rlist'), famsHere());
}
// The inbox of every family in scope (one family: that family). Rows keep their family; each card shows its chip in "Tất cả".
export async function loadReview() {
  if (!$('#rlist')) return;
  const fams = famsFor('review');
  try {
    const got = await Promise.all(fams.map((f) => S.listSuggestions(review.st.status, f).then((j) => ({ f, j }))));
    review.rows = got.flatMap(({ f, j }) => j.items.map((s) => ({ ...s, fam: f }))).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const pend = got.reduce((n, { j }) => n + (j.counts.pending || 0), 0);
    if (pend !== SUG.sugCount) { SUG.sugCount = pend; chrome(); const tb = main.querySelector('.gopy-tabs [href$="review"]'); if (tb) tb.textContent = `Cần duyệt${pend ? ` (${pend})` : ''}`; }
    paintReview();
  } catch (e) { if ($('#rlist')) $('#rlist').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
// Cần duyệt: one compact row per suggestion (shared person row): the change inline, a one-line meta, ✓ / ✕ beside the row.
// Tap the row to expand it (every field old → new, the full note, the sender; checkboxes only when 2+ fields). Identical
// duplicates (same person, changes, sender) collapse into one row "×N" that acts on all. A person with several rows gets a
// header and the rows show the change as their title. "Chọn nhiều" adds checkboxes and bulk Duyệt / Từ chối.
const rvKey = (s) => [s.fam, s.person_id || s.person_name, s.by_name, s.by_contact, JSON.stringify(s.changes.map((c) => [c.field, c.proposed ?? c.new]))].join('|');
const rvSummary = (s) => {
  if (s.rel_label) return esc(s.rel_label);
  const one = (c) => `${esc(FL(c.field))}: ${s.is_new ? '' : `${esc(sugShow(c.field, c.current ?? c.old) || '(trống)')} → `}${esc(sugShow(c.field, c.proposed ?? c.new))}`;
  if (s.changes.length === 1) return one(s.changes[0]);
  return `${s.changes.slice(0, 2).map((c) => esc(FL(c.field))).join(', ')}${s.changes.length > 2 ? ` +${s.changes.length - 2}` : ''}`;
};
const rvMeta = (s) => [esc(s.by_name || 'Khách'), ...(s.from_host ? [`từ ${esc(s.from_host)}`] : []), fmtTime(s.created_at)].join(' · '); // F2: from another server
// The note: its own line, wrapped in full; a long note (> ~240 characters) shows 3 lines + "Xem thêm" (tap the row = full note).
const NOTE_LONG = 240;
const rvNote = (n) => (!n ? '' : n.length > NOTE_LONG ? `<span class="rv-nt rv-clamp">“${esc(n)}”</span><span class="rv-xm" aria-hidden="true">Xem thêm</span>` : `<span class="rv-nt">“${esc(n)}”</span>`);
export function paintReview() {
  const box = $('#rlist'); if (!box || !review.rows) return;
  const st = review.st; const sel = review.sel || (review.sel = { on: false, ids: new Set() });
  const rows = review.rows.filter((s) => (!st.fam || s.fam === st.fam) && (!st.q || fold([s.person_name, s.note, s.by_name, ...s.changes.map((c) => FL(c.field))].join(' ')).includes(st.q)));
  const filtered = !!(st.q || st.fam || st.status !== 'pending');
  $('#rcount').textContent = filtered ? `${rows.length} kết quả` : '';
  // collapse identical duplicates, then group by person (first appearance keeps the order)
  const dup = new Map(); for (const s of rows) { const k = rvKey(s); if (dup.has(k)) dup.get(k).ids.push(s.id); else dup.set(k, { s, ids: [s.id] }); }
  const byPerson = new Map(); for (const g of dup.values()) { const k = g.s.fam + '|' + (g.s.person_id || g.s.person_name); if (!byPerson.has(k)) byPerson.set(k, []); byPerson.get(k).push(g); }
  const ico = (n) => cic(n, 20);
  const item = ({ s, ids }, grouped) => {
    const pend = s.status === 'pending'; const idl = ids.join(',');
    const hasConflict = pend && s.changes.some((c) => c.status === 'conflict');
    const status = s.status === 'approved' ? ' · Đã duyệt' : s.status === 'rejected' ? ` · Từ chối${s.reason ? ': ' + esc(s.reason) : ''}` : '';
    const title = grouped ? '' : (s.is_new ? `Người mới: ${s.person_name || '(chưa có tên)'}` : s.person_name);
    const times = ids.length > 1 ? ` <span class="tag gray sm">×${ids.length}</span>` : '';
    const sub = `${grouped ? '' : `<span class="rv-ch">${rvSummary(s)}</span>`}<span class="rv-meta">${chipOf(s.fam)}${rvMeta(s)}${status}</span>${s.why ? `<span class="rv-why sub">${esc(GOVV.review_reason)} ${esc(s.why)}</span>` : ''}${rvNote(s.note)}`;
    const acts = pend ? calmAct({ icon: ico('check'), label: `Duyệt góp ý cho ${s.person_name || 'người mới'}`, attrs: `data-rv="approve" data-id="${idl}"${hasConflict ? ' data-conflict="1"' : ''}` })
      + calmAct({ icon: ico('close'), label: `Từ chối góp ý cho ${s.person_name || 'người mới'}`, attrs: `data-rv="reject" data-id="${idl}"` }) : '';
    const pick = sel.on && pend ? `<label class="rv-sel"><input type="checkbox" data-rvsel="${idl}" ${ids.every((i) => sel.ids.has(String(i))) ? 'checked' : ''} aria-label="Chọn góp ý"></label>` : '';
    const row = calmRow({ attrs: `data-rvx aria-expanded="false" aria-controls="rvm-${ids[0]}"`, tile: grouped ? '' : surnameTile(s.person_name || '?'), title: grouped ? '' : title, subtitle: grouped ? `<span class="rv-ch rv-ch1">${rvSummary(s)}${times}</span>${sub}` : sub, badge: grouped ? '' : times, trailing: 'none', action: acts, sex: grouped ? '' : M.byId.get(s.person_id)?.data.sex });
    const link = s.is_new ? '' : `<a class="sub" href="${rowHref(s.fam, `person/${esc(s.person_id)}`)}">Mở hồ sơ ›</a> <a class="sub" data-rv-thread="${s.id}" href="${rowHref(s.fam, `person/${esc(s.person_id)}?thread=${encodeURIComponent('sug:' + s.id)}`)}">${esc(GOVV.review_thread)} ›</a>`;
    const more = `<div class="rv-more" id="rvm-${ids[0]}" hidden>${reviewDiff(s, pend)}${s.note ? `<p class="rv-note">“${esc(s.note)}”</p>` : ''}<span class="sub">${esc(s.by_name || 'Khách')}${s.by_contact ? ' · liên hệ: ' + esc(s.by_contact) : ''} · ${fmtTime(s.created_at)}</span>${link}</div>`;
    return `<div class="rv${sel.on ? ' rv-pick' : ''}" data-ids="${idl}">${pick}${row}${more}</div>`;
  };
  const html = [...byPerson.values()].map((gs) => (gs.length > 1
    ? `<section class="rv-grp"><h3 class="rv-ph">${surnameTile(gs[0].s.person_name || '?')}<span>${esc(gs[0].s.person_name || 'Người mới')}</span><span class="sub">${gs.reduce((n, g) => n + g.ids.length, 0)} góp ý</span></h3>${gs.map((g) => item(g, true)).join('')}</section>`
    : item(gs[0], false))).join('');
  const nSel = sel.ids.size;
  const bar = st.status === 'pending' && rows.length ? `<div class="row btw rv-bar">${sel.on
    ? `<span class="sub">Đã chọn ${nSel}</span><span class="row"><button type="button" class="btn ter sm" data-rvbulk="reject" ${nSel ? '' : 'disabled'}>Từ chối (${nSel})</button><button type="button" class="btn sm" data-rvbulk="approve" ${nSel ? '' : 'disabled'}>Duyệt (${nSel})</button><button type="button" class="btn gh sm" data-rvbulk="off">Xong</button></span>`
    : `<span></span><button type="button" class="btn gh sm" data-rvbulk="on">Chọn nhiều</button>`}</div>` : '';
  box.innerHTML = rows.length ? `${bar}${card(`${html}`, { cls: 'rv-list' })}` : emptyState('Không có góp ý nào.', ghostLink('Xem danh sách người', hf('list')));
}
// One row per changed field. Clean: checkbox (checked = apply). Conflict: choose current / proposed / base / typed value.
function reviewDiff(s, pend) {
  if (s.rel_label) return `<div class="frow"><b>Quan hệ</b> <span>${esc(s.rel_label)}</span></div>`;
  return s.changes.map((c) => {
    const name = `${s.id}-${c.field}`;
    if (!pend) return `<div class="frow"><b>${esc(FL(c.field))}</b> <span>${esc(sugShow(c.field, c.new))}</span></div>`;
    if (c.status !== 'conflict' && s.changes.length < 2) return `<div class="frow"><span><b>${esc(FL(c.field))}</b> ${s.is_new ? '' : `<span class="sub">${esc(sugShow(c.field, c.current))}</span> → `}<span>${esc(sugShow(c.field, c.proposed))}</span></span></div>`;
    if (c.status !== 'conflict') return `<div class="frow"><label class="ck"><input type="checkbox" data-clean="${esc(c.field)}" checked><span><b>${esc(FL(c.field))}</b> ${s.is_new ? '' : `<span class="sub">${esc(sugShow(c.field, c.current))}</span> → `}<span>${esc(sugShow(c.field, c.proposed))}</span></span></label></div>`;
    const opt = (v, label, dis = '') => `<label class="radio"><input type="radio" name="res-${name}" value="${v}"${dis}> ${label}</label>`;
    return `<div class="frow conf"><div class="row btw"><b>${esc(FL(c.field))}</b><span class="tag red sm">Xung đột</span></div>
      <div class="res" data-field="${esc(c.field)}" data-base="${esc(JSON.stringify(c.base ?? null))}">
        ${opt('base', `Lúc góp ý: <b>${esc(sugShow(c.field, c.base))}</b>${c.unknown_base ? ' (không rõ)' : ''}`, c.unknown_base ? ' disabled' : '')}
        ${opt('current', `Hiện tại: <b>${esc(sugShow(c.field, c.current))}</b>`)}
        ${opt('proposed', `Đề xuất: <b>${esc(sugShow(c.field, c.proposed))}</b>`)}
        <label class="radio"><input type="radio" name="res-${name}" value="manual"> Sửa tay</label>
        <input type="text" data-manual aria-label="Giá trị sửa tay: ${esc(FL(c.field))}" placeholder="Nhập giá trị">
      </div></div>`;
  }).join('');
}
// The decision for one card: { ok, fields }. ok = every conflict has a choice (and a typed value if "Sửa tay").
function decisionOf(card) {
  const fields = {}; let ok = true;
  card.querySelectorAll('input[data-clean]').forEach((c) => { fields[c.dataset.clean] = c.checked ? 'proposed' : 'current'; });
  card.querySelectorAll('.res').forEach((box) => {
    const sel = box.querySelector('input[type=radio]:checked'); const f = box.dataset.field;
    if (!sel) { ok = false; return; }
    if (sel.value === 'base') fields[f] = { custom: JSON.parse(box.dataset.base) };
    else if (sel.value === 'manual') { const t = box.querySelector('[data-manual]').value.trim(); if (!t) { ok = false; return; } fields[f] = { custom: t }; }
    else fields[f] = sel.value; // current | proposed
  });
  return { ok, fields };
}
export const refreshApprove = (card) => { const btn = card.querySelector('[data-rv="approve"]'); if (btn) btn.disabled = !decisionOf(card).ok; };
// Từ chối: the reason is optional (shown to the sender). ids: one row's ids (duplicates) or the bulk selection.
export function rejectDialog(ids) {
  const list = String(ids).split(',').filter(Boolean);
  dialog(`<h2>Từ chối ${list.length > 1 ? `${list.length} góp ý` : 'góp ý'}</h2><label class="fld">Lý do (không bắt buộc, gửi cho người góp ý)<input name="reason" maxlength="500"></label><div class="row end"><button type="button" class="btn gh" data-cancel>Hủy</button><button class="btn dng">Từ chối</button></div>`,
    async (f) => { for (const id of list) await S.reviewSuggestion(id, 'reject', f.get('reason') || ''); review.sel?.ids.clear(); refreshSugCount(true); await loadReview(); });
}
// Duyệt one row: the first id with the row's field choices; its identical duplicates are closed as "Trùng".
export async function approveIds(card, ids) {
  const pick = decisionOf(card);
  if (!pick.ok) { const m = card.querySelector('.rv-more'); if (m) { m.hidden = false; card.querySelector('[data-rvx]')?.setAttribute('aria-expanded', 'true'); } toast('Chọn giá trị cho trường xung đột rồi duyệt.'); return false; }
  const [first, ...rest] = ids;
  await S.approveSuggestion(first, pick.fields);
  for (const id of rest) await S.reviewSuggestion(id, 'reject', 'Trùng với góp ý đã duyệt.');
  return true;
}
// Roles the current user may hand out: only the owner sees Người quản lý / Chủ họ.
const roleChoices = (f = S.curFamily()) => (S.roleIn(f) === 'owner' ? ['owner', 'admin', 'editor', 'member'] : ['editor', 'member']);
const roleSelect = (id, val, f = S.curFamily()) => `<select id="${id}" name="${id}" aria-label="Vai trò">${(val === 'curator' ? [...roleChoices(f), 'curator'] : roleChoices(f)).map((r) => `<option value="${r}" ${r === val ? 'selected' : ''} ${r === 'curator' ? 'disabled' : ''}>${ROLE_LBL[r]}</option>`).join('')}</select>`;
export const mst = { q: '', role: '', fam: '' };
let membersData = null;
const sinceDate = (t) => fmtDate(t);
function claimText(m) {
  if (m.person_id) return `Tự nhận là: <a class="plink" href="${rowHref(m.fam, `person/${esc(m.person_id)}`)}">${esc(m.person_name || '(không rõ)')}${M.byId.get(m.person_id)?.data.gen ? ` (Đời ${M.byId.get(m.person_id).data.gen})` : ''}</a>`;
  if (m.relation && m.rel_person_id) return `${{ spouse_of: 'Vợ-chồng của', child_of: 'Con của', grandchild_of: 'Cháu của' }[m.relation]} <a class="plink" href="${rowHref(m.fam, `person/${esc(m.rel_person_id)}`)}">${esc(m.rel_name || '')}</a>`;
  return 'Chưa có trong gia phả';
}
export function membersHub() {
  const shown = hubTabs();
  if (!shown.length) { main.innerHTML = '<p class="sub">Chỉ Chủ họ và Người quản lý xem được trang này.</p>'; return; }
  const want = route().qs.get('tab');
  const tab = shown.find((t) => t[0] === want) || shown[0];
  if (want !== tab[0]) { location.replace(hf(`members?tab=${tab[0]}`)); return; } // no tab, or one this viewer may not see: the first visible one
  main.innerHTML = `<nav class="ptabs" role="tablist" aria-label="Thành viên & quản trị">${shown.map(([k, l]) => `<a class="ptab${k === tab[0] ? ' on' : ''}" role="tab" aria-selected="${k === tab[0]}" href="${hf(`members?tab=${k}`)}">${l}</a>`).join('')}</nav><div id="hubbody"></div>`;
  tab[3](main.querySelector('#hubbody'));
}
export function members(host = main) {
  if (!canAdminHere()) { host.innerHTML = `<p class="sub">${S.isAll() ? 'Bạn chưa có quyền quản lý dòng họ nào.' : 'Chỉ Chủ họ và Người quản lý xem được trang này.'}</p>`; return; }
  const n = ROLE_DESC.length;
  host.innerHTML = `
    ${toolbar({ id: 'mq2', ph: 'Tìm theo tên hoặc email', val: mst.q, active: (mst.role ? 1 : 0) + (mst.fam ? 1 : 0), extra: `<button type="button" class="fbtn" id="minv" aria-label="Mời thành viên" title="Mời thành viên">${icon('invite')}</button>` })}
    ${fpanel(`${multiHere() ? `<label>Dòng họ${famSelect('mfamp2', mst.fam, famsHere())}</label>` : ''}<fieldset class="fset"><legend>Vai trò</legend>${[['', 'Tất cả'], ...ROLE_DESC.slice(0, n - 1)].map(([v, l]) => `<label class="radio"><input type="radio" name="mrole" value="${v}" ${mst.role === v ? 'checked' : ''}> ${ROLE_LBL[v] || l}</label>`).join('')}</fieldset>`)}
    ${mst.fam && multiHere() ? ltags([['fam', 'Dòng họ: ' + S.familyLabel(mst.fam)]]) : ''}
    <div id="mbody" class="mbody"><p class="sub pad">Đang tải…</p></div>
    <div class="mg-g">${calmRow({ attrs: 'id="minvrow"', title: 'Liên kết mời', badge: ' · <span id="invn"></span>', subtitle: 'Mỗi người một liên kết riêng', dense: true })}${calmRow({ href: hf('vai-tro'), title: 'Vai trò và quyền', dense: true })}</div>`;
  setUntag((k) => { if (k === '*' || k === 'role') mst.role = ''; if (k === '*' || k === 'fam') mst.fam = ''; render(); });
  if (membersData) paintMembers();
  loadMembers();
}
// Members and join requests of every family on screen (one family, or every admin family in "Tất cả"); rows keep their family.
export async function loadMembers() {
  try {
    const got = await Promise.all(famsFor('members').map((f) => S.listMembers(f).then((j) => ({ f, j }))));
    membersData = { items: got.flatMap(({ f, j }) => j.items.map((m) => ({ ...m, fam: f }))) };
    paintMembers(); refreshSugCount(true); loadInviteBox();
  }
  catch (e) { if ($('#mbody')) $('#mbody').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
export const canMenuOf = (m) => m.role !== 'owner' && (S.roleIn(m.fam) === 'owner' || !isTopRole(m.role));
// A join request: one dense row; Duyệt opens the role sheet, Từ chối asks first (as before).
const reqRow = (m) => `<div class="calm-row mreq"><div class="calm dense"><span class="calm-t"><b class="calm-n">${esc(m.name || m.email)}${chipOf(m.fam)}</b>`
  + `<span class="calm-s">${esc(m.email)} · gửi ${sinceDate(m.created_at)} · ${claimText(m)}${m.join_note ? ' · Lời nhắn: ' + esc(m.join_note) : ''}</span></span></div>`
  + `<div class="mreq-acts"><button class="btn gh sm" type="button" data-mact="reject" data-id="${m.id}" data-fam="${esc(m.fam)}">Từ chối</button>`
  + `<button class="btn sm" type="button" data-mact="approve" data-id="${m.id}" data-fam="${esc(m.fam)}">Duyệt</button></div></div>`;
// A member: name, email, role tag and the ⋯ menu. A managers' suggestion shows as a sub-line; its action is in the menu.
const memRow = (m) => `<div class="calm-row mrow"><div class="calm dense"><span class="calm-t"><b class="calm-n">${esc(m.name || m.email)}${chipOf(m.fam)}</b>`
  + `<span class="calm-s">${esc(m.email)}${m.person_name ? ' · đã gắn với ' + esc(m.person_name) : ''}</span>`
  + `${m.editor_suggest ? `<span class="sub g2-sug">${esc(GOVV.sug_editor_tag)}</span>` : ''}</span>${roleTag(m.role)}</div>`
  + `${canMenuOf(m) || m.editor_suggest ? calmAct({ icon: cic('more', 20), label: `Tùy chọn cho ${m.name || m.email}`, attrs: `data-mmenu="${m.id}" aria-haspopup="menu"` }) : ''}</div>`;
export function paintMembers() {
  const box = $('#mbody'); if (!box || !membersData) return;
  const q = fold(mst.q).trim();
  const keep = (m) => (!mst.role || m.role === mst.role) && (!mst.fam || m.fam === mst.fam) && (!q || fold(`${m.name || ''} ${m.first_name || ''} ${m.last_name || ''} ${m.email}`).includes(q));
  const pend = membersData.items.filter((m) => m.status === 'pending' && keep(m));
  const act = membersData.items.filter((m) => m.status === 'active' && keep(m));
  box.innerHTML = `${pend.length ? section(`Chờ duyệt · ${pend.length}`, `<div class="mg-g mreq-list">${pend.map(reqRow).join('')}</div>`) : ''}
    ${section(`Thành viên · ${act.length}`, act.length ? `<div class="mg-g mem-list">${act.map(memRow).join('')}</div>` : emptyState('Không có thành viên nào khớp.'))}`;
}
const isTopRole = (r) => r === 'owner' || r === 'admin';
export function memberById(id) { return membersData?.items.find((m) => String(m.id) === String(id)); }
export function roleDialog(m) {
  dialog(`<h2>Đổi vai trò</h2><p class="sub">${esc(m.name || m.email)}</p><label class="fld">Vai trò ${roleSelect('mrs', m.role, m.fam)}</label>
    <div class="row end"><button type="button" class="btn gh" data-cancel>Hủy</button><button class="btn">Lưu</button></div>`,
    async (f) => { await S.setMemberRole(m.id, f.get('mrs'), m.fam); loadMembers(); });
}
// Per-person invite links: the sheet and the list use the family the page shows (or the first one in "Tất cả").
export function inviteLinkDialog() {
  const fams = famsHere().map((f) => ({ id: f, name: S.familyName(f) }));
  if (fams.length) INV.createInviteSheet({ fams, def: mst.fam || fams[0].id, onDone: loadInviteBox });
}
// The row's count: active links of the family the page shows (or every family the admin manages).
function loadInviteBox() {
  if (!$('#invn') || !canAdminHere()) return;
  const ids = mst.fam ? [mst.fam] : famsHere();
  Promise.all(ids.map((f) => S.listInvites(f).then((j) => (j.items || []).filter((x) => x.status === 'active').length).catch(() => 0)))
    .then((ns) => { const el = $('#invn'); if (el) el.textContent = String(ns.reduce((a, b) => a + b, 0)); });
}
// The links themselves: one sheet, grouped by family (the same list as before, Thu hồi inside).
export function invitesSheet() {
  const fams = mst.fam ? [mst.fam] : famsHere();
  const d = dialog(`<h2>Liên kết mời</h2><div id="invsheet"></div><div class="row end"><button type="button" class="btn gh" data-cancel>Đóng</button></div>`, async () => {});
  if (fams.length) INV.loadInvites(d.querySelector('#invsheet'), fams.map((f) => ({ id: f, name: S.familyName(f) })));
}
// Duyệt: the role sheet (the role is chosen here, then the request is approved).
export function approveSheet(m) {
  dialog(`<h2>Duyệt yêu cầu</h2><p class="sub">${esc(m.name || m.email)} · ${esc(m.email)}</p>
    <label class="fld">Vai trò khi duyệt ${roleSelect('mrl-' + m.id, 'member', m.fam)}</label>
    <div class="row end"><button type="button" class="btn gh" data-cancel>Hủy</button><button class="btn">Duyệt</button></div>`,
    async (f) => { await S.approveMember(m.id, { role: f.get('mrl-' + m.id) }, m.fam); loadMembers(); });
}
// The managers' suggestion (⋯ item): make the member an editor.
export async function promoteEditor(m) {
  try { await S.setMemberRole(m.id, 'editor', m.fam); toast('Đã đổi vai trò.'); await loadMembers(); }
  catch (err) { alert(err.message); }
}
export function inviteDialog() {
  const fams = famsHere(); const def = mst.fam || fams[0];
  const famField = multiHere() ? `<label class="fld">Dòng họ<select name="fam">${fams.map((f) => `<option value="${esc(f)}" ${f === def ? 'selected' : ''}>${esc(S.familyName(f))}</option>`).join('')}</select></label>` : '';
  dialog(`<h2>Mời thành viên</h2><p class="sub">Người được mời đăng nhập bằng Google với email này là vào họ ngay, không cần duyệt.</p>
    ${famField}<label class="fld">Email<input name="email" type="email" required maxlength="200" autocomplete="off"></label>
    <label class="fld">Vai trò ${roleSelect('mri', 'member', def)}</label>
    <div class="row end"><button type="button" class="btn gh" data-cancel>Hủy</button><button class="btn">Mời</button></div>`,
    async (f) => { await S.inviteMember(String(f.get('email')).trim(), f.get('mri'), f.get('fam') || fams[0]); loadMembers(); });
}

// ---------- join the family (signed-in Google user, not yet a member) ----------
const RELS = [['self', 'Tôi là'], ['spouse_of', 'Vợ-chồng của'], ['child_of', 'Con của'], ['grandchild_of', 'Cháu của']];
const yearOf = (d) => d.born || (d.birth_date ? String(d.birth_date).slice(-4) : '');
function joinDesc(p) {
  const d = p.data; const par = M.byId.get(d.parent); const sp = d.spouse_of && M.byId.get(d.spouse_of);
  const rel = par ? `con ${par.data.sex === 'f' ? 'bà' : 'ông'} ${par.data.name}` : sp ? `${d.sex === 'm' ? 'rể' : 'dâu'} của ${sp.data.name}` : '';
  return [`Đời ${d.gen || '?'}`, rel, yearOf(d) ? 'sinh ' + yearOf(d) : ''].filter(Boolean).join(' · ');
}
// Google identity card on #join: who is signed in, with the account switch and sign-out (secondary links).
function idCard(a, step = '') {
  return `${card(`${step ? `<p class="step">${step}</p>` : ''}<div class="idc"><b>${esc(a.name || '')}</b><span class="sub">${esc(a.email)}</span></div>
    <div class="row wrap"><button type="button" class="linkbtn" id="jswitch">Không phải bạn? Đổi tài khoản</button><button type="button" class="linkbtn" id="jout">Đăng xuất</button></div>`, { tag: 'section', cls: 'stack' })}`;
}
// Quay lại: the previous screen, or Thêm when there is none. Switch: sign out, then Google's account chooser, back to #join.
function wireJoinActs() {
  $('#jback')?.addEventListener('click', () => { if (history.length > 1) history.back(); else location.hash = hf('more'); });
  $('#jout')?.addEventListener('click', () => askSignOut());
  $('#jswitch')?.addEventListener('click', () => openAccountSheet());
}
// The family whose join request was just sent here: /api/me reports the default family only, so the confirmation is kept on this page.
export function join() {
  if (S.isAll()) { famPicker('join', 'Tham gia dòng họ', 'Chọn dòng họ muốn xin tham gia.'); return; }
  if (JOIN.joinSentFam && JOIN.joinSentFam === S.curFamily()) {
    main.innerHTML = '<h1>Tham gia dòng họ</h1>' + card('<h2>Đã gửi, chờ Người quản lý duyệt</h2><p class="sub">Ban quản trị dòng họ sẽ xem và duyệt yêu cầu. Quay lại trang này để xem kết quả.</p>');
    return;
  }
  const a = S.myAccount();
  if (!a.email) {
    main.innerHTML = `<h1>Tham gia dòng họ</h1>${card(`<p>Đăng nhập bằng Google để gửi yêu cầu tham gia. Thành viên dòng họ sẽ duyệt.</p>
      ${a.google ? '<a class="btn" href="/api/auth/google?next=join">Đăng nhập bằng Google</a>' : '<p class="sub">Đăng nhập bằng Google chưa được bật.</p>'}`, { tag: 'section', cls: 'stack' })}`;
    return;
  }
  if (S.isMember()) {
    const pid = S.myPersonId();
    main.innerHTML = `<h1>Tham gia dòng họ</h1>${card(`<p>Bạn đã là thành viên (${esc(ROLE_LBL[a.role] || a.role)}).</p>${pid ? `<a class="btn sm" href="${hf(`person/${esc(pid)}`)}">Xem hồ sơ của tôi</a>` : ''}`, { tag: 'section', cls: 'stack' })}`;
    return;
  }
  if (a.status === 'pending') {
    main.innerHTML = `<h1>Tham gia dòng họ</h1>${card(`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
      <h2>Đã gửi, chờ Người quản lý duyệt</h2><p class="sub">Thành viên dòng họ sẽ xem và duyệt yêu cầu. Quay lại trang này để xem kết quả. Trong lúc chờ, bạn xem được hồ sơ công khai.</p>`, { tag: 'section', cls: 'pstate', attrs: `aria-live="polite"` })}
      <div class="form-stack">${idCard(a)}
        <div class="row btw fs-lead"><button type="button" class="btn gh" id="jback">Quay lại</button><button type="button" class="btn ter" id="jcancel">Huỷ yêu cầu</button></div></div>`;
    $('#jcancel').onclick = async () => { try { await S.cancelJoin(); await S.refreshMe(); render(); } catch (e) { alert(e.message); } };
    wireJoinActs();
    return;
  }
  main.innerHTML = `<h1>Tham gia dòng họ</h1>
    <form class="form-stack" id="jform">
      ${idCard(a, 'Đã đăng nhập bằng Google')}
      <div class="fgrid fs-lead">
        <label class="fld">Họ<input name="ho" value="${esc(a.family_name || '')}" autocomplete="family-name" required></label>
        <label class="fld">Tên<input name="ten" value="${esc(a.given_name || '')}" autocomplete="given-name" required></label>
      </div>
      <div class="jgroup fs-lead"><span class="fld-h">Bạn là ai trong gia phả?</span>
        <div class="jsug" id="jsug" role="listbox" aria-label="Gợi ý trong gia phả"></div></div>
      <div id="jrelw" class="fs-lead" hidden><label class="fld">Quan hệ với người đã chọn <select name="rel">${RELS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label></div>
      <p class="sub fs-lead">Thành viên dòng họ sẽ xem yêu cầu này để duyệt. Thông tin riêng tư chỉ mở sau khi được duyệt.</p>
      <p class="err fs-lead" id="jerr" hidden></p>
      <div class="row btw fs-lead"><button type="button" class="btn gh" id="jback">Quay lại</button><button class="btn" type="submit">Gửi yêu cầu</button></div>
    </form>`;
  const form = $('#jform'); let pick = null; // a person id, 'none', or null
  const paint = () => {
    const ho = form.ho.value.trim(); const ten = form.ten.value.trim();
    const hits = ho && ten ? searchPeople(M.all, `${ho} ${ten}`, { limit: 5 }) : [];
    const hint = !(ho && ten) ? '<span class="sub pad">Nhập họ và tên để xem gợi ý.</span>' : !hits.length ? '<span class="sub pad">Chưa thấy tên nào giống. Chọn dòng dưới nếu bạn chưa có trong gia phả.</span>' : '';
    $('#jsug').innerHTML = hint + hits.map((p) => personItem({ rank: isLabelOnly(p.data) ? '' : rank(p.data), name: nameOf(p.data) }, { variant: 'compact', on: pick === p.id, attrs: `role="option" aria-selected="${pick === p.id}" data-jpick="${p.id}"`, sub: esc(joinDesc(p)) })).join('')
      + personItem({ name: 'Tôi chưa có trong gia phả' }, { variant: 'compact', sep: true, on: pick === 'none', attrs: `role="option" aria-selected="${pick === 'none'}" data-jpick="none"`, sub: esc('Thành viên dòng họ sẽ xem và thêm bạn vào cây') });
    $('#jrelw').hidden = !(pick && pick !== 'none');
  };
  form.addEventListener('input', paint);
  $('#jsug').addEventListener('click', (e) => { const b = e.target.closest('[data-jpick]'); if (!b) return; pick = b.dataset.jpick; paint(); });
  form.onsubmit = async (e) => {
    e.preventDefault(); const err = $('#jerr'); err.hidden = true;
    const body = { first_name: form.ten.value.trim(), last_name: form.ho.value.trim() };
    if (pick && pick !== 'none') { const rel = form.rel.value; if (rel === 'self') body.person_id = pick; else { body.relation = rel; body.rel_person_id = pick; } }
    if (!body.first_name || !body.last_name) { err.textContent = 'Cần ghi họ và tên.'; err.hidden = false; return; }
    try { await S.joinRequest(body); JOIN.joinSentFam = S.curFamily(); await S.refreshMe(); render(); }
    catch (x) { err.textContent = x.message; err.hidden = false; }
  };
  paint();
  wireJoinActs();
}

// ---------- my contributions: suggestions this device sent (receipts) and the signed-in account's ----------
const MST = { st: '', qRaw: '', q: '' };
const MSTAT = [['pending', 'Chờ duyệt', 'yellow'], ['approved', 'Đã duyệt', 'green'], ['rejected', 'Từ chối', 'red'], ['withdrawn', 'Đã rút', 'gray']];
const mineStat = (s) => MSTAT.find((x) => x[0] === s) || [s, s, 'gray'];
export const MINE = { rows: null };
function mine() {
  const r = route();
  main.innerHTML = `${gopyHead('mine')}
    ${toolbar({ id: 'mq3', ph: 'Tìm tên người hoặc nội dung góp ý', val: MST.qRaw, active: MST.st ? 1 : 0 })}
    ${ltags(MST.st ? [['st', mineStat(MST.st)[1]]] : [])}
    ${fpanel(`<fieldset class="fset"><legend>Trạng thái</legend>${[['', 'Tất cả'], ...MSTAT.map(([v, l]) => [v, l])].map(([v, l]) => `<label class="radio"><input type="radio" name="ms" value="${v}" ${MST.st === v ? 'checked' : ''}> ${l}</label>`).join('')}</fieldset>`)}
    ${S.signedIn() ? '' : deviceNote(S.myAccount().google)}
    <div id="mrep"></div>
    <div id="mfed"></div>
    <div id="mlist2"><p class="sub pad">Đang tải…</p></div>
    <div id="mrecw"></div>`;
  $('#mlist2') && $('#mlist2').addEventListener('click', fpGroupClick);
  fedMineInto($('#mfed'));
  if (!S.isAll()) GG2.repLineInto($('#mrep'), S.curFamily()); // G2: Đóng góp được nhận (the person's own number)
  $('#mq3').oninput = (e) => { clearTimeout(mine.t); mine.t = setTimeout(() => { MST.qRaw = e.target.value; MST.q = fold(MST.qRaw).trim(); paintMine(); const i = $('#mq3'); i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); }, 200); };
  main.querySelectorAll('input[name=ms]').forEach((x) => { x.onchange = () => { MST.st = x.value; render(); }; });
  setUntag((k) => { if (k === '*' || k === 'st') { MST.st = ''; render(); } });
  // #mine?r=... (recovery link): add its receipts to this device, then drop the query from the address
  const rec = r.qs.get('r');
  if (rec) {
    const list = S.decodeRecovery(rec);
    history.replaceState(null, '', gopyHref('mine'));
    S.importReceipts(list).then((n) => { if (n) toast(`Đã thêm ${n} góp ý vào thiết bị này`); loadMine(); });
  } else loadMine();
}
export async function loadMine() {
  if (!$('#mlist2')) return;
  MINE.drafts = await S.draftList(S.curFamily()).catch(() => []); MINE.queue = await S.queueItems().catch(() => []);
  try { MINE.rows = (await S.listMine()).items; MINE.err = null; } catch (e) { MINE.err = e.message; }
  paintMine();
}
function paintMine() {
  const box = $('#mlist2'); if (!box) return; const allRows = MINE.rows || [];
  const rows = allRows.filter((s) => (!MST.st || s.status === MST.st)
    && (!MST.q || fold([s.person_name, s.note, s.reason, ...Object.keys(s.changes).map(FL), ...Object.entries(s.changes).map(([k, v]) => sugShow(k, v))].join(' ')).includes(MST.q)));
  const groups = fpGroups();
  box.innerHTML = (MINE.err ? `<p class="err">${esc(MINE.err)}</p>` : '') + groups + rows.map(mineCard).join('')
    || (groups ? '' : `<p class="sub pad">${allRows.length ? 'Không có góp ý nào khớp.' : 'Chưa có góp ý nào trên thiết bị này. Mở hồ sơ người nhà và bấm “Sửa” để gửi.'}</p>`);
  const rw = $('#mrecw');
  if (rw) rw.innerHTML = S.receipts().length
    ? card(`<b>Khôi phục trên thiết bị khác</b><span class="sub">Ai có liên kết này xem và rút được các góp ý này. Chỉ gửi cho người tin cậy.</span><div class="row end"><button type="button" class="btn ter sm" id="mrec">Sao chép liên kết khôi phục</button></div>`, { cls: 'rec' })
    : '';
}
// "Bản nháp" (drafts of this family: Tiếp tục | Bỏ) and "Đang chờ gửi" (queued while offline) above the list.
function fpGroups() {
  const dr = (MINE.drafts || []).map((x) => `${card(`<div class="row btw"><b>${esc(fpDraftName(x))}</b><span class="tag sm">Bản nháp</span></div><span class="sub">Lưu lúc ${fmtTime(x.saved)} · ${Object.keys(x.changed || {}).length} mục</span><div class="row end">${dangerButton('Bỏ nháp', `data-dr-drop="${esc(x.key)}"`, { size: 'sm' })}<button class="btn sm" type="button" data-dr-go="${esc(x.key)}">Tiếp tục</button></div>`, { cls: 'rv mcard', attrs: `data-dkey="${esc(x.key)}"` })}`).join('');
  const qu = (MINE.queue || []).map((x) => `${card(`<div class="row btw"><b>${esc(x.label || 'Góp ý')}</b><span class="tag sm">Đang chờ mạng</span></div><span class="sub">Sẽ gửi khi có mạng · ${fmtTime(x.created)}</span>`, { cls: 'rv mcard' })}`).join('');
  return (dr ? `<h2 class="fp-h">Bản nháp</h2>${dr}` : '') + (qu ? `<h2 class="fp-h">Đang chờ gửi</h2>${qu}` : '');
}
const fpDraftName = (x) => (x.mode === 'patch' ? 'Sửa góp ý' : x.personId === 'new' ? 'Người mới' : (M.byId.get(x.personId)?.data.name || 'Người trong gia phả'));
function fpGroupClick(e) {
  const go = e.target.closest('[data-dr-go]'); const drop = e.target.closest('[data-dr-drop]');
  if (go) {
    const x = (MINE.drafts || []).find((d) => d.key === go.dataset.drGo); if (!x) return;
    if (x.mode === 'patch') { const s = (MINE.rows || []).find((r) => r.id === x.patchId); if (s) mineEdit(s, true); else toast('Góp ý này không còn trên máy chủ.'); return; }
    const p = x.personId !== 'new' ? M.byId.get(x.personId) : null;
    goForm(p ? { kind: 'sua', p, autoDraft: true } : { kind: 'them', autoDraft: true });
  } else if (drop) { const k = drop.dataset.drDrop; confirmDanger({ title: 'Bỏ bản nháp này?', lose: 'Các thay đổi chưa gửi trong bản nháp sẽ không được lưu.', confirm: 'Bỏ nháp', onConfirm: async () => { await S.draftDelete(k); toast('Đã bỏ bản nháp'); loadMine(); } }); }
}
function mineCard(s) {
  const [, label, tone] = mineStat(s.status); const pend = s.status === 'pending';
  const who = s.is_new ? `<b>Người mới: ${esc(s.person_name || '(chưa có tên)')}</b>`
    : `<a class="plink" href="${hf(`person/${esc(s.person_id)}`)}"><b>${esc(s.person_name || 'Người trong gia phả')}</b></a>`;
  const dif = fieldDiff(Object.entries(s.changes).map(([f, v]) => frow(`<b>${esc(FL(f))}</b> <span>${esc(sugShow(f, v))}</span>`)).join(''));
  return `${card(`
    <div class="row btw">${who}${tag(label, { tone, sm: true })}</div>
    ${dif}
    ${s.note ? (s.note.length > NOTE_LONG ? `<p class="rv-note rv-clamp">“${esc(s.note)}”</p><button type="button" class="btn gh sm" data-note-more>Xem thêm</button>` : `<p class="rv-note">“${esc(s.note)}”</p>`) : ''}
    ${s.status === 'rejected' && s.reason ? `<p class="sub"><b>Lý do:</b> ${esc(s.reason)}</p>` : ''}
    <span class="sub">Gửi ${fmtTime(s.created_at)}</span>
    ${pend ? `<div class="row end">${dangerButton('Rút lại', `data-mine-act="withdraw" data-id="${s.id}"`, { size: 'sm' })}<button class="btn sm" type="button" data-mine-act="edit" data-id="${s.id}">Sửa</button></div>` : ''}
  `, { cls: 'rv mcard', attrs: `data-mid="${s.id}"` })}`;
}
export function mineEdit(s, auto = false) {
  const patch = { id: s.id, d: { ...s.changes }, note: s.note || '' };
  const title = `Sửa góp ý${s.is_new ? '' : ': ' + (s.person_name || '')}`;
  const p = s.person_id ? M.byId.get(s.person_id) : null;
  if (p) goForm({ kind: 'sua', p, patch, title, autoDraft: auto }); else goForm({ kind: 'them', patch, title, autoDraft: auto });
}
export function mineWithdraw(s) {
  confirmDanger({ title: 'Rút góp ý này?', lose: 'Người quản lý sẽ không xem góp ý này nữa.', restore: 'Bạn có thể gửi lại sau.', confirm: 'Rút lại', onConfirm: async () => { await S.withdrawSuggestion(s.id); await loadMine(); } });
}
export function mineRecovery() {
  const url = `${location.origin}/#mine?r=${S.encodeRecovery(S.receipts())}`;
  const warn = 'Ai có liên kết này xem và rút được các góp ý này. Chỉ gửi cho người tin cậy.';
  const show = () => dialog(`<h2>Liên kết khôi phục</h2><p class="sub">${warn}</p><label class="fld">Liên kết<input readonly value="${esc(url)}"></label><div class="row end"><button class="btn">Đóng</button></div>`, () => {});
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(() => toast('Đã chép liên kết khôi phục. ' + warn), show);
  else show();
}
