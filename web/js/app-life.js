// Lazy chunk of app.js (loaded on first use, see CHUNKS in app.js). Moved as is; it reads the app's shared helpers
// and state from app.js (live bindings).
import * as S from './store.js';
import { dangerButton, dangerZone, confirmDanger, undoToast, restoreTrash } from './danger.js';
import { esc } from './model.js';
import { locate } from './geo.js';
import { isWide, emptyState, ltags, toast, card, discOpenErr } from './ui.js';
import { eventPrefill } from './prefill.js';
import { EVENT_TYPES, SOURCE_QUALITY, autoSummary } from './events.js';
import { linkedEventItem } from './events-life.js';
import { yearOf as yearOfDate, yearPoints, overseasText } from './migration.js';
import { headline, tlLoad, tlSave, tlTags, tlApplyUntag, tlToolbar, tlSheetDialog, tlEntries, tlMatch, tlList, tlCount, storiesBodyHtml, stLoad, stSave, stBarHtml, stSheetDialog, stApplyUntag, approxHtml, evEditorHtml, readEvx, wireEvx, storyEditorHtml, readStx } from './events-ui.js';
import { STORIES_VI } from './stories-vi.js';
import { PLUS_VI } from './plus-vi.js';
import { ensurePledge } from './pledge.js';
import { srcLoad, srcSave, srcBarHtml, srcSheetHtml, srcAddHtml, gopYNote, joinHrefOf } from './plus.js';
import { EVD, M, PROF, YM, confirmDialog, evApi, evApiSave, evDirect, evInvalidate, evKey, evLoad, evMemberOf, evNameOf, evOpId, evPickList, famOfP, goBack, hf, isDark, lifeModel, main, need, render, route, storyPickList } from './app.js';

// Hành trình (top of Dòng đời): the person's places as year dots (faded by age) on a small map in the app's style, two fingers
// to move so the card does not take the page scroll. Overseas places are a line of text; one line per stop ("1 Huế · 1960").
// Shown from two places with a place and a year; never for a hidden person.
const HT_TYPES = ['sinh', 'chuyen_nha', 'mat', 'an_tang'];
const HANH = new Map(); let hanhSeq = 0; let HANH_M = null;
const atOf = (l) => ({ lat: l.lat, lon: l.lon, key: `${l.lat},${l.lon}` });
function hanhTrinhHtml(p, ev) {
  if (ev.hidden) return '';
  const ent = [];
  const add = (place, year) => { const l = place ? locate({ place }) : null; if (l) ent.push({ at: atOf(l), name: place, year, person: p.id }); };
  if (p.data.birth_place) add(p.data.birth_place, yearOfDate(p.data.born));
  if (p.data.burial) add(p.data.burial, yearOfDate(p.data.died));
  for (const e of ev.items || []) if (HT_TYPES.includes(e.type)) add(e.place, yearOfDate(e.date_from) ?? yearOfDate(e.date_text));
  if (ent.length < 2) return '';
  const pts = yearPoints(ent);
  const list = [...ent].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
  const ov = overseasText(pts);
  const id = `hanh-${++hanhSeq}`; HANH.set(id, pts);
  requestAnimationFrame(mountHanh);
  return card(`<h3 class="tl-lbl">Hành trình</h3><div class="hanh"><div class="hanh-map" id="${id}" role="img" aria-label="Bản đồ hành trình"></div></div>${ov ? `<p class="sub hanh-ov">${esc(ov)}</p>` : ''}`
    + `<ul class="hanh-l">${list.map((e, i) => `<li>${i + 1} ${esc(e.name)} · ${e.year ?? '?'}</li>`).join('')}</ul>`);
}
// A tap on a dot: its place and year.
function hanhPopup(m, pts, e) {
  const f = e.features[0].properties; const pt = pts.find((x) => x.key === f.key); if (!pt) return;
  m.hanhPop?.remove();
  m.hanhPop = new maplibregl.Popup({ maxWidth: '220px', offset: 10 }).setLngLat(e.lngLat)
    .setHTML(`<b>${esc(pt.name)}</b><br><span class="sub">${pt.years.length ? `Năm ${esc(pt.years.join(', '))}` : 'Chưa rõ năm'}</span>`).addTo(m);
}
// The Hành trình map is drawn once its element is in the page. One at a time: the last one replaces the one before.
function mountHanh() {
  for (const el of document.querySelectorAll('.hanh-map:not([data-m])')) {
    const pts = HANH.get(el.id); if (!pts) continue;
    el.dataset.m = '1';
    if (HANH_M) { try { HANH_M.remove(); } catch {} HANH_M = null; }
    need('yearmap').then(() => YM.createYearMap(el, { points: pts, dark: isDark(), radius: 4, cooperative: true, padding: 32 }), () => null).then((m) => {
      if (!m) { el.innerHTML = '<p class="sub">Bản đồ cần mạng để tải. Danh sách bên dưới vẫn xem được.</p>'; return; }
      HANH_M = m;
      m.on('click', 'yr-dot', (ev) => hanhPopup(m, pts, ev));
    });
  }
}
// Dòng đời: toolbar, the list, the summary and the stories. #tl-body is the part that repaints on filter changes.
export function lifePanelHtml(p) {
  const { ev } = lifeModel(p);
  if (!ev || !ev.loaded) return '<div class="skel" role="status"><p class="sub">Đang tải dòng đời…</p><span class="skel-l"></span><span class="skel-l w2"></span></div>';
  if (ev.error && !(ev.items || []).length) return `<p class="sub">${esc(ev.error)}</p>`;
  if (ev.hidden) return `${card(`<p class="sub">Thông tin của người đang sống chỉ thành viên xem được.</p>${S.signedIn() ? '' : '<p><button type="button" class="btn sm" data-acct="in">Đăng nhập</button></p>'}`)}`;
  PROF.LIFE = { p };
  return hanhTrinhHtml(p, ev) + (ev.cached ? '<p class="sub" role="status">Không có mạng: đang xem dữ liệu đã lưu trên máy này.</p>' : '') + `<div class="tl-bar stk" id="tl-bar">${lifeBarHtml()}</div><div id="tl-body">${lifeBodyHtml(p)}</div>${tlSheetDialog(tlLoad())}`;
}
function lifeBarHtml() { return tlToolbar(tlLoad(), isWide()); } // the sheet is outside this part: it stays open while its checkboxes repaint the bar
function lifeBodyHtml(p) {
  const { fam, ev, derived, hist, birth, est, nameOf } = lifeModel(p);
  const f = tlLoad();
  const rows = tlEntries({ events: ev.items, derived: [...derived, ...(f.hist ? hist : [])], birth });
  const shown = rows.filter((r) => tlMatch(r, f, nameOf));
  const span = rows.some((r) => r.age && r.age.years >= 70);
  const direct = evDirect(fam);
  const list = shown.length ? tlList(shown, { nameOf, canEdit: true, editLbl: direct ? 'Sửa' : 'Góp ý', span, personHref: (pid) => hf('person/' + pid), selfId: p.id, estSave: direct, priv: { signedIn: S.signedIn(), joinHref: hf('join'), loginHref: `/api/auth/google?next=${fam === 'duong' ? 'join' : `/${fam}/join`}` } })
    : emptyState(f.photo ? 'Chưa có sự kiện nào có ảnh.' : 'Không có sự kiện nào khớp.');
  const tags = ltags(tlTags(f));
  const nh = shown.filter((r) => r.e.group === 'hist').length;
  // The summary block: count, then the estimate; the reasoning folds under "Cách tính" (closed by default).
  const estLine = est && est.conflict ? `<p class="tl-est">Dữ liệu mâu thuẫn: không ước tính được năm sinh. Kiểm tra: ${esc(est.basis.join('; '))}.</p>` : est && nh ? `<div class="tl-est">Ước tính: sinh ${approxHtml(est.label.born, 'khoảng ' + est.label.born)}, mất ${approxHtml(est.label.died, 'khoảng ' + est.label.died)}<details class="tl-why"><summary>Cách tính ›</summary><p class="sub tl-why-body">dựa trên: ${esc(est.basis.join('; '))}.</p></details></div>` : '';
  const noYear = !est && !birth && f.hist && !nh ? '<p class="tl-est">Chưa có năm sinh/mất — thêm để thấy mốc lịch sử.</p>' : '';
  return `${tags}<div class="tl-sum">${tlCount(shown.length - nh, nh, est && !est.conflict && nh && est.from && est.to ? `${est.from}–${est.to}` : '')}${estLine}${noYear}</div>${f.photo ? '' : list}`;
}
const paintLifeBody = () => { if (!PROF.LIFE) return; const el = document.getElementById('tl-body'); if (el) el.innerHTML = lifeBodyHtml(PROF.LIFE.p); };
const paintLifeBar = () => { if (!PROF.LIFE) return; const el = document.getElementById('tl-bar'); if (el) el.innerHTML = lifeBarHtml(); };
// Filter changes: state per device; the sheet stays open, the list repaints.
function tlChange(fn) { const f = fn(tlLoad()); tlSave(f); paintLifeBody(); }
export function lifeUntag(k) { tlSave(tlApplyUntag(tlLoad(), k)); paintLifeBar(); paintLifeBody(); }
// Tư liệu: the sources of the events and the photos of the stories, with the shared toolbar (search · Bộ lọc · "+").
// The filter sheet has Nguồn and Ảnh; "+" offers a sourced event or a story with photos.
export function srcHtml(p) {
  const { ev } = lifeModel(p);
  if (!ev || !ev.loaded) return '<p class="sub">Đang tải…</p>';
  PROF.LIFE = { p };
  const f = srcLoad();
  return `<div class="tl-bar stk" id="src-bar">${srcBarHtml(f)}</div><div id="src-body">${srcBodyHtml(p)}</div>${srcSheetHtml(f)}`;
}
function srcBodyHtml(p) {
  const { ev } = lifeModel(p); const f = srcLoad(); const q = f.q.trim().toLowerCase();
  const has = (t) => !q || String(t).toLowerCase().includes(q);
  const rows = f.src ? (ev.items || []).flatMap((e) => (e.sources || []).filter((c) => has(headline(e) + ' ' + c.title)).map((c) => ({ e, c }))) : [];
  const photos = f.photo ? (ev.stories || []).flatMap((s) => (s.photos || []).filter(() => has(s.title)).map((u) => ({ u, title: s.title }))) : [];
  if (!rows.length && !photos.length) {
    const any = (ev.items || []).some((e) => (e.sources || []).length) || (ev.stories || []).some((s) => (s.photos || []).length);
    return emptyState(any ? PLUS_VI.src_empty_q : 'Chưa có nguồn hay ảnh nào.');
  }
  // one row per source (by url, else title), however many events cite it; the events are counted once each
  const by = new Map();
  for (const { e, c } of rows) {
    const key = (c.url || c.title || '').trim().toLowerCase(); if (!key) continue;
    if (!by.has(key)) by.set(key, { c, evs: new Set(), types: [] });
    const g = by.get(key); if (!g.evs.has(e)) { g.evs.add(e); const h = e.derived ? e.label : (EVENT_TYPES[e.type]?.label || EVENT_TYPES.khac.label); if (!g.types.includes(h)) g.types.push(h); } // the type's display label, never the raw key
  }
  const srcRows = [...by.values()];
  return `${srcRows.length ? `<h3 class="tl-lbl">${esc(PLUS_VI.f_src)}</h3><ul class="srcl">${srcRows.map(({ c, evs, types }) => `<li><b>${esc(c.title || c.url)}</b>${c.url ? ` · <a href="${esc(c.url)}" target="_blank" rel="noopener">Mở</a>` : ''} · ${esc(PLUS_VI.src_used.replace('{n}', evs.size))}${c.quality ? ` <span class="sub">${esc(SOURCE_QUALITY[c.quality] || '')}</span>` : ''}<span class="sub src-types">${esc(types.join(' · '))}</span></li>`).join('')}</ul>` : ''}`
    + `${photos.length ? `<h3 class="tl-lbl">${esc(PLUS_VI.f_photo)}</h3><div class="stry-ph">${photos.map((x) => `<img src="${esc(x.u)}" alt="${esc(x.title)}" loading="lazy">`).join('')}</div>` : ''}`;
}
const paintSrcBody = () => { if (!PROF.LIFE) return; const el = document.getElementById('src-body'); if (el) el.innerHTML = srcBodyHtml(PROF.LIFE.p); };
const paintSrcBar = () => { const el = document.getElementById('src-bar'); if (el) el.innerHTML = srcBarHtml(srcLoad()); };
// The "+" sheet: a sourced event (the event editor with its sources part open) or a story with photos (for a
// non-member, the story editor without the photo field).
function srcAddDialog(p) {
  const d = document.createElement('dialog'); d.className = 'dlg';
  d.innerHTML = `<div class="form-stack">${srcAddHtml()}<div class="row end"><button type="button" class="btn gh" data-x>Hủy</button></div></div>`;
  document.body.append(d); d.showModal();
  const close = () => { d.close(); d.remove(); };
  d.querySelector('[data-x]').onclick = close;
  d.querySelector('[data-src-ev]').onclick = () => { close(); location.hash = hf(`su-kien/${p.id}?src=1`); };
  d.querySelector('[data-src-story]').onclick = () => { close(); evDialog({ kind: 'story', p, title: 'Viết câu chuyện' }); };
  d.addEventListener('close', () => d.remove());
}
// Event editor page (owner 2026-11-24: a big form is a page, not a sheet): #/<fam>/su-kien/<personId>[?id=<eventId>].
// Back and Hủy return; the sticky bar holds Hủy · Lưu; delete sits apart in "Vùng nguy hiểm" and always confirms.
export function eventPage(pid) {
  const p = M.byId.get(pid);
  if (!p) { main.innerHTML = '<h1>Sự kiện</h1><p class="sub">Không tìm thấy người này.</p>'; return; }
  const id = route().qs.get('id') || null;
  const fam = famOfP(p); const direct = evDirect(fam); const persons = evPickList(fam);
  const ev = EVD.get(evKey(fam, p.id));
  if (!ev?.loaded) {
    main.innerHTML = '<h1>Sự kiện</h1><p class="sub">Đang tải…</p>';
    evLoad(fam, p.id).then(() => { if (route().view === 'su-kien') render(); }, (e) => { main.innerHTML = `<h1>Sự kiện</h1><p class="err">${esc(e.message)}</p>`; });
    return;
  }
  const it = id ? (ev.items || []).find((x) => x.id === id) : null;
  if (id && !it) { main.innerHTML = '<h1>Sự kiện</h1><p class="sub">Không tìm thấy sự kiện này.</p>'; return; }
  const f = tlLoad();
  // From the person form's links (Thêm chi tiết: "+ Nơi sống" …): one type, and the field's text as the place or description.
  const lk = route().qs; const linked = !it ? linkedEventItem(lk.get('type'), { place: lk.get('place') || '', description: lk.get('desc') || '' }) : null;
  const linkType = linked ? linked.type : '';
  const item = it || linked || eventPrefill({ types: f.types, q: f.q });
  const h = !id ? 'Thêm sự kiện' : direct ? 'Sửa sự kiện' : 'Góp ý sửa sự kiện';
  main.innerHTML = `<h1>${esc(h)}</h1><div class="form-stack fp-form evpage"><p class="sub">${esc(p.data.name)}${direct ? '' : ' · Thành viên dòng họ sẽ xem và duyệt trước khi hiển thị.'}</p>`
    + evEditorHtml(item, { people: item.people || [], persons, id: id || '', page: true })
    + (id && direct ? dangerZone([dangerButton('Xóa sự kiện', 'data-evp-del')], { note: 'Xóa sự kiện khỏi dòng đời. Không thể hoàn tác.' }) : '')
    + '</div>';
  // from Tư liệu's "+" (?src=1): the "Thêm chi tiết" part that holds the sources is open
  if (lk.get('src') === '1') main.querySelector('[data-srcarea]')?.closest('details')?.setAttribute('open', '');
  const root = main.querySelector('[data-evx]'); wireEvx(root, persons, { fam });
  const fail = (m) => { const e = root.querySelector('[data-evx-err]'); e.hidden = false; e.textContent = m; discOpenErr(root); };
  // Saved from the person form's link: back to the profile's Thông tin (where the current value shows); else Dòng đời.
  const done = async (msg) => { if (msg) toast(msg); if (direct) { evInvalidate(fam, p.id); await evLoad(fam, p.id, true).catch(() => {}); } if (linkType) { PROF.profTab = 'info'; location.hash = hf(`person/${p.id}`); return; } PROF.profTab = 'life'; location.hash = hf(`person/${p.id}?tab=life`); };
  root.querySelector('[data-evx-cancel]').onclick = () => goBack();
  root.querySelector('[data-evx-save]').onclick = async (e) => {
    const r = readEvx(root); if (r.error) return fail(r.error);
    const b = e.currentTarget; b.disabled = true;
    try { const j = await evApiSave({ fam, p, kind: 'event', id, item: r.item, direct }); await done(j.queued ? 'Chưa gửi: sẽ lưu lên máy chủ khi có mạng' : direct ? 'Đã lưu' : 'Đã gửi góp ý. Thành viên dòng họ sẽ xem và duyệt.'); } catch (x) { b.disabled = false; fail(x.message); }
  };
  main.querySelector('[data-evp-del]')?.addEventListener('click', () => confirmDanger({ title: 'Xóa sự kiện này?', lose: `Sự kiện “${headline(it)}” bị xóa khỏi dòng đời của ${p.data.name}.`, restore: 'Không thể hoàn tác. Lịch sử sửa vẫn ghi lại việc xóa.', confirm: 'Xóa vĩnh viễn', onConfirm: async () => { const j = await evApi('POST', `/api/events/${id}/delete?family=${encodeURIComponent(fam)}`, { op_id: evOpId() }); await done(''); undoToast('Đã xóa sự kiện · trong Thùng rác', async () => { await restoreTrash(fam, j.trash_id); evInvalidate(fam, p.id); await evLoad(fam, p.id, true).catch(() => {}); render(); }); } }));
}
// Event / story editor dialog (timeline). Editors save at once; others send a suggestion.
function evDialog({ kind, p, id = null, item = {}, title }) {
  const fam = famOfP(p); const direct = evDirect(fam); const member = evMemberOf(fam);
  const persons = evPickList(fam);
  const d = document.createElement('dialog'); d.className = 'dlg evdlg';
  const body = kind === 'event' ? evEditorHtml(item, { people: item.people || [], persons, id: id || '' })
    : storyEditorHtml(item, { summary: item.kind === 'tom_tat', persons: storyPickList(fam, p.id), people: item.people || [], photos: member });
  // a non-member's góp ý: who reviews it, and the join link
  d.innerHTML = `<div class="form-stack"><h2>${esc(title)}</h2>${direct ? '' : member ? '<p class="sub">Thành viên dòng họ sẽ xem và duyệt trước khi hiển thị.</p>' : gopYNote(joinHrefOf(fam))}${body}</div>`;
  document.body.append(d); d.showModal();
  if (kind === 'event') wireEvx(d.querySelector('[data-evx]'), persons, { fam });
  else if (item.kind !== 'tom_tat') wireEvx(d.querySelector('[data-stx]'), storyPickList(fam, p.id), {});
  const close = () => { d.close(); d.remove(); };
  d.querySelector('[data-evx-cancel]').onclick = close;
  const fail = (m) => { const e = d.querySelector('[data-evx-err]'); e.hidden = false; e.textContent = m; discOpenErr(d); };
  const save = async (changes, reason = '') => {
    try {
      if (!(await ensurePledge())) return; // G1: the Honor Code before the first save
      const j = await evApiSave({ fam, p, kind, id, item: changes, direct, reason });
      close(); toast(j.queued ? 'Chưa gửi: sẽ lưu lên máy chủ khi có mạng' : direct ? 'Đã lưu' : member ? 'Đã gửi góp ý. Thành viên dòng họ sẽ xem và duyệt.' : PLUS_VI.toast_sent); if (direct) evInvalidate(fam, p.id); if (direct) await evLoad(fam, p.id, true).catch(() => {}); render(); return j;
    } catch (e) { fail(e.message); }
  };
  const evSave = d.querySelector('[data-evx-save]'); if (evSave) evSave.onclick = () => { const r = readEvx(d.querySelector('[data-evx]')); if (r.error) return fail(r.error); save(r.item, r.reason); };
  const stSave = d.querySelector('[data-stx-save]'); if (stSave) stSave.onclick = () => { const r = readStx(d.querySelector('[data-stx]')); if (!r.body) return fail('Cần có nội dung.'); save(r, r.reason); };
  d.addEventListener('close', () => d.remove());
  return d;
}
// An estimated row stored as a normal event (date_kind 'between', the basis in the note). Editors only.
async function saveEstimateEvent(p, row) {
  const fam = famOfP(p);
  try {
    await evApiSave({ fam, p, kind: 'event', id: null, direct: true, action: 'add',
      item: { type: row.type, date_kind: 'between', date_from: row.date_from, date_to: row.date_to, description: `Ước tính từ ${row.basis.join('; ')}` } });
    evInvalidate(fam, p.id); await evLoad(fam, p.id, true).catch(() => {});
    toast('Đã lưu sự kiện ước tính'); render();
  } catch (err) { toast(err.message); }
}
// Câu chuyện: the shared list toolbar (search · Bộ lọc · +) over the list. The summary stays above the list and is not
// filtered. Members add a story (editors save at once; other members send it to the suggestion queue). Guests read
// what the viewing rules allow, and have no "+".
const storyMe = () => { const a = S.myAccount(); return a.editor || a.name || a.email || ''; };
const storyFilter = () => { const f = stLoad(); return storyMe() ? f : { ...f, who: f.who === 'mine' ? 'all' : f.who }; }; // "Do tôi kể" needs a sign-in
export function storyTabHtml(p) {
  const { fam, ev } = lifeModel(p);
  if (!ev || !ev.loaded) return `<div class="skel" role="status"><p class="sub">${esc(STORIES_VI.loading)}</p><span class="skel-l"></span><span class="skel-l w2"></span></div>`;
  if (ev.error && !(ev.items || []).length) return `<p class="sub">${esc(ev.error)}</p>`;
  if (ev.hidden) return `${card(`<p class="sub">Thông tin của người đang sống chỉ thành viên xem được.</p>${S.signedIn() ? '' : '<p><button type="button" class="btn sm" data-acct="in">Đăng nhập</button></p>'}`)}`;
  PROF.LIFE = { p }; // the Câu chuyện actions (add, edit, Đọc tiếp, Xem tất cả, search, filter) read the person from LIFE
  const f = storyFilter();
  return `<div class="tl-bar stk" id="st-bar">${stBarHtml(f, { canAdd: true })}</div><div id="st-body">${storyBodyHtml(p)}</div>${stSheetDialog(f, { me: storyMe() })}`;
}
// The list part (repainted by the search and the filter, the bar stays): the summary, the chips, the stories.
function storyBodyHtml(p) {
  const { fam, ev } = lifeModel(p);
  const member = evMemberOf(fam); const names = evNameOf(fam);
  const stories = ev.stories || [];
  const html = storiesBodyHtml({ name: p.data.name, events: ev.items || [], summary: stories.find((x) => x.kind === 'tom_tat') || null, stories,
    canEdit: member, selfId: p.id, personName: names, personHref: (x) => hf('person/' + x), f: storyFilter(), me: storyMe(), nameOf: names, full: true });
  const pend = member && !evDirect(fam) ? `<p class="sub">${esc(STORIES_VI.pending)}</p>` : '';
  return `${html || emptyState(STORIES_VI.empty)}${pend}`;
}
const paintStoryBody = () => { if (!PROF.LIFE) return; const el = document.getElementById('st-body'); if (el) el.innerHTML = storyBodyHtml(PROF.LIFE.p); };
// A filter or search change (the bar is repainted, the search box keeps its caret).
function storyChange(f) { stSave(f); paintStoryBody(); }
export function storyUntag(k) {
  stSave(stApplyUntag(stLoad(), k));
  const bar = document.getElementById('st-bar'); if (bar && PROF.LIFE) bar.innerHTML = stBarHtml(storyFilter(), { canAdd: true });
  const sheet = document.querySelector('dialog.fpanel'); if (sheet && PROF.LIFE) { const t = document.createElement('div'); t.innerHTML = stSheetDialog(storyFilter(), { me: storyMe() }); sheet.replaceWith(t.firstElementChild); }
  paintStoryBody();
}
export function lifeClick(e) {
  if (!PROF.LIFE || !main.contains(e.target)) return;
  const p = PROF.LIFE.p;
  const add = e.target.closest('[data-ev-add]');
  if (add) { location.hash = hf(`su-kien/${p.id}`); return; }
  const es = e.target.closest('[data-est-save]');
  if (es) {
    const row = lifeModel(p).derived.find((r) => r.id === es.dataset.estSave);
    if (row) confirmDialog('Lưu thành sự kiện?', `Tạo sự kiện “${row.label}”, khoảng ${row.range}. Ghi chú: Ước tính từ ${row.basis.join('; ')}.`, 'Lưu', () => saveEstimateEvent(p, row));
    return;
  }
  const ed = e.target.closest('[data-ev-edit]');
  if (ed) {
    const { ev, fam } = lifeModel(p); const it = (ev?.items || []).find((x) => x.id === ed.dataset.evEdit);
    if (it) location.hash = hf(`su-kien/${p.id}?id=${encodeURIComponent(it.id)}`); void fam;
    return;
  }
  if (e.target.closest('[data-sum-edit]')) {
    const { ev } = lifeModel(p); const summary = (ev.stories || []).find((s) => s.kind === 'tom_tat');
    evDialog({ kind: 'story', p, id: summary?.id || null, item: { kind: 'tom_tat', title: 'Câu chuyện đời', body: summary ? summary.body : autoSummary(p.data.name, ev.items) }, title: 'Câu chuyện đời' });
    return;
  }
  if (e.target.closest('[data-st-add]')) { evDialog({ kind: 'story', p, title: 'Viết câu chuyện' }); return; }
  if (e.target.closest('[data-src-add]')) { srcAddDialog(p); return; }
  const stm = e.target.closest('[data-st-more]'); // "Đọc tiếp": the body opens inline
  if (stm) { stm.parentElement.querySelector('.rv-clamp')?.classList.remove('rv-clamp'); stm.remove(); return; }
  const sta = e.target.closest('[data-st-all]'); // "Xem tất cả N câu chuyện": the rest of the stories show
  if (sta) { sta.nextElementSibling?.removeAttribute('hidden'); sta.remove(); return; }
}
// Filter sheet and search (the sheet lives in the life panel; the global handler opens it and closes it).
export function lifeChange(e) {
  if (!PROF.LIFE || !main.contains(e.target)) return;
  const t = e.target;
  if (t.dataset.srcF) { srcSave({ ...srcLoad(), [t.dataset.srcF]: t.checked }); paintSrcBody(); return; }
  if (t.dataset.stWho) { storyChange({ ...storyFilter(), who: t.dataset.stWho }); const bar = document.getElementById('st-bar'); if (bar) bar.innerHTML = stBarHtml(storyFilter(), { canAdd: true }); return; }
  if (t.dataset.tlType) tlChange((f) => ({ ...f, types: t.checked ? [...f.types, t.dataset.tlType] : f.types.filter((x) => x !== t.dataset.tlType) }));
  else if (t.dataset.tlStage) tlChange((f) => ({ ...f, stages: t.checked ? [...f.stages, t.dataset.tlStage] : f.stages.filter((x) => x !== t.dataset.tlStage) }));
  else if (t.dataset.tlF) tlChange((f) => ({ ...f, [t.dataset.tlF]: t.checked }));
  else return;
  paintLifeBar();
}
export function lifeTlClick(e) {
  if (!PROF.LIFE || !main.contains(e.target)) return;
  const b = e.target.closest('button[data-tl-f]');
  if (b) { tlChange((f) => ({ ...f, [b.dataset.tlF]: !f[b.dataset.tlF] })); paintLifeBar(); }
}
export function lifeInput(e) {
  if (PROF.LIFE && e.target.id === 'srq') { // Tư liệu search: the list repaints, the caret stays in the box
    const pos = e.target.selectionStart; srcSave({ ...srcLoad(), q: e.target.value }); paintSrcBody(); paintSrcBar();
    const i = document.getElementById('srq'); i?.focus(); i?.setSelectionRange(pos, pos);
    return;
  }
  if (PROF.LIFE && e.target.id === 'stq') { // live search: the list repaints, the caret stays in the box
    const pos = e.target.selectionStart; storyChange({ ...storyFilter(), q: e.target.value });
    const bar = document.getElementById('st-bar'); if (bar) { bar.innerHTML = stBarHtml(storyFilter(), { canAdd: true }); const i = document.getElementById('stq'); i?.focus(); i?.setSelectionRange(pos, pos); }
    return;
  }
  if (!PROF.LIFE || e.target.id !== 'tlq') return;
  tlChange((f) => ({ ...f, q: e.target.value }));
}
