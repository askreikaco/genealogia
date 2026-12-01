// Lazy chunk of app.js (loaded on first use, see CHUNKS in app.js). Moved as is; it reads the app's shared helpers
// and state from app.js (live bindings).
import * as S from './store.js';
import { dangerButton, confirmDanger } from './danger.js';
import { years, isDead, esc } from './model.js';
import { toast, fmtTime, fmtDate, accItem, card, moreFold, discWire, discRefresh } from './ui.js';
import { searchPeople } from './fuzzy.js';
import { parseSmartDate, fullDate, yearOf as yrOf, smartText, cmpDate, lunarOf, yearOfData, inferThuBase, suggestGen, suggestThu, hanNameError } from './formrules.js';
import { personItem } from './person-item.js';
import { openContactImport } from './contacts-import.js';
import { CONTACT_TYPES, TYPE as CTYPE, listOf as contactList, itemError as contactError, cleanList, sameList } from './contacts-model.js';
import { FORMS_VI } from './forms-vi.js';
import { namesError, NAME_TYPES } from './surname-rules.js';
import { marksOfRows, namesClean, namesOfRecord, foldHasValue } from './person-rows.js';
import * as SN from './surnames.js';
import { dateFieldHtml, wireDateField, paintDateField } from './date-field.js';
import { personDateRead, personDateStored } from './person-date.js';
import { formatEventDate, sortEvents } from './events.js';
import { typeIcon, headline, evEditorHtml, readEvx, wireEvx, storyEditorHtml, readStx } from './events-ui.js';
import { FED_SUGGEST_VI } from './fed-suggest-vi.js';
import { GOV_VI as GOVV } from './gov-vi.js';
import { ensurePledge } from './pledge.js';
import { $, EVD, F, FORM, FP_AU, FP_AU_INPUT, FP_SIMPLE, FP_WIDE, M, draftKeyOf, evApiSave, evDirect, evInvalidate, evKey, evLoad, evPending, evPickList, famOfP, gopyHref, hf, isMemberRole, loginDialog, main, modeOf, route, storyPickList } from './app.js';

// ---------- the person form's "Sự kiện & câu chuyện" section ----------
// Pending changes (st.evq) are kept in the form state and the draft; they are sent after the person is saved.
const tmpId = () => 'new-' + Math.random().toString(36).slice(2, 8);
const isTmp = (id) => String(id).startsWith('new-');
function evSumText(st) {
  if (!st.p) return ''; // a new person has no events
  const ev = EVD.get(evKey(st.fam, st.p.id)); if (!ev || !ev.loaded || ev.hidden || ev.error) return '';
  let n = ev.items.length; let s = (ev.stories || []).filter((x) => x.kind !== 'tom_tat').length;
  for (const q of st.evq || []) { const d = q.action === 'add' ? 1 : q.action === 'delete' ? -1 : 0; if (q.kind === 'event') n += d; else s += d; }
  return [n ? `${n} sự kiện` : '', s ? `${s} câu chuyện` : ''].filter(Boolean).join(' · ');
}
function evqSet(st, kind, id, item) {
  st.evq = st.evq || []; const i = st.evq.findIndex((q) => q.kind === kind && q.id === id);
  if (isTmp(id)) { if (i >= 0) st.evq[i] = { kind, action: 'add', id, item }; else st.evq.push({ kind, action: 'add', id, item }); return; }
  if (i >= 0) { const q = st.evq[i]; st.evq[i] = q.action === 'add' ? { ...q, item } : { kind, action: 'edit', id, item }; return; }
  st.evq.push({ kind, action: 'edit', id, item });
}
function evqDel(st, kind, id) {
  st.evq = st.evq || []; const i = st.evq.findIndex((q) => q.kind === kind && q.id === id);
  if (i >= 0 && st.evq[i].action === 'add') { st.evq.splice(i, 1); return; } // never saved: just drop it
  if (i >= 0) { st.evq[i] = { kind, action: 'delete', id }; return; }
  st.evq.push({ kind, action: 'delete', id });
}
// Stored items with the pending changes applied (what the list shows): { ...item, _st: '' | 'add' | 'edit' | 'del' }.
function evMergedEvents(st) {
  const ev = EVD.get(evKey(st.fam, st.p.id));
  const items = (ev?.items || []).map((e) => ({ ...e, _st: '' }));
  for (const q of st.evq || []) {
    if (q.kind !== 'event') continue;
    const i = items.findIndex((x) => x.id === q.id);
    if (q.action === 'delete') { if (i >= 0) items[i] = { ...items[i], _st: 'del' }; }
    else if (q.action === 'edit') { if (i >= 0) items[i] = { ...q.item, id: q.id, _st: 'edit' }; }
    else items.push({ ...q.item, id: q.id, _st: 'add' });
  }
  return sortEvents(items, { lifeAnchors: true });
}
function evMergedStories(st) {
  const ev = EVD.get(evKey(st.fam, st.p.id));
  const list = (ev?.stories || []).filter((x) => x.kind !== 'tom_tat').map((s) => ({ ...s, _st: '' }));
  for (const q of st.evq || []) {
    if (q.kind !== 'story') continue;
    const i = list.findIndex((x) => x.id === q.id);
    if (q.action === 'delete') { if (i >= 0) list[i] = { ...list[i], _st: 'del' }; }
    else if (q.action === 'edit') { if (i >= 0) list[i] = { ...q.item, id: q.id, _st: 'edit' }; }
    else list.push({ ...q.item, id: q.id, _st: 'add' });
  }
  return list;
}
const STATE_TXT = { add: ' · chờ lưu', edit: ' · đã sửa, chưa lưu', del: ' · sẽ xóa' };
// Row classes for pending states (literal names, so the stylesheet is found by the dead-code scan).
const STATE_CLS = { add: 'is-add', edit: 'is-edit', del: 'is-del' };
function evFormList(st) {
  const items = evMergedEvents(st);
  if (!items.length) return '<p class="sub">Chưa có sự kiện nào.</p>';
  return `<ol class="evlist">${items.map((e) => `<li class="evrow ${STATE_CLS[e._st] || ''}">
    <span class="evrow-i">${typeIcon(e.type, 18)}</span>
    <span class="evrow-t"><b>${esc(headline(e))}</b><span class="sub">${esc(formatEventDate(e) || 'chưa rõ năm')}${STATE_TXT[e._st] || ''}</span></span>
    ${e._st === 'del' ? '' : `<span class="evrow-a"><button type="button" class="linkbtn" data-fev-edit="${esc(e.id)}">Sửa</button>${dangerButton('Xóa', `data-fev-del="${esc(e.id)}"`, { size: 'sm' })}</span>`}
  </li>`).join('')}</ol>`;
}
function evStoryList(st) {
  const list = evMergedStories(st);
  if (!list.length) return '<p class="sub">Chưa có câu chuyện nào.</p>';
  return list.map((s) => `<div class="evrow ${STATE_CLS[s._st] || ''}"><span class="evrow-t"><b>${esc(s.title || 'Câu chuyện')}</b><span class="sub">${esc((s.body || '').slice(0, 80))}${STATE_TXT[s._st] || ''}</span></span>
    ${s._st === 'del' ? '' : `<span class="evrow-a"><button type="button" class="linkbtn" data-fst-edit="${esc(s.id)}">Sửa</button>${dangerButton('Xóa', `data-fst-del="${esc(s.id)}"`, { size: 'sm' })}</span>`}</div>`).join('');
}
function evFormBody(st) {
  const ev = EVD.get(evKey(st.fam, st.p.id));
  if (!ev || !ev.loaded) { evFormLoad(st); return '<p class="sub wide">Đang tải sự kiện…</p>'; }
  if (ev.error) return `<p class="sub wide">${esc(ev.error)}</p>`;
  if (ev.hidden) return '<p class="sub wide">Thông tin của người đang sống chỉ thành viên xem được.</p>';
  return `<div class="fev wide"><div id="fev-list">${evFormList(st)}</div><div id="fev-ed"></div>
    <div class="fev-add"><button type="button" class="btn ter sm" data-fev-add>+ Thêm sự kiện</button></div>
    <h4 class="tl-lbl">Câu chuyện</h4><div id="fst-list">${evStoryList(st)}</div><div id="fst-ed"></div>
    <div class="fev-add"><button type="button" class="btn ter sm" data-fst-add>+ Viết câu chuyện</button></div>
    ${evDirect(st.fam) ? '' : '<p class="sub">Sự kiện và câu chuyện bạn thêm sẽ chờ người quản lý duyệt.</p>'}</div>`;
}
function evFormLoad(st) {
  const k = evKey(st.fam, st.p.id); if (evPending.has(k)) return;
  evPending.add(k);
  evLoad(st.fam, st.p.id).catch((e) => EVD.set(k, { loaded: true, at: Date.now(), error: e.message, items: [], stories: [] }))
    .finally(() => {
      evPending.delete(k);
      const panel = document.getElementById('acc-p-su');
      if (panel && FORM.formNow && FORM.formNow.st === st) { panel.querySelector('.fgrid').innerHTML = evFormBody(st); fpLive(FORM.formNow.form, st); }
    });
}
// The open editor (event or story) into its slot, wired.
function evPaintEd(st) {
  const ev = document.getElementById('fev-ed'); const sv = document.getElementById('fst-ed');
  if (ev) ev.innerHTML = st.evEd && st.evEd.kind === 'event' ? evEditorHtml(st.evEd.item, { people: st.evEd.item.people || [], persons: evPickList(st.fam), id: st.evEd.id || '' }) : '';
  const sp = st.p ? storyPickList(st.fam, st.p.id) : evPickList(st.fam);
  if (sv) sv.innerHTML = st.evEd && st.evEd.kind === 'story' ? storyEditorHtml(st.evEd.item, { persons: sp, people: st.evEd.item.people || [] }) : '';
  if (st.evEd && st.evEd.kind === 'story' && sv && st.evEd.item.kind !== 'tom_tat') wireEvx(sv.querySelector('[data-stx]'), sp, {});
  if (st.evEd && st.evEd.kind === 'event' && ev) wireEvx(ev.querySelector('[data-evx]'), evPickList(st.fam), { fam: st.fam });
  if (st.evEd && (st.evEd.kind === 'event' ? ev : sv)) (st.evEd.kind === 'event' ? ev : sv).querySelector('input,textarea,select')?.focus();
}
function evAfterChange(st) {
  const list = document.getElementById('fev-list'); if (list) list.innerHTML = evFormList(st);
  const sl = document.getElementById('fst-list'); if (sl) sl.innerHTML = evStoryList(st);
  if (FORM.formNow && FORM.formNow.st === st) { FORM.formDirty = true; fpLive(FORM.formNow.form, st); fpDraftSave(FORM.formNow.form, st); }
}
// Clicks inside the section. Returns true when handled.
function evFormClick(form, st, e) {
  const t = e.target;
  if (t.closest('[data-fev-add]')) { st.evEd = { kind: 'event', id: null, item: { type: 'sinh' } }; evPaintEd(st); return true; }
  const fe = t.closest('[data-fev-edit]');
  if (fe) { const it = evMergedEvents(st).find((x) => x.id === fe.dataset.fevEdit); if (it) st.evEd = { kind: 'event', id: it.id, item: { ...it, _st: undefined } }; evPaintEd(st); return true; }
  const fd = t.closest('[data-fev-del]');
  if (fd) { const k = fd.dataset.fevDel; confirmDanger({ title: 'Xóa sự kiện này?', lose: 'Sự kiện bị xóa khỏi dòng đời khi bạn lưu.', restore: 'Trước khi lưu, có thể bỏ thay đổi để giữ lại.', confirm: 'Xóa sự kiện', onConfirm: () => { evqDel(st, 'event', k); evAfterChange(st); } }); return true; }
  if (t.closest('[data-fst-add]')) { st.evEd = { kind: 'story', id: null, item: {} }; evPaintEd(st); return true; }
  const fse = t.closest('[data-fst-edit]');
  if (fse) { const s = evMergedStories(st).find((x) => x.id === fse.dataset.fstEdit); if (s) st.evEd = { kind: 'story', id: s.id, item: { title: s.title, body: s.body, photos: s.photos, people: s.people || [] } }; evPaintEd(st); return true; }
  const fsd = t.closest('[data-fst-del]');
  if (fsd) { const k = fsd.dataset.fstDel; confirmDanger({ title: 'Xóa câu chuyện này?', lose: 'Câu chuyện bị xóa khi bạn lưu.', restore: 'Trước khi lưu, có thể bỏ thay đổi để giữ lại.', confirm: 'Xóa câu chuyện', onConfirm: () => { evqDel(st, 'story', k); evAfterChange(st); } }); return true; }
  if (t.closest('#fev-ed [data-evx-cancel], #fst-ed [data-evx-cancel]')) { st.evEd = null; evPaintEd(st); return true; }
  if (t.closest('#fev-ed [data-evx-save]')) {
    const root = document.querySelector('#fev-ed [data-evx]'); const r = readEvx(root);
    if (r.error) { const er = root.querySelector('[data-evx-err]'); er.hidden = false; er.textContent = r.error; return true; }
    evqSet(st, 'event', st.evEd.id || tmpId(), r.item); st.evEd = null; evPaintEd(st); evAfterChange(st); return true;
  }
  if (t.closest('#fst-ed [data-stx-save]')) {
    const root = document.querySelector('#fst-ed [data-stx]'); const r = readStx(root);
    if (!r.body) { const er = root.querySelector('[data-evx-err]'); er.hidden = false; er.textContent = 'Cần có nội dung.'; return true; }
    evqSet(st, 'story', st.evEd.id || tmpId(), r); st.evEd = null; evPaintEd(st); evAfterChange(st); return true;
  }
  return false;
}
// After the person is saved: the pending events and stories, one request each (editors) or one suggestion each.
async function evFlush(st, pid) {
  while (st.evq && st.evq.length) {
    const q = st.evq[0];
    await evApiSave({ fam: st.fam, p: { id: pid }, kind: q.kind, id: q.action === 'add' ? null : q.id, item: q.item, direct: !st.suggest, action: q.action });
    st.evq.shift();
  }
  evInvalidate(st.fam, pid);
}
const fpE = (s) => esc(s ?? '');
const FL2 = (k) => F.find((f) => f[0] === k)?.[1] || k;
// A field with its inline error slot (under the field, filled by fpShowErrs).
const fpW = (k, wide, inner) => `<div class="fld-w${wide ? ' wide' : ''}">${inner}<p class="fld-err" data-err="${k}" hidden></p></div>`;
const fpIn = (k, label, d, wide = false, extra = '') => fpW(k, wide, `<label class="fld">${esc(label)}<input name="${k}" value="${fpE(d[k])}" autocomplete="off" ${extra}></label>`);
const fpParentText = (x) => `${x.data.name}${x.data.gen ? ' · đời ' + x.data.gen : ''}`;
const fpPickDesc = (x) => [x.data.gen ? 'đời ' + x.data.gen : '', years(x.data), x.data.place && x.data.place.split(/[,→]/)[0].trim()].filter(Boolean).join(' · ');

// The contact list in the person form: rows of [type][value][remove], then "+ Thêm liên hệ" and the import link.
const ctItems = (st) => { try { const a = JSON.parse(st.v.contacts || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const ctIdxOf = (el) => Number(el.closest('[data-ct-row]')?.dataset.ctRow ?? -1);
const ctInputOf = (c) => CTYPE[c.type] || CTYPE.other;
function ctRowHtml(c, i) {
  const t = ctInputOf(c);
  return `<div class="ct-row" data-ct-row="${i}">
    <select class="ct-type" data-ct-type aria-label="Loại liên hệ">${CONTACT_TYPES.map((o) => `<option value="${o.id}" ${o.id === c.type ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
    <input class="ct-val" data-ct-val type="${t.input}" inputmode="${t.mode}" autocomplete="${t.ac}" placeholder="${esc(t.ph)}" aria-label="${esc(t.label)}" value="${fpE(c.value)}">
    <button type="button" class="ct-del" data-ct-del="${i}" aria-label="Bớt dòng ${esc(t.label)}">×</button></div>`;
}
const ctListHtml = (items) => items.map(ctRowHtml).join('');
// The one privacy control of the contact rows: drawn only when there is a row (or it is already on), so a new person shows none.
function ctPubHtml(st) {
  if (!ctItems(st).length && st.v.contact_public !== 'yes') return '';
  return fpW('contact_public', true, `<label class="fld">Hiện liên hệ công khai?<select name="contact_public"><option value="" ${st.v.contact_public !== 'yes' ? 'selected' : ''}>Không</option><option value="yes" ${st.v.contact_public === 'yes' ? 'selected' : ''}>Có</option></select></label>`);
}
function ctEditorHtml(st) {
  return `<div class="ct-wrap wide"><div class="ct-list" data-ct-list${ctItems(st).length ? '' : ' hidden'}>${ctListHtml(ctItems(st))}</div><div data-ct-pub${ctPubHtml(st) ? '' : ' hidden'}>${ctPubHtml(st)}</div>
    <p class="fld-err" data-err="contacts" hidden></p>
    <div class="ct-acts"><button type="button" class="btn gh sm" data-ct-add>${FORMS_VI.add_contact}</button>
    <button type="button" class="linkbtn" data-ct-import>Nhập từ danh bạ</button></div></div>`;
}
// The rows as they are on the page (typed values included).
function ctReadDom(form) {
  return [...form.querySelectorAll('[data-ct-row]')].map((r) => ({ type: r.querySelector('[data-ct-type]').value, value: r.querySelector('[data-ct-val]').value }));
}
// Redraws the rows from the state; focuses one row's field when asked.
function ctRedraw(form, st, focusIdx = -1, focusField = 'val') {
  const host = form.querySelector('[data-ct-list]'); if (!host) return;
  host.innerHTML = ctListHtml(ctItems(st)); host.hidden = !ctItems(st).length;
  const pub = form.querySelector('[data-ct-pub]'); if (pub) { pub.innerHTML = ctPubHtml(st); pub.hidden = !pub.innerHTML; }
  if (focusIdx >= 0) host.querySelector(`[data-ct-row="${focusIdx}"] [data-ct-${focusField}]`)?.focus();
}
// One change to the list: the typed values first, then the change, then the redraw, the live check and the draft.
function ctMutate(form, st, fn, focusIdx = -1, focusField = 'val') {
  fpSync(form, st);
  const list = ctItems(st); fn(list);
  st.v.contacts = JSON.stringify(list);
  ctRedraw(form, st, focusIdx, focusField);
  FORM.formDirty = true; fpLive(form, st); fpDraftSave(form, st);
}
// Họ khác rows: one row per surname mark (names). The state holds the list as JSON text, like the contacts. A row shows
// only surname, type and the year it starts; every other field of the mark (confidence, source, Hán, reason, to) is kept
// as loaded, so saving never drops it. A row with no surname and no year is blank and is left out on save.
const snItems = (st) => { try { const a = JSON.parse(st.v.names || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const snRowHtml = (e, i) => `<div class="sn-row" data-sn-row="${i}">
    <input class="ct-val" data-sn-name value="${fpE(e.surname)}" maxlength="40" autocomplete="off" aria-label="${esc(FORMS_VI.surname_ph)}" placeholder="${esc(FORMS_VI.surname_ph)}">
    <select class="ct-type" data-sn-type aria-label="Loại mốc họ">${NAME_TYPES.map((t) => `<option value="${t}" ${t === (e.type || 'changed') ? 'selected' : ''}>${esc(SN.TYPE_LABEL[t])}</option>`).join('')}</select>
    <input class="sn-yr" data-sn-year value="${fpE(e.from)}" size="6" maxlength="20" inputmode="numeric" autocomplete="off" aria-label="${esc(FORMS_VI.surname_year)}" placeholder="1232">
    <button type="button" class="ct-del" data-sn-del="${i}" aria-label="${esc(FORMS_VI.surname_remove)}" title="${esc(FORMS_VI.surname_remove)}">×</button></div>`;
const snListHtml = (st) => snItems(st).map(snRowHtml).join('');
// The rows as they are on the page (typed values included), merged over the loaded marks by position.
function snReadDom(form, st) {
  const rows = [...form.querySelectorAll('[data-sn-row]')].map((r) => ({ type: r.querySelector('[data-sn-type]').value, surname: r.querySelector('[data-sn-name]').value, from: r.querySelector('[data-sn-year]').value }));
  return marksOfRows(snItems(st), rows);
}
function snRedraw(form, st, focusIdx = -1) {
  const host = form.querySelector('[data-sn-list]'); if (!host) return;
  host.innerHTML = snListHtml(st);
  if (focusIdx >= 0) host.querySelector(`[data-sn-row="${focusIdx}"] [data-sn-name]`)?.focus();
}
// One change to the rows: the typed values first, then the change, then the redraw, the live check and the draft.
function snMutate(form, st, fn, focusIdx = -1) {
  fpSync(form, st);
  const list = snItems(st); fn(list);
  st.v.names = JSON.stringify(list);
  snRedraw(form, st, focusIdx);
  FORM.formDirty = true; fpLive(form, st); fpDraftSave(form, st);
}

// The list as the draft and the conflict check compare it (text), and whether a saved field differs from the record.
const baseVal = (rec, k) => (k === 'contacts' ? JSON.stringify(contactList(rec)) : k === 'names' ? JSON.stringify(namesOfRecord(rec)) : String(rec[k] ?? ''));
const differs = (k, rec, v) => (k === 'contacts' ? !sameList(contactList(rec), v) : k === 'names' ? JSON.stringify(namesOfRecord(rec)) !== JSON.stringify(v || [])
  : String(rec[k] ?? '') !== String(v ?? ''));

// Blocks of the form. Only-mode (a single action such as "Vợ / chồng") gets a plain list of those fields.
// The form state (st.v) holds a value for every field of the form, drawn or not. An accordion panel is drawn from that
// state the first time it opens, so a closed section costs no inputs; save, suggest and drafts read the state, so every
// section counts, drawn or not. Only-mode (a single action such as "Vợ / chồng") draws a plain list of its fields.
const FP_CONTACT = ['contact_public']; // the contact list ('contacts') is members-only: fpKeys adds it
// Fields of the form for this viewer (guests have no contact fields); only-mode: the listed fields.
const fpKeys = (only, member) => (only ? new Set(only) : new Set([...FP_SIMPLE.filter((k) => member || !FP_CONTACT.includes(k)),
  'sex', 'parent', 'other_parent', 'birth_smart', 'birth_cal', 'birth_year', 'death_smart', 'death_cal', 'death_year', 'dead', 'gio_lunar', 'burial', ...(member ? ['contacts'] : [])]));
// The values the form starts with: the record (or the merged suggestion, or the prefill of a new person).
function fpInitVals(st) {
  const { d } = st; const v = {};
  for (const k of st.keys) v[k] = d[k] == null ? '' : String(d[k]);
  if (st.keys.has('sex')) v.sex = d.sex === 'm' || d.sex === 'f' ? d.sex : '';
  for (const p of ['birth', 'death']) { // a date in another calendar: its text as typed (and the estimated year of Lịch cũ)
    if (!st.keys.has(`${p}_smart`)) continue;
    const cal = d[`${p}_cal`] || ''; const yr = p === 'birth' ? d.born : d.died;
    v[`${p}_smart`] = cal ? (d[`${p}_text`] || '') : smartText(d[`${p}_date`], yr);
    v[`${p}_cal`] = cal; v[`${p}_year`] = cal === 'text' ? String(yr ?? '') : '';
  }
  if (st.keys.has('dead')) v.dead = isDead(d) ? 'on' : '';
  if (st.keys.has('contact_public')) v.contact_public = d.contact_public === 'yes' ? 'yes' : '';
  if (st.keys.has('contacts')) v.contacts = JSON.stringify(contactList(d)); // the list, as JSON text (a draft holds text too)
  if (st.keys.has('names')) v.names = JSON.stringify(namesOfRecord(d)); // the surname marks, in timeline order (JSON text)
  return v;
}
// A date field (Ngày sinh, Ngày mất): a short placeholder, the ⓘ help beside the label, and the auto lunar hint under it.
// The lunar itself (with its Sửa override) sits in Thêm chi tiết; the hint is shown only when the date is exact.
// The shared date field (date-field.js) with the form's input names: the text (k_smart), the calendar (k_cal) and the year (k_year).
// p: 'birth' or 'death'. The hint under it is the shared one (the solar date, or the Lịch phụ hint of Dương lịch).
const fpDateField = (p, label, st) => { const k = `${p}_smart`; return fpW(k, true, `<div data-pdate="${p}">${dateFieldHtml({ id: k, label, text: st.v[k] ?? '', cal: st.v[`${p}_cal`] ?? '', year: st.v[`${p}_year`] ?? '', help: `<details class="evx-help"><summary aria-label="${esc(FORMS_VI.date_help_label)}">ⓘ</summary><p class="sub">${esc(FORMS_VI.date_help)}</p></details>`, names: { text: k, cal: `${p}_cal`, year: `${p}_year` } })}</div>`); };
const fpDeath = (st) => fpDateField('death', 'Ngày mất', st);
// A date field's reading from the state (birth or death): the smart-date result, with the calendar (person-date.js).
const pdateOf = (st, p) => personDateRead({ text: st.v[`${p}_smart`], cal: st.v[`${p}_cal`], year: st.v[`${p}_year`] });
// Cha/mẹ: the chosen parent, or the search box (only one of the two is in the page).
function fpPickBox(st) {
  const par = st.v.parent ? M.byId.get(st.v.parent) : null;
  return `<div class="fld-w wide fp-pick"><span class="fld-l" id="pk-l">Cha/mẹ</span>
      ${par ? `<div class="pk-chosen"><span class="pk-name">${fpE(fpParentText(par))}</span> <button type="button" class="linkbtn" data-pk-clear>Bỏ chọn</button></div>`
        : '<input type="search" class="pk-q" placeholder="Gõ tên cha hoặc mẹ" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="pk-list" aria-labelledby="pk-l">'}
      <div class="pk-list" id="pk-list" role="listbox" hidden></div>
      <input type="hidden" name="parent" value="${fpE(st.v.parent)}">
      <p class="fld-err" data-err="parent" hidden></p></div>`;
}
// The inner blocks of the one accordion section left: the events and stories editor (members' and editors' people).
function fpBody(st, id) { return id === 'su' ? evFormBody(st) : ''; }
// Always on the page: Họ tên, the links to add another name or surname, Giới tính, Cha/mẹ, Ngày sinh, Đã khuất (and
// Ngày mất), and the contact rows for members. Nothing else is drawn by default.
function fpEssentials(st) {
  const v = st.v; const { suggest } = st;
  const tableRel = S.relOf(st.p?.fam || st.fam || S.curFamily()).source === 'table';
  const names = !!(v.alias || v.title_name);
  const aliasHtml = names ? `<div class="fp-2col">${fpIn('alias', 'Tên khác', v)}${fpIn('title_name', 'Tên húy / tự / hiệu', v)}</div>`
    : '<button type="button" class="linkbtn fp-expand" data-expand>＋ Tên khác, tên húy</button>';
  const dead = v.dead === 'on';
  return fpIn('name', 'Họ tên', v, true, 'required')
    + `<div class="fp-more wide"><div class="fp-links"><div data-alias-host>${aliasHtml}</div>${suggest ? '' : `<button type="button" class="linkbtn" data-sn-add>${FORMS_VI.add_surname}</button>`}</div>`
    + (suggest ? '' : `<div class="sn-list" data-sn-list>${snListHtml(st)}</div><p class="fld-err" data-err="names" hidden></p>`) + '</div>'
    + `<fieldset class="fp-field wide"><legend>Giới tính</legend><div class="fp-seg2" role="radiogroup">
      <label class="fp-seg-o"><input type="radio" name="sex" value="m" ${v.sex === 'm' ? 'checked' : ''}>Nam</label>
      <label class="fp-seg-o"><input type="radio" name="sex" value="f" ${v.sex === 'f' ? 'checked' : ''}>Nữ</label></div></fieldset>`
    + (tableRel ? '<p class="sub wide">Cha mẹ, vợ/chồng và con sửa ở mục Quan hệ trên hồ sơ.</p>' : fpPickBox(st))
    + fpDateField('birth', 'Ngày sinh', st)
    + ((suggest && !S.isMember()) ? '<p class="sub wide">Ngày đầy đủ chỉ thành viên xem được. Bạn có thể góp ý ngày sinh đầy đủ.</p>' : '')
    + `<label class="fp-switch wide"><input type="checkbox" name="dead" role="switch" ${dead ? 'checked' : ''}><span>Đã khuất</span></label>`
    + `<div class="fp-death wide" data-death data-on="${dead ? '1' : ''}"${dead ? '' : ' hidden'}>${dead ? fpDeath(st) : ''}</div>`
    + (st.keys.has('contacts') ? ctEditorHtml(st) : '');
}
// Nơi sống, Nghề, Học vấn and Tôn giáo are timeline events (Dòng đời), so the fold links to adding one of each type. A value the
// old field still holds is shown read-only ("Hiện tại") with "Chuyển thành sự kiện"; saving keeps the field (nothing is
// cleared on save). Editors (not suggestions) can clear it with "Bỏ giá trị này". A new person has no id yet: the links wait.
const FP_EV_LINKS = [['place', 'chuyen_nha', FORMS_VI.link_place], ['job', 'nghe', FORMS_VI.link_job], [null, 'hoc', FORMS_VI.link_edu], ['religion', 'ton_giao', FORMS_VI.link_religion]];
const fpEvHref = (fam, pid, qs = '') => S.famHash(fam, `su-kien/${pid}?${qs}`);
function fpEvBlockHtml(st) {
  if (!st.p?.id) return `<p class="sub wide" data-fp-evs>${fpE(FORMS_VI.ev_after_save)}</p>`;
  const fam = famOfP(st.p); const canClear = S.isEditor() && !st.suggest;
  const links = FP_EV_LINKS.map(([, type, label]) => `<a class="linkbtn" href="${fpEvHref(fam, st.p.id, `type=${type}`)}">${fpE(label)}</a>`).join('');
  // one "Hiện tại" line per field that still holds a value, under the link row
  const cur = FP_EV_LINKS.filter(([k]) => k && String(st.v[k] ?? '').trim()).map(([k, type]) => {
    const v = String(st.v[k]).trim();
    const back = fpEvHref(fam, st.p.id, `type=${type}&${k === 'place' ? 'place' : 'desc'}=${encodeURIComponent(v)}`);
    return `<p class="sub fp-cur">${fpE(FORMS_VI.cur_value)} <b>${fpE(v)}</b> · <a class="linkbtn" href="${back}">${fpE(FORMS_VI.convert_ev)}</a>${canClear ? ` · <button type="button" class="linkbtn" data-fp-clear="${k}">${fpE(FORMS_VI.clear_field)}</button>` : ''}</p>`;
  }).join('');
  return `<div class="fp-evs wide" data-fp-evs><div class="fp-links">${links}</div>${cur}</div>`;
}
// The rare fields behind "Thêm chi tiết". A field with a part label shows in the closed summary when it holds a value.
function fpFoldBody(st) {
  const v = st.v; const table = S.relOf(st.p?.fam || st.fam || S.curFamily()).source === 'table';
  const inP = (k, label, part, wide = false, extra = '') => fpW(k, wide, `<label class="fld"${part ? ` data-disc-part="${fpE(part)}"` : ''}>${esc(label)}<input name="${k}" value="${fpE(v[k])}" autocomplete="off" ${extra}></label>`);
  const photo = `<div class="fld-w wide"><div class="fld">Ảnh<div class="phup">${v.photo ? `<img src="${fpE(v.photo)}" alt="">` : ''}<input name="photo" value="${fpE(v.photo)}" placeholder="Dán link ảnh${st.suggest ? '' : ' hoặc chọn ảnh'}">${st.suggest ? '' : '<label class="btn gh sm">Chọn ảnh<input type="file" accept="image/*" hidden data-photo></label>'}</div>${st.suggest ? '' : '<span class="sub" data-photomsg></span>'}</div></div>`;
  return `<div class="fgrid">${inP('name_han', 'Tên chữ Hán (tùy chọn)', FORMS_VI.han_short, true, 'lang="zh-Hant" placeholder="Nhập chữ Hán"')}`
    + (table ? '' : inP('spouse', 'Vợ/chồng', 'Vợ/chồng', true) + '<div data-oth-host></div>')
    + inP('married', 'Năm cưới', 'Năm cưới', false)
    + `<div class="fp-2col wide"><div class="fp-au fld-w" data-au="gen"></div><div class="fp-au fld-w" data-au="thu"></div></div>`
    + `<div class="fp-au fld-w wide" data-au="birth_lunar"></div><div class="fp-au fld-w wide" data-au="death_lunar"${v.dead === 'on' ? '' : ' hidden'}></div>`
    + inP('gio_lunar', 'Ngày giỗ (ÂL), nếu khác ngày mất', FORMS_VI.gio_short, true)
    + inP('burial', 'Nơi an táng', 'Nơi an táng', true)
    + inP('birth_place', 'Nơi sinh', 'Nơi sinh', true)
    + fpEvBlockHtml(st)
    + photo
    + inP('note', 'Ghi chú', 'Ghi chú', true)
    + inP('verify', 'Cần xác minh', 'Cần xác minh', true)
    + inP('source', 'Nguồn', 'Nguồn', true)
    + `<label class="fld wide">${esc(GOVV.reason_label)}<input name="reason" maxlength="200" autocomplete="off" placeholder="${esc(GOVV.reason_ph)}"></label>` + '</div>';
}
// The fold opens by itself when a field in it holds a value (an edit or a suggestion of a person who has one).
const FP_FOLD = new Set(['name_han', 'spouse', 'married', 'other_parent', 'gio_lunar', 'burial', 'birth_place', 'place', 'job', 'religion', 'photo', 'note', 'verify', 'source', 'gen', 'thu', 'birth_lunar', 'death_lunar']);
// A stored lunar that the date does not give (typed by someone, or a lunar with no exact date) opens the fold for it.
function lunarTyped(st, k) {
  const stored = String(st.d[`${k}_lunar`] ?? '').trim(); if (!stored) return false;
  const sol = pdateOf(st, k);
  if (!sol.ok || sol.kind !== 'full') return true;
  return stored !== (sol.lunar ?? lunarOf(sol.day, sol.month, +sol.year).stored);
}
function fpFoldOpen(st) {
  return foldHasValue(st.v, S.relOf(st.p?.fam || st.fam || S.curFamily()).source === 'table') || lunarTyped(st, 'birth') || (st.v.dead === 'on' && lunarTyped(st, 'death'));
}
// Blocks of the form. Only-mode draws a plain list of its fields; otherwise the essentials, the events section (existing people),
// the "Thêm chi tiết" fold, then the suggestion cards.
function fpSections(st) {
  if (st.only) return `${card(`<div class="fgrid">${st.only.map((k) => fpIn(k, FL2(k), st.v, FP_WIDE.includes(k))).join('')}</div>`, { tag: 'section', cls: 'fp-sec' })}`;
  let out = `<div class="fgrid fp-main">${fpEssentials(st)}</div>`;
  if (st.p && !st.patch) out += `<div class="acc-group">${accItem({ id: 'su', title: 'Sự kiện & câu chuyện' })}</div>`; // events and stories: members' and editors' people (not new people)
  out += `<div class="fp-fold" data-fp-fold>${moreFold(FORMS_VI.more, fpFoldBody(st), fpFoldOpen(st), { disc: true })}</div>`;
  if (st.patch) out += `${card(`<h3 class="fp-h">Ghi chú</h3><div class="fgrid"><label class="fld wide">Ghi chú (cho người quản lý)<input name="suggest_note" maxlength="1000" autocomplete="off" value="${fpE(st.patch.note)}"></label></div>`, { tag: 'section', cls: 'fp-sec' })}`;
  if (st.contrib) out += `${card(`<h3 class="fp-h">Người góp ý</h3><div class="fgrid">
      <label class="fld">Tên của bạn<input name="by_name" maxlength="80" autocomplete="name"></label>
      <label class="fld">SĐT / Email (để người quản lý liên hệ)<input name="by_contact" maxlength="200" autocomplete="off"></label>
      <label class="fld wide">Ghi chú (cho người quản lý)<input name="suggest_note" maxlength="1000" autocomplete="off" value="${fpE(st.note_hint || '')}"></label></div>
      <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>`, { tag: 'section', cls: 'fp-sec' })}`;
  return out;
}
// The drawn inputs into the state (the closed panels keep theirs). Every change goes through here before it is read.
function fpSync(form, st) {
  if (st.keys.has('contacts') && form.querySelector('[data-ct-list]')) st.v.contacts = JSON.stringify(ctReadDom(form));
  if (st.keys.has('names') && form.querySelector('[data-sn-list]')) st.v.names = JSON.stringify(snReadDom(form, st));
  for (const el of form.querySelectorAll('input[name],select[name]')) {
    const n = el.name; if (!st.keys.has(n) || el.type === 'file') continue;
    if (el.type === 'checkbox') st.v[n] = el.checked ? 'on' : '';
    else if (el.type === 'radio') { if (el.checked) st.v[n] = el.value; }
    else st.v[n] = el.value;
  }
}
// The state into the drawn inputs (a draft restore).
function fpPushDom(form, vals) {
  for (const [n, x] of Object.entries(vals)) {
    form.querySelectorAll(`[name="${n}"]`).forEach((el) => {
      if (el.type === 'file') return;
      if (el.type === 'radio') el.checked = el.value === x;
      else if (el.type === 'checkbox') el.checked = x === 'on';
      else el.value = x;
    });
  }
}
// Draws one accordion panel from the state, the first time it opens (its chips and errors are painted by fpLive).
function fpRender(form, st, id) {
  if (st.only || st.rendered.has(id)) return;
  const panel = document.getElementById('acc-p-' + id); if (!panel) return;
  st.rendered.add(id);
  panel.innerHTML = `<div class="fgrid">${fpBody(st, id)}</div>`;
}
// Opens the "Thêm chi tiết" fold: an error or a conflict in one of its fields must be on the page.
function fpOpenFold(form) { const d = form.querySelector('[data-fp-fold] > details'); if (d) d.open = true; }
// The death block exists only for a deceased person (its inputs are not in the page otherwise).
function fpPaintDeath(form, st, dead) {
  const host = form.querySelector('[data-death]'); if (!host) return;
  host.hidden = !dead; // a living person has no empty block (no gap in the grid)
  // the lunar chip of a living person is not rendered at all (a hidden host with a "Sửa" button fails the hidden-controls audit)
  const dl = form.querySelector('[data-au="death_lunar"]');
  if (dl) { dl.hidden = !dead; if (dead) fpPaintAu(form, st, 'death_lunar'); else { dl.dataset.h = ''; dl.innerHTML = ''; } }
  const want = dead ? '1' : '';
  if (host.dataset.on === want) return;
  host.dataset.on = want; host.innerHTML = dead ? fpDeath(st) : '';
  const dp = host.querySelector('[data-pdate="death"]'); if (dp) wireDateField(dp);
}

// Current values of every field, the auto values, and the inline errors. Pure read of the form; no save.
// Current values of every field (from the state), the auto values, and the inline errors. No save.
function fpResolve(form, st) {
  fpSync(form, st);
  const { d, only, v } = st;
  const sv = (k) => String(v[k] ?? '').trim();
  const has = (k) => st.keys.has(k);
  const errs = {};
  const err = (k, msg) => { if (!errs[k]) errs[k] = msg; };
  const vals = {};
  const on = (k) => !only || only.includes(k);
  const put = (k, x) => { if (on(k)) vals[k] = x ?? ''; };
  const ovOf = (k) => { const a = st.A[k]; return a ? ((a.v ?? '').trim() || null) : null; };
  const eff = {};
  const dead = !only && sv('dead') === 'on';
  for (const k of FP_SIMPLE) if (has(k)) put(k, sv(k));
  if (has('name_han')) { const he = hanNameError(sv('name_han')); if (he) err('name_han', he); }
  if (only) { st.eff = eff; return { vals, errs, dead, eff }; }
  put('sex', sv('sex'));
  if (has('contact_public')) put('contact_public', sv('contact_public'));
  if (has('contacts')) {
    const rows = ctItems(st);
    const bad = rows.map((c, i) => [c, i]).find(([c]) => String(c.value || '').trim() && contactError(c));
    if (bad) err('contacts', `Dòng ${bad[1] + 1}: ${contactError(bad[0])}`);
    put('contacts', cleanList(rows));
  }
  if (has('names')) {
    const list = namesClean(snItems(st)); const bad = namesError(list);
    if (bad) err('names', bad.replace(/^names: /, ''));
    put('names', list);
  }
  put('gio_lunar', sv('gio_lunar'));
  put('burial', sv('burial'));
  const parentId = sv('parent');
  put('parent', parentId);
  put('other_parent', parentId ? sv('other_parent') : '');
  // Ngày sinh, Ngày mất
  // (another calendar: the solar date, when known, is born/birth_date; the calendar and the text as typed are kept too)
  const bp = pdateOf(st, 'birth');
  if (!bp.ok) err('birth_smart', bp.error);
  const dp = dead ? pdateOf(st, 'death') : { ok: true, kind: 'empty' };
  if (!dp.ok) err('death_smart', dp.error);
  const bok = bp.ok ? bp : { kind: 'empty' }; const dok = dp.ok ? dp : { kind: 'empty' };
  if (dead && bok.kind !== 'empty' && cmpDate(dok, bok) < 0) err('death_smart', 'Năm mất trước năm sinh.');
  // born, birth_date (and died, death_date); the calendar and its text only for another calendar (person-date.js)
  const stored = { ...personDateStored('birth', bp, { text: sv('birth_smart'), cal: sv('birth_cal'), recordCal: d.birth_cal }),
    ...personDateStored('death', dp, { on: dead, text: sv('death_smart'), cal: sv('death_cal'), recordCal: d.death_cal }) };
  for (const [k, x] of Object.entries(stored)) put(k, x);
  put('living', dead ? 'dead' : d.living === 'dead' ? 'living' : (d.living ?? ''));
  // Đời
  const ovg = ovOf('gen'); let gen; let genAuto;
  if (ovg != null) {
    if (!/^\d{1,2}$/.test(ovg) || +ovg < 1 || +ovg > 30) err('gen', 'Đời là số từ 1 đến 30.');
    gen = Number(ovg);
  } else { genAuto = !parentId && !st.p && d.gen ? undefined : suggestGen(parentId, M.byId); gen = genAuto === undefined ? d.gen : genAuto; }
  put('gen', gen ?? '');
  eff.gen = { raw: gen == null ? '' : String(gen), text: gen == null ? 'chưa rõ' : String(gen), auto: ovg == null,
    hint: ovg != null ? 'sửa tay' : !parentId ? (genAuto === undefined ? 'điền sẵn' : 'người gốc') : genAuto === undefined ? 'cha/mẹ chưa có đời' : 'tự tính' };
  // Thứ
  const ovt = ovOf('thu'); const year = yearOfData({ born: yrOf(bok), birth_date: fullDate(bok) });
  let thuAuto = null; let thu;
  if (ovt != null) thu = ovt;
  else { thuAuto = suggestThu({ parentId, selfId: st.p ? st.p.id : null, year, people: M.ps, base: st.base }); thu = thuAuto == null ? (d.thu ?? '') : String(thuAuto); }
  put('thu', thu);
  eff.thu = { raw: thu == null ? '' : String(thu), text: thu || 'chưa rõ', auto: ovt == null,
    hint: ovt != null ? 'sửa tay' : thuAuto != null ? 'tự tính (theo năm sinh)' : !parentId ? 'chọn cha/mẹ để tự tính' : 'nhập năm sinh để tự tính' };
  // Âm lịch (sinh, mất)
  const lunar = (k, sol, storedFallback, okHint) => {
    const ov = ovOf(k);
    if (ov != null) {
      if (!/^\d{1,2}\/\d{1,2}( nhuận)?$/.test(ov)) err(k, 'Nhập ngày/tháng âm, ví dụ 12/2.');
      put(k, ov); eff[k] = { raw: ov, text: ov, auto: false, hint: 'sửa tay' }; return;
    }
    if (sol.kind === 'full' && sol.lunar) { put(k, sol.lunar); eff[k] = { raw: sol.lunar, text: sol.lunar, auto: true, hint: 'tự tính', computed: true }; return; } // vn-lunar typed: the lunar day as typed
    if (sol.kind === 'full') {
      const lu = lunarOf(sol.day, sol.month, +sol.year);
      // a stored lunar that is not the computed one of the record's saved date was typed: it is kept (old data keeps saving)
      const orig = parseSmartDate(String(d[k === 'birth_lunar' ? 'birth_date' : 'death_date'] || ''));
      const origLu = orig.ok && orig.kind === 'full' ? lunarOf(orig.day, orig.month, +orig.year).stored : null;
      if (storedFallback && storedFallback !== origLu) { put(k, storedFallback); eff[k] = { raw: storedFallback, text: storedFallback, auto: false, hint: 'sửa tay' }; }
      else { put(k, lu.stored); eff[k] = { raw: lu.stored, text: lu.label, auto: true, hint: 'tự tính', computed: true }; }
    } else {
      put(k, storedFallback ?? ''); eff[k] = storedFallback ? { raw: storedFallback, text: storedFallback, auto: true, hint: okHint } : { raw: '', text: 'Nhập ngày đủ để tự tính', ph: true, auto: true, hint: '' };
    }
  };
  lunar('birth_lunar', bok, d.birth_lunar, 'nhập ngày sinh đủ ngày/tháng/năm');
  if (dead) lunar('death_lunar', dok, d.death_lunar, 'nhập ngày mất đủ ngày/tháng/năm');
  else { put('death_lunar', ''); }
  st.eff = eff;
  return { vals, errs, dead, eff };
}

// Show the inline errors (and only them) under the fields.
function fpShowErrs(form, errs) {
  form.querySelectorAll('[data-err]').forEach((p) => {
    const k = p.dataset.err; p.textContent = errs[k] || ''; p.hidden = !errs[k];
    const inp = form.querySelector(`[name="${k}"],[data-ov="${k}"]`);
    if (inp) inp.setAttribute('aria-invalid', errs[k] ? 'true' : 'false');
  });
}

// One auto chip (Đời, Thứ, Âm lịch): the value and its origin, or the override editor after "Sửa".
function fpPaintAu(form, st, k, force = false) {
  const host = form.querySelector(`[data-au="${k}"]`); if (!host || host.hidden) return; // a hidden host is not painted (see fpPaintDeath)
  const a = st.A[k];
  if (a && a.open && !force) return; // the open editor keeps what is typed
  const e = st.eff[k] || {};
  const html = a && a.open
    ? `<label class="fld">${esc(FP_AU_INPUT[k])}<input data-ov="${k}" value="${fpE(a.v)}" inputmode="${k === 'gen' ? 'numeric' : 'text'}" autocomplete="off"></label>
       <button type="button" class="linkbtn" data-au-reset="${k}">Tự tính</button><p class="fld-err" data-err="${k}" hidden></p>`
    : `<span class="fld-l">${esc(FP_AU[k])}</span><div class="fp-ro${e.ph ? ' ph' : ''}"><span class="fp-ro-v">${fpE(e.text || '—')}</span>${e.hint ? `<span class="fp-ro-h">${fpE(e.hint)}</span>` : ''}<button type="button" class="linkbtn fp-ro-e" data-au-edit="${k}">Sửa</button></div><p class="fld-err" data-err="${k}" hidden></p>`;
  if (host.dataset.h !== html) { host.dataset.h = html; host.innerHTML = html; }
}

// Options of "Mẹ/cha thứ hai": the spouses of the chosen parent. One spouse is selected by itself.
// Options of "Mẹ/cha thứ hai": the spouses of the chosen parent. One spouse is selected by itself. The value lives in the
// state, so it is kept while the parent's panel is closed.
function fpOtherOpts(form, st, parentChanged) {
  fpSync(form, st);
  const pid = st.v.parent;
  const inl = pid ? M.inlaws(pid) : [];
  let cur = parentChanged ? '' : (st.v.other_parent || st.d.other_parent || '');
  const opts = inl.map((q) => [q.id, q.data.name + (q.data.spouse_n ? ` (vợ/chồng ${q.data.spouse_n})` : '')]);
  if (cur && !opts.some(([x]) => x === cur)) { const q = M.byId.get(cur); opts.push([cur, q ? q.data.name : cur]); }
  if (!pid) cur = '';
  else if (!cur && inl.length === 1 && (parentChanged || !st.p)) cur = inl[0].id; // one spouse: picked for a new person or a parent just chosen; an existing record is not changed on load
  st.v.other_parent = cur;
  const host = form.querySelector('[data-oth-host]'); if (!host) return;
  if (!pid) { host.innerHTML = ''; return; }
  if (!host.firstElementChild) host.innerHTML = '<div class="fld-w" data-oth><label class="fld">Mẹ/cha thứ hai<select name="other_parent"></select></label><p class="sub fld-hint" data-oth-note></p><p class="fld-err" data-err="other_parent" hidden></p></div>';
  const sel = host.querySelector('select[name="other_parent"]');
  sel.innerHTML = '<option value="">Chưa rõ</option>' + opts.map(([x, t]) => `<option value="${fpE(x)}">${fpE(t)}</option>`).join('');
  sel.value = cur;
  host.querySelector('[data-oth-note]').textContent = !inl.length ? 'Chưa có vợ/chồng của cha/mẹ này trong dữ liệu.' : '';
}

// Cha/mẹ: type-ahead (fuzzy.js), excluding the person and their descendants (no loops). Delegated from the form, so it
// works on the box after each redraw.
function fpPickExcluded(st) {
  const s = new Set();
  const walk = (id) => { if (s.has(id)) return; s.add(id); for (const c of M.kids(id)) walk(c.id); };
  if (st.p) walk(st.p.id);
  return s;
}
function fpPickSearch(form, st, q) {
  const list = form.querySelector('.pk-list'); if (!list) return;
  const v = q.value.trim(); if (!v) { list.hidden = true; return; }
  const ex = fpPickExcluded(st);
  const hits = searchPeople(M.ps.filter((x) => !ex.has(x.id) && st.famPeople(x)), v, { limit: 6 });
  list.innerHTML = hits.map((x) => personItem({ name: x.data.name }, { variant: 'compact', attrs: `role="option" data-pk="${fpE(x.id)}"`, sub: fpE(fpPickDesc(x)) })).join('')
    || '<span class="sub pad">Không thấy tên nào.</span>';
  list.hidden = false; q.setAttribute('aria-expanded', 'true');
}
function fpPickKey(form, st, e) {
  const list = form.querySelector('.pk-list'); if (!list) return;
  if (e.key === 'Enter') { const first = list.querySelector('[data-pk]'); if (first) { e.preventDefault(); fpPickSet(form, st, first.dataset.pk); } }
  else if (e.key === 'Escape') list.hidden = true;
}
// The parent becomes id ('' clears it): the state takes it, the box and the other-parent choice are drawn again, the form is re-checked.
// "Dòng họ" on the form changed (Tất cả): the pickers take the new family's people, the parent is cleared when it is not one of them,
// and the mode (edit or suggest) follows that family's role.
function fpSwitchFam(form, st, f) {
  if (!st.fams.includes(f) || f === st.fam) return;
  fpSync(form, st);
  st.fam = f; st.famPeople = (x) => (x.fam || 'duong') === f; st.suggest = modeOf(f); st.mode = st.suggest ? 'suggest' : 'edit';
  st.draftKey = draftKeyOf(f, st.suggest, st.p, st.patch);
  const save = $('#fpsave'); if (save) save.textContent = st.suggest ? 'Gửi góp ý' : 'Lưu';
  const note = $('#fpnote'); if (note) note.hidden = !st.suggest || !S.signedIn();
  FORM.formDirty = true;
  if (st.v.parent && !st.famPeople(M.byId.get(st.v.parent) || {})) st.v.parent = '';
  fpPickSet(form, st, st.v.parent || '');
  fpLive(form, st); fpDraftSave(form, st);
}
function fpPickSet(form, st, id) {
  if (id && !M.byId.get(id)) return;
  if (id && st.famPeople && !st.famPeople(M.byId.get(id))) return; // a parent belongs to the form's family
  fpSync(form, st); st.v.parent = id;
  const box = form.querySelector('.fp-pick'); if (box) box.outerHTML = fpPickBox(st);
  fpOtherOpts(form, st, true); FORM.formDirty = true; fpLive(form, st);
}

// Type-ahead for Cha/mẹ (fuzzy.js). Excludes the person and their descendants (no loops).

// Recompute and repaint everything that depends on the inputs: errors, auto chips, the death block.
// Recompute and repaint everything that depends on the inputs: errors, auto chips, the death block, and the summaries.
function fpLive(form, st) {
  const evh = form.querySelector('[data-fp-evs]'); const evHtml = evh ? fpEvBlockHtml(st) : ''; // the "Hiện tại" values follow the state (a clear, a draft)
  if (evh && evh.outerHTML !== evHtml) evh.outerHTML = evHtml;
  form.querySelectorAll('[data-ov]').forEach((el) => { const k = el.dataset.ov; if (st.A[k]) st.A[k].v = el.value; });
  const r = fpResolve(form, st);
  if (!st.only) {
    if (Object.keys(r.errs).some((k) => FP_FOLD.has(k))) fpOpenFold(form); // an error inside the fold opens it
    fpPaintDeath(form, st, r.dead);
  }
  for (const k of ['gen', 'thu', 'birth_lunar', 'death_lunar']) fpPaintAu(form, st, k);
  form.querySelectorAll('[data-pdate]').forEach((el) => paintDateField(el)); // the hint under each date and its year block
  fpShowErrs(form, r.errs);
  if (!st.only) fpSummaries(form, st, r);
  return r;
}
// The events section's one-line summary in its accordion header; "Chưa có" in grey when it is empty.
function fpSummaries(form, st) {
  const el = form.querySelector('[data-acc-sum="su"]'); if (!el) return;
  const txt = evSumText(st);
  el.textContent = txt || 'Chưa có'; el.classList.toggle('muted', !txt);
}

// ---------- drafts: saved on this device 800 ms after a change, offered back on reopen; never sent by themselves ----------
const fpNet = (x) => x instanceof TypeError || navigator.onLine === false;
async function fpQueue(item, st) {
  await S.queueAdd({ ...item, fam: item.fam || S.curFamily() }); // kept until the server takes it (store.flushQueue)
  await S.draftDelete(st.draftKey); FORM.formDirty = false;
  toast('Đang chờ mạng — sẽ gửi khi có mạng'); location.hash = gopyHref('mine');
}
const FP_NOSAVE = ['website'];
const FP_BIRTH = ['born', 'birth_date', 'birth_cal', 'birth_text']; const FP_DEATH = ['died', 'death_date', 'death_cal', 'death_text'];
const FP_MAP = { birth_smart: FP_BIRTH, birth_cal: FP_BIRTH, birth_year: FP_BIRTH, death_smart: FP_DEATH, death_cal: FP_DEATH, death_year: FP_DEATH,
  dead: ['living', ...FP_DEATH, 'death_lunar'] };
const FP_AUK = ['gen', 'thu', 'birth_lunar', 'death_lunar'];
// Every field's current value: the state, plus the inputs outside it (the suggestion's note and contact).
function fpRaw(form, st) {
  fpSync(form, st);
  const o = { ...st.v };
  form.querySelectorAll('input[name],select[name]').forEach((el) => {
    const n = el.name; if (st.keys.has(n) || FP_NOSAVE.includes(n) || el.type === 'file') return;
    if (el.type === 'checkbox') o[n] = el.checked ? 'on' : '';
    else if (el.type === 'radio') { if (el.checked) o[n] = el.value; else if (!(n in o)) o[n] = ''; }
    else o[n] = el.value;
  });
  return o;
}
function fpStatus(t) { const s = document.getElementById('fpstat'); if (s) s.textContent = t; }
export function fpDraftSave(form, st, now = false) {
  clearTimeout(st.dt);
  const run = async () => {
    if (st.draftHold || !form.isConnected) return;
    const cur = fpRaw(form, st); const changed = {};
    for (const k of Object.keys(cur)) if (cur[k] !== (st.raw0[k] ?? '')) changed[k] = cur[k];
    const over = {}; for (const k of FP_AUK) if (st.A[k]) over[k] = st.A[k];
    if (!Object.keys(changed).length && !Object.keys(over).length && !(st.evq || []).length) { await S.draftDelete(st.draftKey); fpStatus(''); return; }
    const base = {}; for (const n of Object.keys(changed)) for (const k of FP_MAP[n] || [n]) base[k] = baseVal(st.serverD, k);
    await S.draftSave(st.draftKey, { mode: st.mode, personId: st.p ? st.p.id : 'new', patchId: st.patch ? st.patch.id : null, changed, base, over, ev: st.evq || [] });
    FORM.formDraftSaved = true; fpStatus(`Đã lưu nháp ${fmtTime(Date.now())}`);
  };
  if (now) return run(); // resolves once the draft is written
  st.dt = setTimeout(run, 800);
  return undefined;
}
// On open: a draft of this form is offered (Tiếp tục | Bỏ nháp). From Góp ý của tôi "Tiếp tục" restores at once.
async function fpCheckDraft(form, st) {
  const dr = await S.draftGet(st.draftKey).catch(() => null);
  if (!dr || !form.isConnected) { st.draftHold = false; return; }
  if (st.autoDraft) { fpRestore(form, st, dr); return; }
  form.insertAdjacentHTML('beforebegin', `<div class="fp-draft" role="status"><p>Có bản nháp chưa gửi lúc ${fmtTime(dr.saved)} — </p><span class="fp-draft-acts">${dangerButton('Bỏ nháp', 'data-dr-drop', { size: 'sm' })} <button type="button" class="btn sm" data-dr-go>Tiếp tục</button></span></div>`);
  const bar = form.parentElement.querySelector('.fp-draft');
  bar.querySelector('[data-dr-go]').onclick = () => { bar.remove(); fpRestore(form, st, dr); };
  bar.querySelector('[data-dr-drop]').onclick = () => confirmDanger({ title: 'Bỏ bản nháp này?', lose: 'Các thay đổi chưa gửi trong bản nháp sẽ không được lưu.', confirm: 'Bỏ nháp', onConfirm: async () => { bar.remove(); await S.draftDelete(st.draftKey); st.draftHold = false; fpStatus(''); } });
}
function fpRestore(form, st, dr) {
  const changed = dr.changed || {};
  const names = Object.keys(changed);
  for (const n of names) if (st.keys.has(n)) st.v[n] = String(changed[n] ?? '');
  for (const k of Object.keys(dr.over || {})) st.A[k] = dr.over[k];
  if (Array.isArray(dr.ev)) { st.evq = dr.ev; const sec = document.getElementById('acc-p-su'); if (sec && st.rendered.has('su')) evAfterChange(st); }
  fpPushDom(form, changed);
  if (names.includes('contacts')) ctRedraw(form, st);
  if (names.includes('names')) snRedraw(form, st);
  const box = form.querySelector('.fp-pick'); if (box && names.includes('parent')) box.outerHTML = fpPickBox(st);
  fpOtherOpts(form, st, false);
  for (const k of FP_AUK) fpPaintAu(form, st, k, true);
  discRefresh(form); // the values were set by script (no input event): the fold's summary is refreshed here
  // conflict: the record changed on the server after the draft was made; the draft's value is kept and marked
  const cur = st.p ? (M.byId.get(st.p.id)?.data || {}) : {};
  for (const n of names) {
    const keys = FP_MAP[n] || [n];
    if (!keys.some((k) => baseVal(cur, k) !== String(dr.base?.[k] ?? ''))) continue;
    if (FP_FOLD.has(n)) fpOpenFold(form); // the marked field must be on the page
    const el = form.querySelector(`[name="${n}"]`); const w = el?.closest('.fld-w') || el?.parentElement;
    if (w && !w.querySelector('.fld-conf')) w.insertAdjacentHTML('beforeend', '<p class="fld-conf">Đã có người sửa</p>');
  }
  fpLive(form, st);
  st.draftHold = false; FORM.formDirty = true; FORM.formDraftSaved = true; fpDraftSave(form, st);
  fpStatus('Đã khôi phục bản nháp');
}
export function formPage(arg) {
  const view = route().view;
  const st0 = FORM.formSt && (view === 'them' ? FORM.formSt.kind === 'them' : FORM.formSt.kind === 'sua' && FORM.formSt.p?.id === arg) ? FORM.formSt : null;
  FORM.formHash = location.hash; FORM.formDirty = false; FORM.formDraftSaved = false;
  let p = st0?.p || null;
  if (view === 'sua' && !p) p = M.byId.get(arg) || null;
  if (view === 'sua' && !p) { main.innerHTML = '<h1>Sửa thông tin</h1><p class="sub">Không tìm thấy người này.</p>'; return; }
  const patch = st0?.patch || null;
  // "Tất cả": a new person is added to a family chosen on the form (the families in scope, last used first).
  const inAll = S.isAll() && view === 'them';
  const fams = inAll ? S.scopeFams() : [];
  if (inAll && !fams.length) { main.innerHTML = '<h1>Thêm người</h1><p class="sub">Theo dõi một dòng họ trước để thêm người.</p>'; return; }
  const used = S.getPrefs().fam_used || [];
  const usedRank = (f) => (used.indexOf(f) < 0 ? 1e9 : used.indexOf(f));
  const fam = inAll ? (fams.includes(st0?.fam) ? st0.fam : [...fams].sort((a, b) => usedRank(a) - usedRank(b))[0]) : S.curFamily();
  const suggest = modeOf(fam) || !!patch;
  const famMember = inAll ? fams.some((f) => isMemberRole(S.roleIn(f))) : S.isMember();
  const famPeople = (x) => (x.fam || 'duong') === fam;
  const serverD = p ? { ...p.data } : {};
  const d = patch ? { ...serverD, ...patch.d } : p ? { ...p.data } : { ...(st0?.prefill || {}) };
  const only = st0?.only || null;
  const st = { p, patch, suggest, d, only, title: st0?.title, note_hint: st0?.note_hint || '', base: inferThuBase(M.ps.filter(famPeople)), fam, inAll, fams, famPeople,
    A: { gen: null, thu: null, birth_lunar: null, death_lunar: null }, eff: {}, contrib: suggest && !patch && !S.isMember(),
    serverD: patch ? serverD : d, mode: patch ? 'patch' : suggest ? 'suggest' : 'edit', autoDraft: !!st0?.autoDraft, draftHold: true,
    draftKey: draftKeyOf(fam, suggest, p, patch),
    keys: fpKeys(only, famMember), rendered: new Set(), evq: [], evEd: null }; // every field's state (st.v) is set below; closed panels draw from it; evq: pending events and stories
  if (!suggest && !only) st.keys.add('names'); // Họ khác rows: the editors' own form only (a suggestion does not change marks)
  st.v = fpInitVals(st);
  const name = p ? p.data.name : (d.name || 'Người mới');
  const h = patch || suggest ? 'Góp ý' : view === 'sua' ? 'Sửa thông tin' : 'Thêm người';
  const back = p ? hf(`person/${p.id}`) : hf('tree');
  const saveLbl = suggest && !patch ? 'Gửi góp ý' : 'Lưu';
  const famField = inAll ? `<div class="fld-w wide fp-fam"><label class="fld">Dòng họ<select id="fpfam">${fams.map((f) => `<option value="${fpE(f)}" ${f === fam ? 'selected' : ''}>${fpE(S.familyName(f))}</option>`).join('')}</select></label></div>` : '';
  main.innerHTML = `<h1>${esc(h)}</h1>
    <h1 class="keep fp-name">${esc(name)}</h1>
    ${st.title ? `<p class="sub">${esc(st.title)}</p>` : ''}
    ${suggest && !patch && !S.signedIn() ? `<div class="ntc fp-guest" role="note"><b>Bạn chưa đăng nhập</b><span class="sub">Sửa của bạn sẽ gửi thành góp ý, người quản lý duyệt trước khi hiện. Đăng nhập để theo dõi góp ý của mình, và sửa trực tiếp khi được cấp quyền.</span>
      <div class="row wrap"><button type="button" class="btn sm" data-fp-login>Đăng nhập</button><button type="button" class="btn gh sm" data-fp-guest-x>Tiếp tục góp ý</button></div></div>` : ''}
    <form id="fpform" class="form-stack fp-form" novalidate>
      ${famField}
      <p class="sub" id="fpnote"${suggest && S.signedIn() ? '' : ' hidden'}>Thành viên dòng họ sẽ duyệt góp ý trước khi hiện.</p>
      ${fpSections(st)}
      <p class="err" role="alert" hidden></p>
    </form>
    <div class="fp-bar" role="toolbar" aria-label="Thao tác">
      <span class="fp-status" id="fpstat" role="status" aria-live="polite"></span>
      <button type="button" class="btn gh" data-fp-cancel>Hủy</button>
      <button type="submit" form="fpform" class="btn" id="fpsave">${esc(saveLbl)}</button>
    </div>`;
  const form = $('#fpform');
  discWire(form); // the fold's closed summary follows the fields
  // guest sign-in note: Đăng nhập opens the sign-in dialog; Tiếp tục góp ý hides the note
  const gNote = main.querySelector('.fp-guest');
  if (gNote) gNote.addEventListener('click', (e) => { if (e.target.closest('[data-fp-login]')) loginDialog(); else if (e.target.closest('[data-fp-guest-x]')) gNote.hidden = true; });
  // a focused text field is centred: never under the bottom bar or the on-screen keyboard (toggles and radios do not move)
  form.addEventListener('focusin', (e) => { if (e.target.matches('input:not([type=checkbox]):not([type=radio]),textarea')) e.target.scrollIntoView({ block: 'center' }); });
  const live = (e) => {
    if (e.target.matches?.('[data-ct-type]')) { ctMutate(form, st, () => {}, ctIdxOf(e.target), 'val'); return; } // a new type: the row redraws with its input
    if (e.target.classList?.contains('pk-q') || e.target.id === 'fpfam') return; FORM.formDirty = true; fpLive(form, st); fpDraftSave(form, st);
  };
  form.addEventListener('input', live);
  form.addEventListener('change', live);
  form.querySelectorAll('[data-pdate]').forEach((el) => wireDateField(el)); // the date fields drawn now; a death field drawn later is wired by fpPaintDeath
  form.addEventListener('change', (e) => { if (e.target.id === 'fpfam') fpSwitchFam(form, st, e.target.value); });
  form.addEventListener('input', (e) => { if (e.target.classList?.contains('pk-q')) fpPickSearch(form, st, e.target); });
  form.addEventListener('keydown', (e) => { if (e.target.classList?.contains('pk-q')) fpPickKey(form, st, e); });
  form.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-pk]'); if (b) { e.preventDefault(); fpPickSet(form, st, b.dataset.pk); } });
  form.addEventListener('click', (e) => {
    if (evFormClick(form, st, e)) return; // the events and stories section
    const fclr = e.target.closest('[data-fp-clear]');
    if (fclr) { fpSync(form, st); st.v[fclr.dataset.fpClear] = ''; FORM.formDirty = true; fpLive(form, st); fpDraftSave(form, st); return; }
    if (e.target.closest('[data-ct-add]')) { ctMutate(form, st, (l) => l.push({ type: 'phone', value: '' }), ctItems(st).length, 'val'); return; }
    if (e.target.closest('[data-sn-add]')) { snMutate(form, st, (l) => l.push({ type: 'changed', surname: '' }), snItems(st).length); return; }
    const sdel = e.target.closest('[data-sn-del]'); if (sdel) { const i = Number(sdel.dataset.snDel); snMutate(form, st, (l) => l.splice(i, 1), -1); return; }
    const cdel = e.target.closest('[data-ct-del]'); if (cdel) { const i = Number(cdel.dataset.ctDel); ctMutate(form, st, (l) => l.splice(i, 1), -1); return; }
    if (e.target.closest('[data-ct-import]')) {
      openContactImport({ person: { id: st.p?.id || null, name: st.v.name || '' }, onPick: (items) => ctMutate(form, st, (l) => {
        for (const it of items) if (!l.some((x) => x.type === it.type && String(x.value).trim() === it.value)) l.push(it);
      }, -1) });
      return;
    }
    // a closed panel is drawn when it is opened (the document handler opens it after this one)
    const ab = e.target.closest('[data-acc-btn]'); if (ab && !st.rendered.has(ab.dataset.accBtn)) { fpRender(form, st, ab.dataset.accBtn); fpLive(form, st); }
    const exp = e.target.closest('[data-expand]');
    if (exp) { exp.closest('[data-alias-host]').innerHTML = `<div class="fp-2col">${fpIn('alias', 'Tên khác', st.v)}${fpIn('title_name', 'Tên húy / tự / hiệu', st.v)}</div>`; form.querySelector('[name="alias"]')?.focus(); return; }
    if (e.target.closest('[data-pk-clear]')) { fpPickSet(form, st, ''); form.querySelector('.pk-q')?.focus(); return; }
    const ed = e.target.closest('[data-au-edit]');
    if (ed) { const k = ed.dataset.auEdit; st.A[k] = { open: true, v: st.eff[k]?.raw ?? '' }; fpPaintAu(form, st, k, true); form.querySelector(`[data-ov="${k}"]`)?.focus(); return; }
    const rs = e.target.closest('[data-au-reset]');
    if (rs) { const k = rs.dataset.auReset; st.A[k] = null; fpPaintAu(form, st, k, true); FORM.formDirty = true; fpLive(form, st); }
  });
  $('[data-fp-cancel]').onclick = () => { location.hash = back; };
  fpOtherOpts(form, st, false);
  fpLive(form, st);
  st.raw0 = fpRaw(form, st); // what was loaded: a draft holds only what differs from it
  FORM.formNow = { form, st };
  fpCheckDraft(form, st);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(form); const err = form.querySelector('.err'); err.hidden = true;
    const r = fpLive(form, st);
    const errs = { ...r.errs };
    if (!r.vals.name) errs.name = 'Cần ghi họ tên.';
    fpShowErrs(form, errs);
    const bad = Object.keys(errs)[0];
    if (bad) { (form.querySelector(`[name="${bad}"]`) || form.querySelector(`[data-ov="${bad}"]`))?.focus(); return; }
    if (!(await ensurePledge())) return; // G1: the Honor Code, once per person (pledge.js)
    const why = (f.get('reason') || '').trim();
    const vals = r.vals;
    try {
      if (patch) { // my own pending suggestion: the changes against the person's record (PATCH replaces them)
        const next = {};
        for (const [k, v] of Object.entries(vals)) if (differs(k, serverD, v)) next[k] = v;
        if (!Object.keys(next).length) throw new Error('Chưa có thông tin nào thay đổi.');
        const note = (f.get('suggest_note') || '').trim();
        try { await S.updateSuggestion(patch.id, { changes: next, note, reason: why }); }
        catch (x) { if (!fpNet(x)) throw x; return fpQueue({ type: 'update', id: patch.id, changes: next, note, reason: why, label: 'Sửa góp ý' }, st); }
        await S.draftDelete(st.draftKey); FORM.formDirty = false; toast('Đã lưu góp ý. Vẫn chờ người quản lý duyệt.'); location.hash = gopyHref('mine'); return;
      }
      const out = {};
      for (const [k, v] of Object.entries(vals)) if (differs(k, d, v)) out[k] = v;
      if (!Object.keys(out).length && (st.evq || []).length) { // only events or stories changed
        await evFlush(st, p.id); await S.draftDelete(st.draftKey); FORM.formDirty = false; toast(st.suggest ? (S.familyMeta(st.fam)?.read_only ? FED_SUGGEST_VI.sent : 'Đã gửi góp ý. Bạn xem lại trong Góp ý của tôi.') : 'Đã lưu');
        location.hash = st.suggest ? gopyHref('mine') : hf(`person/${p.id}`); return;
      }
      // a new person keeps every prefilled value (a value equal to the prefill is still new data)
      if (!p) { for (const k of Object.keys(d)) if (k in vals && out[k] === undefined && d[k] !== undefined && d[k] !== '' && d[k] !== null) out[k] = d[k]; out.source = out.source || 'Bổ sung ' + fmtDate(Date.now()); }
      if (!Object.keys(out).length) { err.hidden = false; err.textContent = st.suggest ? 'Chưa có thông tin nào thay đổi.' : 'Chưa có thay đổi nào để lưu.'; return; }
      if (st.suggest) {
        const body = { family: st.fam, person_id: p ? p.id : null, changes: out, by_name: (f.get('by_name') || '').trim(), by_contact: (f.get('by_contact') || '').trim(),
          note: (f.get('suggest_note') || '').trim(), website: f.get('website') || '', reason: why };
        let j;
        try { j = await S.suggest(body); }
        catch (x) { if (!fpNet(x)) throw x; return fpQueue({ type: 'suggest', body, fam: st.fam, label: `Góp ý: ${p ? p.data.name : (vals.name || 'Người mới')}` }, st); }
        if (j.applied) { // a manager of this person (Người quản lý hồ sơ): the change is in the record at once
          await S.draftDelete(st.draftKey); FORM.formDirty = false; await S.sync().catch(() => {}); toast('Đã lưu'); location.hash = hf(`person/${p.id}`); return;
        }
        S.addReceipt(j.id, j.receipt); // kept on this device: the sender can see and change it later in Góp ý của tôi
        if (p) await evFlush(st, p.id);
        await S.draftDelete(st.draftKey); FORM.formDirty = false; toast(j.fed ? j.message : 'Đã gửi góp ý', { label: 'Xem', onClick: () => { location.hash = gopyHref('mine'); } }); location.hash = p ? hf(`person/${p.id}`) : hf('list'); return;
      }
      const id = p ? p.id : S.newId();
      await S.edit(id, out, st.fam, why);
      if (navigator.onLine === false) toast('Đang chờ mạng — sẽ gửi khi có mạng');
      if (p) await evFlush(st, id);
      await S.draftDelete(st.draftKey);
      // a new person: the server must have it before the profile opens (it asks for the person's own settings, photos and history at once)
      if (!p && navigator.onLine !== false) await S.sync().catch(() => {});
      if (!p && st0?.afterSave) await st0.afterSave(id); // e.g. link a new parent to the child
      FORM.formDirty = false; toast('Đã lưu'); location.hash = S.isAll() ? S.famHash(st.fam, `person/${id}`) : hf(`person/${id}`);
    } catch (x) { err.hidden = false; err.textContent = x.message; }
  };
}
