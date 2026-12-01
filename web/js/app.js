import * as S from './store.js';
import { nameOf, noticeNeeded, noticeHtml, isLabelOnly } from './hidden.js';
import * as LV from './living-vis.js';
import { dangerItem, dangerLabel, confirmDanger } from './danger.js';
import { icsCalendar } from './ics.js';
import { canonicalView } from './lich-merge.js';
import { build, rank, years, yearsHtml, relation, isDead, gioOf, branchOf, lineage, esc, baseOf, genOf, inChi } from './model.js';
import { factGroups, factCardHtml, bornHintShown } from './facts.js';
import { branchesOf } from './branches.js';
import { nextAnniversary } from './lunar.js';
import DG from './digest-vi.js';
import { locate } from './geo.js';
import { chartLayout, chartSvg } from './treechart.js';
import { openConfirm } from '../vendor/reika-ds/js/index.js';
import { isWide, isDesk, layoutAtLeast, emptyState, cic, iconButton, toolbar, addBtn, ltags, fpanel, fsheet, sheet, closeSheets, setUntag, toast, fmtTime, confirmModal, CFM_CANCEL, closeConfirms, famChip, familyCrest, calmRow, surnameTile, surnameTileOf, popMenu, closeMenu, sexMark, SEX_LABEL, tag, section } from './ui.js';
import { loadMapLibre } from './maplibre-load.js';
import { BUILD, BUILD_DATE, createUpdater, updateNotice } from './update.js';
import { searchPeople } from './fuzzy.js';
import { nameHit, listPrefill, gioPrefill } from './prefill.js';
import { codeOf, codeQuery, matchCode, CODE_HELP } from './codes.js';
import { formatSid, normalizeSid, SID_HELP } from './shortid.js';
import { relSection, pedigreeHtml, relWire, setNewPersonHandler, relTable, addNewRelated } from './relui.js';
import * as CLM from './claim.js';
import * as elder from './elder.js';
import * as LK from './links.js';
import * as BT from './branch-trees.js';
import { personItem, spouseRow, spouseList } from './person-item.js';
import { TYPE as CTYPE, listOf as contactList, contactHref } from './contacts-model.js';
import { FORMS_VI } from './forms-vi.js';
import * as CL from './clan.js';
import * as SN from './surnames.js';
import { countryName } from './countries.js';
import * as PL from './places.js';
import { galMount } from './gallery-ui.js';
import { VI as RPV } from './relpath-vi.js';
import { VI as FANV } from './fan-vi.js';
import { personDateText } from './person-date.js';
import { PDATE_VI } from './pdate-vi.js';
import * as VR from './variants.js';
import { birthIso, canSeeEventsOf, EVENT_PHOTO_MAX } from './events.js';
import { deriveLifeEvents, historyRows, relAccess, legacyAccess, estimatedLifeRows, currentFacts } from './events-life.js';
import { estimateFamilyCached, ageAtDeathOf } from './estimate-graph.js';
import { estItems, estHtml, estPlain, estLabel, basisText } from './est-years.js';
import { NEEDS_VI } from './needs-vi.js';
import { HISTORY_ALL } from './events-history.js';
import { index as relIndex } from './relgraph.js';
import { STORIES_VI } from './stories-vi.js';
import { movedBannerHtml } from './moved-notice.js';
import { followBannerHtml, followPage } from './follow.js';
import { GOV_VI as GOVV } from './gov-vi.js';
import * as GG3 from './gov-g3.js'; // G3: Đã xác minh (vote sheet, badge), field locks, Thảo luận tab, mediators on Cài đặt
import * as WT from './watch.js';
import { sourcesPage } from './sources-ui.js';
// ---------- lazy chunks ----------
// The first screen loads only the core (tree, list, profile); route code loads on first use (initial JS budget:
// scripts/js-budget.mjs, server/test/js-budget.test.js). Every chunk is still in the offline shell (sw.js SHELL).
// Each name below is the chunk's module once loaded (null before). render() waits for the chunks of the page it draws
// (chunksOf), showing the loading line; a click handler that needs one awaits need(name).
let AF = null; let AM = null; let AX = null; let AD = null; let AS = null; let AL = null; let AC = null; let ALF = null; // app-*.js: app.js code moved out
let NW = null; let CN = null; let TR = null; let INV = null; let ACCT = null; let FAN = null; let CS = null; let RP = null;
let TWO = null; let PKG = null; let CI = null; let ADDF = null; let GG2 = null; let FD = null; let YM = null; let SUC = null;
const CHUNKS = {
  form: [() => import('./app-form.js'), (m) => { AF = m; }], // Sửa / Thêm người
  map: [() => Promise.all([import('./app-map.js'), loadMapLibre()]).then(([m]) => m), (m) => { AM = m; }], // Bản đồ (+ MapLibre)
  export: [() => import('./app-export.js'), (m) => { AX = m; }], // Xuất / In
  members: [() => import('./app-members.js'), (m) => { AD = m; }], // Góp ý, Thành viên & quản trị, Tham gia
  settings: [() => import('./app-settings.js'), (m) => { AS = m; }], // Cài đặt, Cài đặt dòng họ, Thêm, Thống kê, Cách gọi
  lich: [() => import('./app-lich.js'), (m) => { AL = m; }], // Lịch, Cần xác minh
  cay: [() => import('./app-cay.js'), (m) => { AC = m; }], // Tất cả: the family list
  life: [() => import('./app-life.js'), (m) => { ALF = m; }], // the profile's Dòng đời, Câu chuyện, Tư liệu tabs; Sự kiện
  news: [() => import('./news.js'), (m) => { NW = m; }],
  council: [() => import('./council.js'), (m) => { CN = m; }],
  trash: [() => import('./trash-ui.js'), (m) => { TR = m; }],
  invite: [() => import('./invite.js'), (m) => { INV = m; }],
  account: [() => import('./account.js'), (m) => { ACCT = m; }],
  fan: [() => import('./fan.js'), (m) => { FAN = m; }],
  consistency: [() => import('./consistency.js'), (m) => { CS = m; }],
  relpath: [() => import('./relpath.js'), (m) => { RP = m; }],
  twostep: [() => import('./twostep.js'), (m) => { TWO = m; }],
  pkg: [() => import('./package.js'), (m) => { PKG = m; }],
  contacts: [() => import('./contacts-import.js'), (m) => { CI = m; }],
  addflow: [() => import('./addflow.js'), (m) => { ADDF = m; }],
  govg2: [() => import('./gov-g2.js'), (m) => { GG2 = m; }],
  fedlinks: [() => import('./fed-links.js'), (m) => { FD = m; }],
  yearmap: [() => import('./yearmap.js'), (m) => { YM = m; }],
  succession: [() => import('./succession.js'), (m) => { SUC = m; m.init({ render, S, dialog, confirm: confirmDialog, googleUrl, hashNext, visOpts: VIS_OPTS }); }], // init once, as it was at boot
};
const chunkP = new Map(); const chunkOk = new Set();
// Resolves once every named chunk is loaded (a failed load is retried by the next call).
function need(...names) {
  return Promise.all(names.map((n) => {
    if (!chunkP.has(n)) chunkP.set(n, CHUNKS[n][0]().then((m) => { CHUNKS[n][1](m); chunkOk.add(n); return m; }, (e) => { chunkP.delete(n); throw e; }));
    return chunkP.get(n);
  }));
}
// A click that needs a chunk: runs fn once it is loaded (offline and not cached yet: a short note instead).
const withChunk = (name, fn) => need(name).then(() => fn(), () => toast('Chưa tải được. Kiểm tra mạng rồi thử lại.'));
// The chunks a page draws with (synchronously, in render). The "Tất cả" tree (the family list) adds 'cay' in render.
function chunksOf(view, qs) {
  if (view === 'person') return ['life', 'story', 'src'].includes(qs.get('tab')) ? ['life'] : [];
  return {
    sua: ['form'], them: ['form'], map: ['map'], export: ['export'], 'gop-y': ['members'], members: ['members', 'council', 'govg2'], join: ['members'],
    settings: ['settings'], 'cai-dat-dong-ho': ['settings', 'succession'], more: ['settings'], stats: ['settings'], 'doi-chi': ['settings'], 'cach-goi': ['settings'],
    'nguoi-ke-nhiem': ['settings'], offer: ['succession'], trusted: ['succession'], 'lap-gia-pha': ['succession'], 'vai-tro': ['settings'], lich: ['lich', 'news'], verify: ['lich'], tin: ['news'], 'tin-sua': ['news'],
    'bieu-quyet': ['council'], 'nguoi-hieu-dinh': ['govg2'], 'thung-rac': ['trash'], moi: ['invite'], 'tai-khoan': ['account'], quat: ['fan'],
    consistency: ['consistency'], relpath: ['relpath'], 'dang-nhap-2fa': ['twostep'], 'nhap-goi': ['pkg'], 'su-kien': ['life'],
  }[view] || [];
}
const fold = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');
// Views that are not about one family: no family prefix in the hash, no follow bar, no family in the preferences.
const NO_FAM = ['tai-khoan', 'dang-nhap-2fa', 'offer', 'trusted', 'lap-gia-pha', 'cach-goi', 'ho', 'nhan-quan-ly', 'moi'];
let M = withEst(build());
// Mở hết / Đóng hết state is per visit: sessionStorage. A reload is a fresh visit (3 generations); the old localStorage copy is dropped.
const visitReload = (() => { try { return performance.getEntriesByType('navigation')[0]?.type === 'reload'; } catch { return false; } })();
try { localStorage.removeItem('gp_open'); if (visitReload) sessionStorage.removeItem('gp_open'); } catch {}
const open = new Set(JSON.parse(sessionGet('gp_open') || '[]'));
function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch {} }
function sessionGet(k) { try { return sessionStorage.getItem(k); } catch { return null; } }
function sessionSet(k, v) { try { sessionStorage.setItem(k, v); } catch {} }

const IC = {
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.01"/>',
  tree: '<path d="M12 3v6M6 15v-3h12v3M9 3h6v6H9zM3 15h6v6H3zM15 15h6v6h-6z"/>', search: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/>',
  book: '<path d="M4 4h7a2 2 0 012 2v14a2 2 0 00-2-2H4zM20 4h-7a2 2 0 00-2 2v14a2 2 0 012-2h7z"/>', map: '<path d="M12 21s-7-6-7-11a7 7 0 0114 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  gio: '<rect x="4" y="5" width="16" height="15"/><path d="M4 10h16M9 3v4M15 3v4"/>', flag: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>',
  dl: '<path d="M12 4v12M6 10l6 6 6-6M4 20h16"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/>', pencil: '<path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  note: '<path d="M6 4h12v16H6zM9 9h6M9 13h6M9 17h3"/>',
  gear: '<path d="M18.93 10.04 L21.94 10.90 L21.94 13.10 L18.93 13.96 L18.28 15.52 L19.80 18.25 L18.25 19.80 L15.52 18.28 L13.96 18.93 L13.10 21.94 L10.90 21.94 L10.04 18.93 L8.48 18.28 L5.75 19.80 L4.20 18.25 L5.72 15.52 L5.07 13.96 L2.06 13.10 L2.06 10.90 L5.07 10.04 L5.72 8.48 L4.20 5.75 L5.75 4.20 L8.48 5.72 L10.04 5.07 L10.90 2.06 L13.10 2.06 L13.96 5.07 L15.52 5.72 L18.25 4.20 L19.80 5.75 L18.28 8.48 Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  logout: '<path d="M14 4h6v16h-6M3 12h11M10 8l-4 4 4 4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  warning: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.01"/>',
  invite: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 12 0v1M19 8v6M16 11h6"/>',
};
// Carbon icons 11.90 (32 grid, filled) for the shell: switcher, nav, toggle.
const NAV_GROUPS = [['tree', 'list', 'book', 'map', 'lich', 'stats'], ['gop-y', 'members', 'nhan-quan-ly', 'verify', 'export', 'settings']];
const NAV_CI = { 'gop-y': 'sheet', tree: 'tree', list: 'search', book: 'book', map: 'map', lich: 'gio', stats: 'chart', members: 'user', 'nhan-quan-ly': 'tree', verify: 'flag', export: 'dl', settings: 'gear' };
// Switcher = switch family (one family today; more families become more rows). Subtitle: size and your role, like an organisation list.
// ---------- families: one row component for the switcher, the settings list and the "Mở khi vào" sheet ----------
// Hash: #/<family>/<page> for every family; old #page links are the default family (duong). Family id = slug.
const FAM_VIS_LBL = { public: 'Công khai', link: 'Có đường dẫn', private: 'Riêng tư' };
// Records of the families this device follows (in the order the user added them). duong is the fallback until its details load.
const followedRecs = () => S.followedFams().map((id) => S.familyMeta(id) || (id === 'duong' ? { id, slug: id, name: 'Họ Dương', han: '', visibility: 'public', my_role: null } : { id, slug: id, name: id, han: '', visibility: 'public', my_role: null }));
// Second line of a family row: your role or follow state, the visibility word, the people count. Plain text, joined by " · ".
function famLine2(f) {
  const cur = f.id === S.curFamily();
  const role = f.my_role ? ROLE_LBL[f.my_role] : (S.isFollowing(f.id) ? 'Đang theo dõi' : '');
  const n = cur ? M.all.length : f.people; // everyone, including people married in
  return [role, FAM_VIS_LBL[f.visibility] || '', n != null ? `${n} người` : ''].filter(Boolean).join(' · ');
}
// One row: 40px Hán tile · name (one line) · secondary line · chevron. Whole row is the link. min 64px.
const famRowHtml = (f, href, cur = false) => `<a class="famr" href="${href}"${cur ? ' aria-current="page"' : ''}>
  ${familyCrest(f, 'md')}
  <span class="famr-tx"><span class="famr-nm">${esc(f.short_name || f.name)}</span><span class="famr-sb">${esc(famLine2(f))}</span></span>
  <span class="famr-go" aria-hidden="true">›</span></a>`;
// Background renders (family details arrive, a store change) must not discard a sheet the user has open in the page:
// they wait until that dialog closes and render once then. Sheets on <body> (the relation sheet) and kept views (map,
// book) survive a render, so those render at once. User actions and route changes still call render() at once.
let renderHeld = null;
function renderKeeps() { const { view, arg, fam } = route(); const key = mountKey(view, arg, fam); return !!key && key === mounted && keptNode(view); }
function renderSoon() {
  const open = main.querySelector('dialog[open]');
  if (!open || renderKeeps()) return render();
  if (renderHeld?.isConnected) return;
  renderHeld = open;
  open.addEventListener('close', () => { renderHeld = null; renderSoon(); }, { once: true });
}
// Families whose details are not loaded yet are fetched once; the chrome repaints when they arrive.
let famLoading = false; const famTried = new Set(); // ids asked for once; a retry (force) asks again
function refreshFams(force) {
  if (famLoading) return;
  const missing = S.followedFams().filter((id) => !S.familyMeta(id) && (force || !famTried.has(id)));
  if (!missing.length) return;
  missing.forEach((id) => famTried.add(id));
  famLoading = true;
  Promise.allSettled(missing.map((id) => S.fetchFamily(id))).then((rs) => {
    famLoading = false;
    if (rs.some((r) => r.status === 'fulfilled')) renderSoon();
  });
}
// "Tất cả dòng họ (n)": first row of the switcher and of the "Mở khi vào" sheet, only when 2+ families are followed.
const allRow = (cur) => { const n = S.scopeFams().length; return n >= 2 ? `<a class="famr" href="#/${S.ALL_FAMS}/tree"${cur ? ' aria-current="page"' : ''}>
  <span class="ibox" aria-hidden="true">${cic('switcher', 20)}</span>
  <span class="famr-tx"><span class="famr-nm">Tất cả dòng họ (${n})</span><span class="famr-sb">Người trong mọi dòng họ bạn theo dõi</span></span>
  <span class="famr-go" aria-hidden="true">›</span></a>` : ''; };
function openSwitcher() {
  document.querySelector('dialog.csw')?.remove();
  const d = document.createElement('dialog'); d.className = 'csw'; d.setAttribute('aria-labelledby', 'csw-h');
  const cur = S.curFamily();
  d.innerHTML = `<div class="csw-box"><div class="csw-hd"><h2 id="csw-h" tabindex="-1" autofocus>Chọn dòng họ</h2><button type="button" class="csw-x" aria-label="Đóng" title="Đóng">${cic('close', 20)}</button></div>
    <div class="famrs">${allRow(cur === S.ALL_FAMS)}${followedRecs().map((f) => famRowHtml(f, S.famHash(f.id, 'tree'), f.id === cur)).join('')}
    <a class="famr add" href="#/${S.ALL_FAMS}/tree"><span class="famr-tx"><span class="famr-nm">＋ Tìm / lập dòng họ</span></span></a></div></div>`;
  document.body.append(d);
  const close = () => { d.close(); d.remove(); $('#swbtn')?.focus(); };
  d.querySelector('.csw-x').addEventListener('click', close);
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.famr')) close(); });
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.showModal();
}
// "Mở khi vào ứng dụng": the family the app opens on when the address has no family. Radio sheet, no stars.
function openDefaultSheet() {
  const def = S.defaultFamily();
  const d = dialog(`<h2>Mở khi vào ứng dụng</h2><div class="famrs">${S.scopeFams().length >= 2 ? `<label class="famr famr-radio"><input type="radio" name="defam" value="${S.ALL_FAMS}" ${def === S.ALL_FAMS ? 'checked' : ''}><span class="famr-tx"><span class="famr-nm">Tất cả dòng họ (${S.scopeFams().length})</span></span></label>` : ''}${followedRecs().map((f) => `<label class="famr famr-radio"><input type="radio" name="defam" value="${esc(f.id)}" ${f.id === def ? 'checked' : ''}><span class="famr-tx"><span class="famr-nm">${esc(f.short_name || f.name)}</span><span class="famr-sb">${esc(S.familyHan(f.id) || '')}</span></span></label>`).join('')}</div><div class="row end"><button type="button" class="btn gh" data-cancel>Đóng</button></div>`, () => {});
  d.querySelectorAll('input[name=defam]').forEach((r) => { r.onchange = () => { S.setPrefs({ default_family: r.value }); d.close(); d.remove(); render(); }; });
}
// Family id from the hash, with the page: '#/nguyen/person/P1' -> fam 'nguyen', view 'person'.
// Links inside the app keep the family on screen: '#person/P1' in nguyen becomes '#/nguyen/person/P1'.
// Short branch label from the founder's name, any family: "Dương Văn Lộc" -> "Lộc", "Trần Thị Năm" -> "Năm".
const chiName = (n) => { const w = String(n || '').trim().split(/\s+/); const rest = w.length > 2 && /^(Văn|Thị)$/i.test(w[1]) ? w.slice(2) : w.slice(1); return rest.length ? rest.join(' ') : String(n || ''); };
// "họ Dương", "họ Võ", … for a person's own family (married-in labels: Rể/Dâu họ …).
const hoOf = (p) => { const n = S.familyName((p && p.fam) || S.curFamily()) || ''; return /^họ\s/i.test(n) ? 'họ ' + n.replace(/^họ\s+/i, '') : 'họ ' + n; };
const inLaw = (p) => `${p.data.sex === 'm' ? 'Rể' : 'Dâu'} ${hoOf(p)}`;
// Links into a family: famHrefOf(family id or ref, page). hf() is the same for the family on screen. Every family link goes through here.
const famHrefOf = (f, p) => (/^login/.test(p) || NO_FAM.includes(p.split(/[/?]/)[0]) ? '#' + p : S.famHash(f, p));
const hf = (p) => famHrefOf(S.curFamily(), p);
// Link to a row's own family: in "Tất cả" every row names its family, elsewhere the current one is used.
const ph = (p, path) => (S.isAll() ? S.famHash(p.fam || 'duong', path) : hf(path));
// 2+ families in scope: family chips, the Dòng họ filter and the family picker. One family: none of them.
const multiFam = () => S.isAll() && S.scopeFams().length >= 2;
const famChipIf = (p) => (multiFam() && p ? famChip(S.familyLabel(p.fam || 'duong'), S.familyHan(p.fam || 'duong'), S.familyMeta(p.fam || 'duong')) : '');
const famSelect = (id, val, list = S.scopeFams()) => `<select id="${id}" aria-label="Dòng họ"><option value="">Mọi dòng họ</option>${list.map((f) => `<option value="${esc(f)}" ${f === val ? 'selected' : ''}>${esc(S.familyName(f))}</option>`).join('')}</select>`;
// "Tất cả" pages that work per family (tree, book, export, add, review, members): a calm list of the families in
// scope (or the ones matching pred), last used first. Tapping one opens that family's own page.
function famPicker(view, heading, lead, pred = () => true) {
  const used = S.getPrefs().fam_used || [];
  const recs = followedRecs().filter((f) => S.scopeFams().includes(f.id) && pred(f)).sort((a, b) => (used.indexOf(a.id) < 0 ? 1e9 : used.indexOf(a.id)) - (used.indexOf(b.id) < 0 ? 1e9 : used.indexOf(b.id)));
  main.innerHTML = `<h1>${heading}</h1><p class="sub">${recs.length ? lead : 'Bạn chưa có quyền quản lý dòng họ nào.'}</p><div class="famrs">${recs.map((f) => famRowHtml(f, S.famHash(f.id, view))).join('')}</div>`;
}
// theme: '' = follow system, 'light', 'dark'
const themePref = () => S.getPrefs().theme || '';
const isDark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
function setTheme(t) { S.setPrefs({ theme: t }); if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#161616'); render(); }
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!themePref()) render(); });
// Side nav: rail (icons) or expanded. A stored choice wins ('1' rail, '0' expanded); with none, desktop (>= 66rem) starts
// expanded and tablet (42-65.98rem) starts as rail. Same rule as the app shell.
const railPref = () => { const v = localStorageGet('gp_rail'); return v === '1' || (v !== '0' && !layoutAtLeast('wide')); };
function applyRail() { document.body.classList.toggle('rail', railPref()); }
const icon = (n) => { if (!IC[n]) console.warn('giapha: no icon for key', n); return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ''}</svg>`; };
const BASE_TITLE = document.title; // the document title on every page but a single-object page (render sets it)
// [route, long label, short label, icon, group]
const NAV = [
  ['list', 'Tìm / Danh sách', 'Tìm', 'search', 'Xem'], ['tree', 'Cây gia phả', 'Cây', 'tree', 'Xem'], ['lich', 'Lịch', 'Lịch', 'gio', 'Xem'],
  ['book', 'Sách gia phả', 'Sách', 'book', 'Xem'], ['map', 'Bản đồ', 'Bản đồ', 'map', 'Xem'], ['stats', 'Thống kê', 'Thống kê', 'chart', 'Xem'],
  ['gop-y', 'Góp ý', 'Góp ý', 'note', 'Dữ liệu'], ['members', 'Thành viên & quản trị', 'Thành viên', 'user', 'Dữ liệu'], ['nhan-quan-ly', 'Nhận quản lý cây', 'Nhận cây', 'tree', 'Dữ liệu'], ['verify', 'Cần bổ sung', 'Bổ sung', 'flag', 'Dữ liệu'], ['export', 'Tải về', 'Tải về', 'dl', 'Dữ liệu'], ['settings', 'Cài đặt', 'Cài đặt', 'gear', 'Dữ liệu'],
];
const MOBILE_TABS = ['list', 'tree', 'lich', 'book', 'more'];
// Suggestions waiting for an editor (badge on Duyệt đóng góp). Refreshed by render(), throttled.
const SUG = { sugCount: 0, sugFetchedAt: 0, joinCount: 0 }; // one object: app-members.js sets sugCount. joinCount: join requests waiting (members page badge)
// Admin pages: the family on screen, or in "Tất cả" every family the viewer may review (admin or owner).
const adminFams = () => S.scopeFams().filter((f) => S.can(S.roleIn(f), 'admin'));
const famsHere = () => (S.isAll() ? adminFams() : [S.curFamily()]);
const canAdminHere = () => (S.isAll() ? adminFams().length > 0 : S.isAdmin());
// Families on screen where this account may read an admin-only endpoint (guests never call them: no 401s on a cold load).
const famsFor = (action) => famsHere().filter((f) => S.can(S.roleIn(f), action));
// Chips and the Dòng họ filter only when the combined page spans 2+ families.
const multiHere = () => S.isAll() && famsHere().length >= 2;
const chipOf = (f) => (multiHere() && f ? famChip(S.familyLabel(f), S.familyHan(f), S.familyMeta(f)) : '');
// A link to a row's own family: in "Tất cả" the family is in the address, elsewhere the family on screen is used.
const rowHref = (f, path) => (S.isAll() ? S.famHash(f, path) : hf(path));
function refreshSugCount(force) {
  if (!force && Date.now() - SUG.sugFetchedAt < 20000) return;
  SUG.sugFetchedAt = Date.now();
  const revFams = famsFor('review'); const memFams = famsFor('members');
  if (!revFams.length) SUG.sugCount = 0;
  if (!memFams.length) SUG.joinCount = 0;
  Promise.all(revFams.map((f) => S.listSuggestions('pending', f).then((j) => j.counts?.pending || 0, () => 0))).then((a) => { const n = a.reduce((x, y) => x + y, 0); if (n !== SUG.sugCount) { SUG.sugCount = n; chrome(); } });
  Promise.all(memFams.map((f) => S.listMembers(f).then((j) => j.counts?.pending || 0, () => 0))).then((a) => { const n = a.reduce((x, y) => x + y, 0); if (n !== SUG.joinCount) { SUG.joinCount = n; chrome(); } });
}

// Lịch tab badge: unread Tin họ posts plus gatherings within 7 days (device-local seen time). Members only.
let lichN = 0;
function refreshLichBadge() {
  const fam = S.curFamily();
  if (fam === S.ALL_FAMS || !S.isMember()) { if (lichN) { lichN = 0; chrome(); } return; }
  need('news').then(() => NW.loadPosts(fam)).then(() => { const n = NW.badgeFor(fam, S.getPrefs); if (n !== lichN) { lichN = n; chrome(); } }, () => {});
}
// The stripe wraps by width, so its real height is measured (ResizeObserver) into --pnote-h and --stack-top on <html>:
// the shell pads for it (body.has-pnote .shell, app.css) and the sticky toolbars and tab bar stack under it (tokens.css).
// 'stack-change' tells ui.js to re-aim its sticky observer.
let pnoteWatched = false;
const pnoteRO = typeof ResizeObserver === 'function' ? new ResizeObserver(() => syncPnote()) : null;
// P1c: the members-only notice under the top bar (#pnote, index.html). Shown only to a non-member, and only where the
// view can hold a hidden living person. Not dismissible. The stripe is fixed below the top bar; body.has-pnote pads the shell.
function privNote(view, arg) {
  const el = $('#pnote'); if (!el) return;
  const on = noticeNeeded({ view, arg, member: S.isMember(), all: S.isAll(), M });
  document.body.classList.toggle('has-pnote', on);
  el.hidden = !on;
  if (!on) { el.innerHTML = ''; syncPnote(); return; }
  const fam = S.curFamily();
  el.innerHTML = noticeHtml({ signedIn: S.signedIn(), joinHref: hf('join'), loginHref: `/api/auth/google?next=${fam === 'duong' ? 'join' : `/${fam}/join`}` });
  if (!pnoteWatched) { pnoteWatched = true; pnoteRO?.observe(el); }
  syncPnote();
}
function syncPnote() {
  const el = $('#pnote'); if (!el) return;
  const root = document.documentElement.style;
  if (el.hidden) { root.removeProperty('--pnote-h'); root.removeProperty('--stack-top'); }
  else { const h = el.getBoundingClientRect().height; root.setProperty('--pnote-h', h + 'px'); root.setProperty('--stack-top', `calc(var(--topbar-h) + ${h}px)`); }
  dispatchEvent(new Event('stack-change'));
}
function chrome() {
  const r = route().view;
  const cur = r === 'person' ? 'list' : r;
  const tl = railPref() ? 'Mở rộng menu' : 'Thu gọn menu';
  const nav = $('#nav'); nav.className = isWide() ? 'side' : 'tabs';
  nav.innerHTML = isWide() ? `<div class="sn-items">${NAV_GROUPS.map((grp) => grp.filter((k) => (k !== 'members' || canAdminHere()) && (k !== 'nhan-quan-ly' || S.signedIn())).map((k) => { const n = NAV.find((x) => x[0] === k);
      return `<a href="${k === 'nhan-quan-ly' && !S.isAll() ? hf('members?tab=nhan-quan-ly') : hf(`${k}`)}" class="sn-link${cur === k ? ' on' : ''}" ${cur === k ? 'aria-current="page"' : ''} title="${n[1]}">${cic(NAV_CI[k])}<span class="sn-tx">${n[1]}</span>${(k === 'review' || k === 'gop-y') && SUG.sugCount ? ` <b class="badge">${SUG.sugCount}</b>` : ''}${k === 'lich' && lichN ? ` <b class="badge">${lichN}</b>` : ''}${k === 'members' && SUG.joinCount ? ` <b class="badge">${SUG.joinCount}</b>` : ''}</a>`; }).join('')).join('<hr class="sn-div">')}</div>
    <div class="sn-foot"><button type="button" class="sn-toggle" data-acct="${S.signedIn() ? 'sheet' : 'in'}" title="${S.signedIn() ? 'Tài khoản' : 'Đăng nhập'}">${cic('user')}<span class="sn-tx">${S.signedIn() ? esc(accName()) + ' · Tài khoản' : 'Đăng nhập'}</span></button><button type="button" class="sn-toggle" id="sntoggle" aria-controls="nav" aria-label="${tl}" aria-expanded="${!railPref()}">${cic(railPref() ? 'chevR' : 'chevL')}<span class="sn-tx">${tl}</span></button></div>` : MOBILE_TABS.map((k) => { if (k === 'more') { const on = ['map', 'stats', 'gop-y', 'mine', 'review', 'members', 'join', 'verify', 'export', 'more'].includes(navLevel().tab); return `<a href="${hf(`more`)}" class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''}>${cic('more', 20)}<span>Thêm</span></a>`; }
    const n = NAV.find((x) => x[0] === k); return `<a href="${hf(`${k}`)}" class="${navLevel().tab === k ? 'on' : ''}" ${navLevel().tab === k ? 'aria-current="page"' : ''}>${cic(NAV_CI[k], 20)}<span>${n[2]}</span>${k === 'lich' && lichN ? ` <b class="badge">${lichN}</b>` : ''}</a>`; }).join('');
  const root = navLevel(route()).root;
  $('.cbar').classList.toggle('inner', !root);
  $('#cbl').innerHTML = '<button class="cbar-sw" id="swbtn" type="button" aria-label="Chọn dòng họ" aria-haspopup="dialog" title="Chọn dòng họ">' + cic('switcher', 20) + '</button>' + (root ? '' : '<button class="cbar-back" id="cbback" type="button" aria-label="Quay lại" title="Quay lại">‹</button>');
  applyRail();
  { const b = $('#topsearch'); b.innerHTML = cic('search', 20); }
  { const b = $('#thm'); const d = isDark(); b.innerHTML = cic(d ? 'sun' : 'moon', 20); b.setAttribute('aria-label', d ? 'Chuyển sang nền sáng' : 'Chuyển sang nền tối'); b.title = b.getAttribute('aria-label'); }
  const st = S.status;
  const label = st.state === 'syncing' ? 'Đang đồng bộ' : st.state === 'offline' ? `Offline${st.pending ? ' · ' + st.pending + ' chờ gửi' : ''}` : st.state === 'error' ? 'Chưa đồng bộ được' : st.pending ? `${st.pending} chờ gửi` : 'Đã đồng bộ';
  $('#sync').innerHTML = `<i class="${st.state === 'error' ? 'red' : st.state === 'offline' || st.pending ? 'yellow' : st.state === 'syncing' ? 'blue' : 'green'}"></i><span>${label}</span>`;
  $('#sync').title = st.error || label;
  if (restoreY != null) restoreWhenDrawn(restoreY); // Back returns to where the list was
}

// ---------- page wrapper: the bar is the single page title ----------
function stripTitles() {
  for (const h of main.querySelectorAll('h1:not(.keep)')) { // detail pages keep their big title (h1.keep)
    if (!$('#cbtitle').textContent.trim()) $('#cbtitle').textContent = h.textContent.trim();
    const row = h.parentElement; h.remove();
    if (row !== main && !row.textContent.trim() && !row.querySelector('button,a,input,select,img,svg')) row.remove();
  }
}
new MutationObserver(() => { if (main.querySelector('h1:not(.keep)')) stripTitles(); }).observe(main, { childList: true, subtree: true });
// #view/arg?query: the query (only #mine?r=... uses it) is split off first.
// #[/family]/view/arg?query. Old hashes (no family) are the default family, duong. '/tat-ca/' = all families in scope.
function route() {
  let raw = location.hash.slice(1); let fam = 'duong';
  const mo = /^\/?moi(?:\/(.*))?$/.exec(raw); // an invite link: #/moi/<token> (no family in the path; the token is not decoded)
  if (mo) return { view: 'moi', arg: mo[1] || '', qs: new URLSearchParams(), fam };
  const tm = /^\/t\/([a-z0-9-]{1,60})(?=[/?]|$)\/?(.*)$/.exec(raw); // #/t/<short uid>/...: the canonical address
  const fm = tm ? null : /^\/([a-z0-9-]{1,60})(?:\/(.*))?$/.exec(raw);
  if (tm) { raw = tm[2] || ''; fam = tm[1]; }
  else if (fm) { raw = fm[2] || ''; fam = fm[1]; } // 'tat-ca' = all families in scope
  const qi = raw.indexOf('?'); const [view, arg] = (qi < 0 ? raw : raw.slice(0, qi)).split('/');
  return { view: view || 'tree', arg: decodeURIComponent(arg || ''), qs: new URLSearchParams(qi < 0 ? '' : raw.slice(qi + 1)), fam };
}
// Level of the current page: root pages (the bottom tabs and the desktop primaries) or inner pages with a parent.
const MORE_KIDS = ['map', 'stats', 'verify', 'consistency', 'export', 'gop-y', 'members', 'join', 'settings', 'tai-khoan', 'nhan-quan-ly', 'nguon-tai-lieu'];
function navLevel(r = route()) {
  const { view, arg } = r;
  if (view === 'person') return { root: false, parent: hf('list'), tab: 'list' };
  if (view === 'sua') return { root: false, parent: hf(`person/${arg}`), tab: 'list' };
  if (view === 'su-kien') return { root: false, parent: hf(`person/${arg}`), tab: 'list' };
  if (view === 'tin') return { root: false, parent: hf('lich'), tab: 'lich' };
  if (view === 'tin-sua') return { root: false, parent: hf('tin'), tab: 'lich' };
  if (view === 'relpath') return { root: false, parent: arg ? hf(`person/${encodeURIComponent(arg)}`) : hf('list'), tab: 'list' };
  if (view === 'quat') return { root: false, parent: arg ? hf(`person/${encodeURIComponent(arg)}`) : hf('list'), tab: 'list' };
  if (view === 'thung-rac' || view === 'nguon-tai-lieu' || view === 'nhap-goi' || view === 'theo-doi') return { root: false, parent: hf('more'), tab: 'more' };
  if (view === 'bieu-quyet' || view === 'nguoi-hieu-dinh') return { root: false, parent: hf('more'), tab: 'more' };
  if (view === 'place') return { root: false, parent: hf('list'), tab: 'list' };
  if (view === 'ho') return { root: false, parent: '#/' + S.ALL_FAMS + '/tree', tab: 'more' };
  if (view === 'them') { const pid = FORM.formSt?.prefill?.parent; return { root: false, parent: pid ? hf(`person/${pid}`) : hf('list'), tab: 'list' }; }
  if (view === 'cai-dat-dong-ho' || view === 'cach-goi') return { root: false, parent: hf('settings'), tab: 'more' };
  if (view === 'nguoi-ke-nhiem') return { root: false, parent: hf('cai-dat-dong-ho'), tab: 'more' };
  if (view === 'vai-tro') return { root: false, parent: hf('members?tab=thanh-vien'), tab: 'more' };
  if (view === 'doi-chi') return { root: false, parent: hf('stats'), tab: 'more' };
  if (view === 'tai-khoan' && arg) return { root: false, parent: '#tai-khoan', tab: 'more' }; // Tài khoản subpages back to the page
  if (view === 'dang-nhap-2fa') return { root: false, parent: '#tree', tab: 'tree' }; // sign-in step 2 (twostep.js)
  if (MORE_KIDS.includes(view)) return { root: false, parent: hf('more'), tab: 'more' };
  return { root: true, tab: view || 'tree' };
}
// Hashes of this app session (for Back: history.back() inside the app, the declared parent after a deep link).
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; // the shell restores the list position itself (Back)
const navTrail = [location.hash]; const scrollMemo = new Map(); let restoreY = null;
function trailUpdate() {
  const h = location.hash; const top = navTrail[navTrail.length - 1];
  scrollMemo.set(top, scrollY);
  if (navTrail.length > 1 && navTrail[navTrail.length - 2] === h) { navTrail.pop(); restoreY = scrollMemo.get(h) ?? null; }
  else { navTrail.push(h); restoreY = null; }
}
// The list is drawn after render() returns (and again when data arrives), so for about a second the position is
// set on each frame where the page is tall enough to hold it.
function restoreWhenDrawn(y, n = 0) {
  restoreY = null;
  if (document.documentElement.scrollHeight >= y + innerHeight && Math.abs(scrollY - y) > 2) scrollTo(0, y);
  if (n < 60) requestAnimationFrame(() => restoreWhenDrawn(y, n + 1));
}
function goBack() { if (navTrail.length > 1) history.back(); else location.hash = navLevel().parent || hf('tree'); }

// Same-route re-render (a sync or any store change calls render()): the book iframe and the map instance stay mounted,
// so the book is not reloaded (scroll kept) and the map keeps its zoom. The tree is rebuilt from the data, and its
// canvas keeps its scroll position. `mounted` is the key of the view on screen; the DOM is checked too (other code
// may have replaced main since).
let mounted = null; let treeKeep = null;
let treeReset = false; // Mở hết / Đóng hết (desk chart): the next draw starts at the selection, not at the old scroll
function mountKey(view, arg, fam) {
  if (S.isAll()) return null;
  if (view === 'book') return `book|${fam}|${arg}`;
  if (view === 'map') return `map|${fam}`;
  if (view === 'tree' && isDesk()) return `tree|${fam}|${arg}|${localStorageGet('gp_tmode') || 'chart'}|${localStorageGet('gp_sel') || ''}|${S.getPrefs().filters?.chi || ''}`;
  return null;
}
const keptNode = (view) => (view === 'book' ? !!main.querySelector('iframe.bookfr') : view === 'map' ? !!AM?.MAPX?.m && !!AM.MAPX.node && main.querySelector('#mapc') === AM.MAPX.node : false);
// Every family page has one address: #/t/<short uid>/<path>. Any other form (a custom URL, a legacy id or slug, a
// former slug, the implicit default family) moves there with location.replace, keeping the path and the query. A
// family whose short uid is not known yet is fetched first; a family without a short uid (an old record) is left alone.
function canonicalize(fam, view) {
  const h = location.hash;
  const m = /^#\/(?:t\/)?([a-z0-9-]{1,60})(?=[/?]|$)(.*)$/.exec(h);
  if (m && m[1] === S.ALL_FAMS) return;
  if (m && NO_FAM.includes(m[1])) return; // a family-less page with a slash address (#/moi/<token>, the account pages): not a family
  let rest;
  if (m) {
    if (h.startsWith('#/t/') && /^[0-9a-f]{12}$/.test(m[1])) return; // already canonical
    rest = m[2];
  } else {
    if (NO_FAM.includes(view)) return; // an address without a family (the clan page, the account page)
    const v = h.slice(1); rest = v ? '/' + v : '/tree';
  }
  // replaceState, not replace: the page already shows this family (its state is keyed by the id), so no second render.
  const go = (short) => {
    if (location.hash !== h || route().fam !== fam) return;
    const to = `#/t/${short}${rest}`;
    history.replaceState(history.state, '', to);
    // the navigation trail and the scroll memory name a page by its address: the same page, now under its new address
    for (let i = 0; i < navTrail.length; i++) if (navTrail[i] === h) navTrail[i] = to;
    if (scrollMemo.has(h)) { scrollMemo.set(to, scrollMemo.get(h)); scrollMemo.delete(h); }
  };
  const known = S.familyMeta(fam);
  if (known) { if (known.short_uid) go(known.short_uid); return; }
  S.fetchFamily(fam).then((f) => { if (f.short_uid) go(f.short_uid); }, () => {});
}
const triedRef = new Set(); // refs the server could not resolve (rendered as given; see render)
function render() {
  const keepY = scrollY;
  if (formGuard()) return;
  const { view, arg, fam } = route();
  // One key per family: the store only sees ids. An address whose family is not known yet is resolved first, once.
  // (a family-less address, such as the old #tim-dong-ho or the account page, does not wait for a family)
  const familyless = !/^#\/t?\//.test(location.hash) && (NO_FAM.includes(view) || view === 'tim-dong-ho');
  if (fam !== S.ALL_FAMS && !familyless && !S.familyIdOf(fam) && !triedRef.has(fam)) {
    main.innerHTML = '<p class="sub">Đang mở dòng họ…</p>';
    S.resolveRef(fam).then(() => render(), () => { triedRef.add(fam); S.forceFamily(fam); render(); });
    return;
  }
  if (fam !== S.ALL_FAMS) canonicalize(fam, view);
  if (canonicalView(view) !== view) { location.replace(S.famHash(fam, canonicalView(view))); return; } // #gio goes to Lịch
  if ((location.hash === '' || location.hash === '#') && S.defaultFamily() !== 'duong') { location.hash = `/${S.defaultFamily()}/tree`; return; }
  if (fam === S.ALL_FAMS && (view === 'person' || view === 'sua')) { const pp = S.get(arg); if (pp?.fam) { location.replace(S.famHash(pp.fam, `${view}/${arg}`)); return; } } // a person lives in one family
  // the recent families are kept by id: a page reached by its short uid is the same family (no write, no render)
  const famId = S.familyIdOf(fam) || fam;
  if (fam !== S.ALL_FAMS && !NO_FAM.includes(view) && (S.getPrefs().fam_used || [])[0] !== famId) S.setPrefs({ fam_used: [famId, ...(S.getPrefs().fam_used || []).filter((x) => x !== famId)].slice(0, 8) });
  S.setFamily(fam);
  M = withEst(build()); chrome(); privNote(view, arg); refreshSugCount(); refreshFams(); refreshLichBadge();
  const key = mountKey(view, arg, fam);
  const kept = !!key && key === mounted && keptNode(view);
  // same page drawn again (a sync, families arriving): the focused text field gets its focus and caret back after
  const fa = document.activeElement;
  const refocus = render.hash === location.hash && fa?.id && main.contains(fa) && /^(INPUT|TEXTAREA)$/.test(fa.tagName)
    ? { id: fa.id, s: fa.selectionStart, e: fa.selectionEnd, v: fa.value } : null; // v: the text as typed (the new field is built from the last committed route value)
  render.hash = location.hash;
  const cvOld = main.querySelector('#cv'); const treePos = cvOld && key === mounted && !treeReset ? { l: cvOld.scrollLeft, t: cvOld.scrollTop } : null; treeReset = false;
  mounted = null;
  if (view === 'tim-dong-ho') { location.replace('#/' + S.ALL_FAMS + '/tree'); return; } // old find-page link: the all-families tree
  if (view === 'mine' || view === 'review') { location.replace(gopyHref(view === 'review' && canAdminHere() ? 'review' : 'mine', route().qs.get('r') || '')); return; } // old Góp ý addresses: the tab
  // Old addresses of the hub's tabs: forwarded (no history entry), like the old Góp ý addresses above.
  if (view === 'bieu-quyet' || view === 'nguoi-hieu-dinh') { location.replace(S.famHash(fam, `members?tab=${view === 'bieu-quyet' ? 'bieu-quyet' : 'hieu-dinh'}`)); return; }
  if (view === 'nhan-quan-ly' && !S.isAll()) { location.replace(S.famHash(fam, 'members?tab=nhan-quan-ly')); return; } // with a family on screen: its tab; "Tất cả" keeps the page
  if (!famGate(view)) return;
  const loadingNow = !S.isAll() && DATA_VIEWS.includes(view) && !S.hasData(fam) && S.loading(fam);
  const suggestNeed = (pid) => { const p = M.byId.get(pid); if (p) goForm({ kind: 'sua', p, only: ['born', 'died'] }); }; // Góp ý (Cần bổ sung): the birth and death years of that person
  const v = loadingNow ? skeleton : { consistency: (a) => CS.consistencyPage(main, { fam: S.curFamily(), hf, suggest: suggestNeed }), relpath: (a) => RP.relpathPage(main, { hf, M, a, b: route().qs.get('b') || '' }), quat: (a) => FAN.fanPage(main, { hf, M, a, n: Number(route().qs.get('n')) || 4, download, printSheet, onGap: gapAdd }), tree, list: listView, person, lich: (a) => AL.gio(a), verify: (a) => AL.verify(a), tin: (a) => (a ? NW.detailPage(main, { fam: S.curFamily(), hf, id: a, getPrefs: S.getPrefs, setPrefs: S.setPrefs, isMember: S.isMember() }) : NW.feedPage(main, { fam: S.curFamily(), hf, getPrefs: S.getPrefs, setPrefs: S.setPrefs, isMember: S.isMember() })), 'tin-sua': (a) => NW.editorPage(main, { fam: S.curFamily(), hf, id: a, kind: route().qs.get('kind') === 'gathering' ? 'gathering' : 'notice' }), map: (a) => AM.map(a), stats: (a) => AS.stats(a), settings: (a) => AS.settings(a), export: (a) => AX.exportView(a), more: (a) => AS.more(a), book: bookLink, members: (a) => AD.membersHub(a), join: (a) => AD.join(a), 'gop-y': (a) => AD.gopy(a), 'cai-dat-dong-ho': (a) => AS.famSettings(a), 'su-kien': (a) => ALF.eventPage(a), 'bieu-quyet': () => CN.decisionsPage(main, { fam: S.curFamily() }), 'nguoi-hieu-dinh': () => GG2.curatorPage(main, { fam: S.curFamily() }), 'nhap-goi': () => PKG.importPage({ main, toast }), 'theo-doi': () => followPage(main), 'thung-rac': () => TR.trashPage(main, { fam: S.curFamily(), isAdmin: S.isAdmin() }), 'nguon-tai-lieu': () => sourcesPage(main, { fam: S.curFamily(), canEdit: S.isEditor() && !S.isAll() }), 'nguoi-ke-nhiem': (a) => AS.successionPage(a), 'vai-tro': (a) => AS.rolesPage(a), 'doi-chi': (a) => AS.statsGenPage(a), 'cach-goi': (a) => AS.kinRegionView(a), 'tai-khoan': () => ACCT.accountPage(main, { qs: route().qs, sub: route().arg, icon }), 'dang-nhap-2fa': () => TWO.twoStepPage(main), place: (a) => PL.placePage(main, a, { fam: S.curFamily(), personOf: (x) => M.byId.get(x), personHref: (x) => hf(`person/${x}`), nameOf: (pp) => `${rank(pp.data)} ${pp.data.name}`.trim() }), ho: (a) => CL.clanPage(main, a, { page: Number(route().qs.get('trang')) || 1, country: route().qs.get('qg') || '' }), sua: (a) => AF.formPage(a), them: (a) => AF.formPage(a), offer: (a) => SUC.offerView(a), trusted: (a) => SUC.trustedView(a), 'lap-gia-pha': () => SUC.createView(), 'nhan-quan-ly': () => CLM.reviewPage(main), moi: (a) => INV.invitePage(main, a, { googleUrl, famHref: famHrefOf }) }[view] || tree;
  // a page whose chunks are not loaded yet: the loading line, then the same address is drawn again (CHUNKS above)
  const want = loadingNow ? [] : [...chunksOf(view, route().qs), ...(v === tree && S.isAll() ? ['cay', 'succession'] : [])].filter((n) => !chunkOk.has(n));
  if (want.length) {
    main.innerHTML = '<p class="sub">Đang tải…</p>';
    need(...want).then(() => { if (render.hash === location.hash) render(); }, () => { if (render.hash === location.hash) main.innerHTML = emptyState('Chưa tải được trang này. Kiểm tra mạng rồi mở lại.'); });
    return;
  }
  // all-families tree (the family list): a same-route re-render (a sync) keeps the list on screen until the new one is painted
  const cayHere = S.isAll() && view === 'tree' && !!main.querySelector('#flist') && !!main.querySelector('#fq');
  if (kept) { if (view === 'map') { AM.mapFilterOpts(); AM.paintMap(); } } // the book iframe and the map stay as they are
  else {
    setUntag(null); if (!cayHere) main.innerHTML = ''; main.classList.remove('bookm'); main.classList.toggle('wide', view === 'tree' && isDesk() || view === 'map');
    treeKeep = treePos; v(arg); treeKeep = null;
  }
  mounted = key;
  if (view === 'book') bookBar();
  const famNow = S.curFamily(); // the decorations below load their chunk first (async, like their own requests)
  if ((view === 'more' || (view === 'gop-y' && route().qs.get('tab') === 'review')) && S.isEditor() && !S.isAll()) need('trash').then(() => TR.decorate(view === 'gop-y' ? 'review' : view, main, { fam: famNow, hf }), () => {});
  // Guests have no decisions (the API needs a member): no request from a guest's person or Thùng rác page (cold-load 401).
  // council.js decorate acts on these three pages only.
  if (S.isMember() && !S.isAll() && ['person', 'thung-rac', 'cai-dat-dong-ho'].includes(view)) { const personId = route().arg; need('council').then(() => CN.decorate(view, main, { fam: famNow, hf, personId }), () => {}); }
  if (view === 'cai-dat-dong-ho') need('news').then(() => NW.decorateSettings(main, famNow), () => {});
  if (view === 'tree' && !S.isAll()) CLM.decorate(main, { fam: S.curFamily(), copy: isCopy(S.curFamily()), orphaned: !!S.familyMeta(S.curFamily())?.orphaned_at }); // Nhận quản lý banner (claim.js)
  // Top bar and tab title. A single-object page shows that object's name: a person (the shared nameOf helper: a hidden
  // person reads "Riêng tư", an unnamed one "Chưa rõ tên"), a place, a clan (Họ) or a story. List pages keep their titles.
  {
    const pp = view === 'person' ? M.byId.get(arg) : null;
    const objH1 = arg && ['place', 'ho', 'tin'].includes(view) ? main.querySelector('h1.keep, h1.big') : null;
    const h = main.querySelector(':scope > h1, :scope > .row > h1'); const n = NAV.find((x) => x[0] === (view === 'person' ? 'list' : view));
    const title = pp ? (nameOf(pp.data) || 'Chưa rõ tên') : objH1 ? objH1.textContent.trim() : h ? h.textContent : n ? n[1] : view === 'more' ? 'Thêm' : '';
    $('#cbtitle').textContent = title;
    document.title = (pp || objH1) && title ? `${title} · Gia phả` : BASE_TITLE; // restored on every other page
  }
  famBar();
  if (S.signedIn() && !S.isAll()) need('succession').then(() => SUC.succBar(), () => {}); // the handover banner (signed in only)
  const back = refocus && document.getElementById(refocus.id);
  if (timFocus) { timFocus = false; $('#q')?.focus({ preventScroll: true }); } // "/" lands in the Tìm field
  else if (back && /^(INPUT|TEXTAREA)$/.test(back.tagName)) {
    back.focus({ preventScroll: true });
    // the text typed since the last committed value is kept; one input event re-filters the page for it
    if (back.value !== refocus.v) { back.value = refocus.v; back.dispatchEvent(new Event('input')); }
    try { back.setSelectionRange(refocus.s, refocus.e); } catch { /* type=search etc. */ }
  }
  else main.focus({ preventScroll: true });
  { const key = ['list', 'tree'].includes(view) && !/^@/.test(arg) ? view : location.hash; if (key !== render.last) { render.last = key; if (!/^@/.test(arg)) scrollTo(0, 0); } else if (!/^@/.test(arg)) scrollTo(0, keepY); }
  stripTitles();
  setTimeout(() => acShow(), 0);
}

// #tree tree-cards (owner 2026-11-24): the list continues up (clan, linked upper tree) and down (lower trees), see clan.js.
const treeRootIds = () => new Set(M.roots.map((r) => r.id));
const tierOpen = () => localStorageGet('gp_tier') === '1';
const nmOf = (p) => `${rank(p.data)} ${p.data.name}`.trim();
// Rows above the root, breadcrumb-overflow style: always TOÀN CẦU (clan), QUỐC GIA (when known) and the nearest upper
// tree right above our root; levels between them fold into one "Hiện thêm N tầng" row (remembered in gp_tier).
// Deeper upper trees are reached by navigating, not stacked.
// A KPI tile holds a short value only: the giỗ's lunar day/month ("15/3") or a short text (12 characters at most); a long
// text (a place, a note) is not a tile value and goes to the facts list, clamped to two lines with the full text as tooltip.
const gioTile = (t) => { const s = String(t || '').trim(); const m = s.match(/(\d{1,2})\s*(?:\/|tháng)\s*(\d{1,2})/); return m ? `${+m[1]}/${+m[2]}` : s.length <= 12 ? s : ''; };
const clamp2 = (t) => `<span class="clamp2" title="${esc(t)}">${esc(t)}</span>`;
// The trees above the root, read once for the list rows and the chart's context cards: head = TOÀN CẦU and QUỐC GIA cards,
// near = the nearest linked upper tree, toRoot = the line to the root ({ style, why }). any = the tree has a surname.
// The clan cards of a family, the Cây tab's order (TOÀN CẦU, then QUỐC GIA when known): { surname, head }. Shared by the Cây
// list (treeContext, above the root) and the profile's Tổ tiên (pedigreeHtml, which runs the other way: nation, then clan).
function clanHeadCards(f) {
  const name = S.familyName(f); const surname = CL.familySurname(name);
  if (!surname) return { surname: '', head: [] };
  const country = S.familyMeta(f)?.country || ''; const clanOk = CL.inClan(name, country); // a non-VN tree has no clan: no TOÀN CẦU / QUỐC GIA rows
  const meta = (clanOk && CL.clanMeta(name, renderSoon, country)) || { trees: 0, han: '' };
  const head = clanOk ? [{ kind: 'Toàn cầu', title: `Họ ${surname}`, sub: meta.trees ? `${meta.trees} cây` : '', href: CL.clanHref(name, country), style: 'dot', why: '', tile: surnameTileOf(surname) }] : [];
  // QUỐC GIA: this tree's country (Cài đặt dòng họ), else the clan's most common one; shown whenever any tree has one
  const qgs = (meta.countries || []).filter((c) => c.code !== 'NONE');
  const mine = country; const qg = clanOk && ((mine && qgs.find((c) => c.code === mine)) || (mine ? { code: mine, trees: 1 } : qgs[0]));
  if (qg) head.push({ kind: 'Quốc gia', title: `Họ ${surname} · ${countryName(qg.code)}`, han: meta.han, sub: `${qg.trees} cây`, href: `${CL.clanHref(name, country)}?qg=${qg.code}`, style: 'dot', why: 'nhóm theo họ' });
  return { surname, head };
}
function treeContext() {
  const f = S.curFamily(); LK.ensure(f); const name = S.familyName(f);
  const { surname, head } = clanHeadCards(f);
  if (!surname) return { any: false, head: [], near: [], toRoot: null };
  const up = LK.upLinkOf(f, treeRootIds()); const upP = up && M.byId.get(up.person);
  const near = up && upP ? [{ kind: 'Cây trên', title: up.other_label, sub: [up.other_name, up.other_years].filter(Boolean).join(' · '), href: LK.treeHref(up.other_family, up.other_person), style: 'dot', why: 'nhóm theo họ', tile: surnameTileOf(surname) }] : [];
  const toRoot = near.length ? { style: 'solid', why: `${up.other_parents.map((x) => x.name).join(' và ')} là ${up.other_parents.length > 1 ? 'cha mẹ' : 'cha/mẹ'} của ${nmOf(upP)}` } : { style: 'dot', why: 'cùng họ, chưa nối người' };
  return { any: true, head, near, toRoot };
}
// The chart's context cards above the root: the list's TOÀN CẦU, QUỐC GIA and nearest upper tree, with the line to the root.
function chartContext() {
  const { any, head, near, toRoot } = treeContext();
  const cards = [...head.map((c) => ({ label: c.kind, title: c.title, href: c.href })), ...near.map((c) => ({ label: 'Cây liên kết gần nhất', title: c.title, href: c.href }))];
  return any && cards.length ? { cards, why: toRoot.why } : null;
}
function upperCards() {
  const { any, head, near, toRoot } = treeContext();
  if (!any) return { html: '', any: false };
  const middle = []; // levels between the nation and the nearest upper tree (none known yet: one link is followed)
  const open = tierOpen();
  const toggle = middle.length ? `<button type="button" class="tmore" data-tier-more aria-expanded="${open}">${open ? 'Ẩn bớt' : `Hiện thêm ${middle.length} tầng`}</button>` : '';
  const cards = [...head, ...(open ? middle : []), ...near];
  return { any: true, html: head.map((c) => CL.treeCardHtml(c)).join('') + toggle + cards.slice(head.length).map((c) => CL.treeCardHtml(c)).join('')
    + `<div class="tgen tlk tl-${toRoot.style}" style="--d:0"><span>Cây này</span><span class="tlk-why">${esc(toRoot.why)}</span></div>` };
}
// Rows inside the list for a person: "↓ Cây …" (they founded a linked lower tree), and the spouse's birth tree.
const lowerCards = (p, depth) => LK.downLinksOf(S.curFamily(), p.id).filter((l) => !l.other_inlaw).map((l) => CL.treeCardHtml({ depth: depth + 1, style: 'solid', kind: 'Cây dưới', why: `${nmOf(p)} là thủy tổ`, title: `↓ ${l.other_label}`, href: LK.treeHref(l.other_family, l.other_person), tile: surnameTile(l.other_name) })).join('');
const spouseTree = (s, depth) => {
  if (!s.id) return '';
  const l = LK.linksOf(S.curFamily(), s.id).find((x) => x.status === 'accepted'); if (!l) return '';
  const q = M.byId.get(s.id); const w = q?.data.sex === 'f' ? 'Dâu' : q?.data.sex === 'm' ? 'Rể' : 'Dâu/rể';
  return `<a class="tsp-x" style="--d:${depth}" href="${esc(LK.treeHref(l.other_family, l.other_person))}">${w} từ ${esc(l.other_label)} ›</a>`;
};
function maybeCards() {
  if (!S.isEditor()) return '';
  const seen = new Set(); const out = [];
  for (const h of CL.matchHints(S.curFamily(), renderSoon)) {
    if (seen.has(h.other_family) || out.length >= 2) continue; seen.add(h.other_family);
    out.push(CL.treeCardHtml({ depth: 0, style: 'dash', maybe: true, kind: 'Có thể liên quan', why: `có thể cùng người (khớp ${Math.round(h.score * 100)}%)`, title: h.other_label, sub: `${h.name} ↔ ${h.other_name} · chưa xác nhận`, href: LK.treeHref(h.other_family, h.other_person), tile: surnameTile(h.other_name) }));
  }
  return out.join('');
}

// ---------- tree (collapsible) ----------
// The tree's line legend, from the ⋯ menu: a sheet that closes with Đóng or an outside tap.
function treeLinesSheet() {
  document.body.insertAdjacentHTML('beforeend', fsheet('Ý nghĩa các đường nối', CL.treeLinesHelpHtml()));
  const d = document.body.lastElementChild;
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.showModal();
}
// ---------- tree (Cây): one page for Sơ đồ and Danh sách ----------
// Desktop: the shared toolbar, then the card (chart or list) beside the side panel of the selected person (treeDesk).
// Phone: the list only (tree). Open branches on desktop: the focus rule (the path to the selection, its children and
// grandchildren; a manual +N opens one branch). Phone: the two-level default.
const hitsOf = (q) => (q ? new Set(M.all.filter((p) => fold(p.data.name + ' ' + (p.data.alias || '')).includes(q)).map((p) => baseOf(M, p).id)) : null);
// A search (or a jump to one person): each match with its ancestors, its children and grandchildren. Nothing else is drawn.
function searchShow(hits) {
  const show = new Set();
  for (const id of hits) { let p = M.byId.get(id); while (p) { show.add(p.id); p = M.byId.get(p.data.parent); } }
  for (const id of hits) for (const c of M.kids(id)) { show.add(c.id); for (const g of M.kids(c.id)) show.add(g.id); }
  return show;
}
// A new selection starts from the default view: the manual opens of the last one are cleared.
function pickSel(id) { localStorageSet('gp_sel', id); open.clear(); saveOpen(); }
const saveOpen = () => sessionSet('gp_open', JSON.stringify([...open]));
// The tree's header (both modes): the notices, the one toolbar (search, Bộ lọc, +, and on desktop the Sơ đồ / Danh sách switch and ⋯),
// the active filter tags and the filter sheet with the Chi select.
function treeHead({ arg = '', jump = '', chi, desk = false, mode = 'chart' }) {
  const seg = desk ? `<span class="seg"><button type="button" id="mchart" class="${mode === 'chart' ? 'on' : ''}" aria-pressed="${mode === 'chart'}">Sơ đồ</button><button type="button" id="mlist" class="${mode === 'list' ? 'on' : ''}" aria-pressed="${mode === 'list'}">Danh sách</button><button type="button" id="mfan" title="${esc(FANV.tree_option_title)}">${esc(FANV.tree_option)}</button></span>` : '';
  const branches = branchesOf(M);
  return `${isCopy(S.curFamily()) ? '' : BT.bannerHtml(S.curFamily())}${movedBannerHtml(S.familyMeta(S.curFamily()))}${followBannerHtml(S.familyMeta(S.curFamily()), { signedIn: !!S.myAccount()?.email })}${soonBanner()}
    ${toolbar({ id: 'q', ph: 'Tìm trong cây', val: jump ? '' : arg, active: chi ? 1 : 0, add: isCopy(S.curFamily()) ? '' : addBtn('data-add="list"', 'Thêm người'), extra: `${seg}${iconButton({ icon: 'more', label: 'Tùy chọn cây', attrs: 'id="tmore" aria-haspopup="menu"' })}` })}
    ${ltags(chi && M.byId.get(chi) ? [['chi', 'Chi ' + rank(M.byId.get(chi).data) + ' ' + M.byId.get(chi).data.name]] : [])}
    ${fpanel(`<label>Chi<select id="chi"><option value="">Cả họ</option>${branches.map((b) => `<option value="${b.id}" ${b.id === chi ? 'selected' : ''}>Chi ${esc(rank(b.data))} ${esc(chiName(b.data.name))}</option>`).join('')}</select></label>`)}`;
}
// The tree's rows (Danh sách): the people in order, each with its spouses, its children when open, and the cards around them.
// Shared by the phone tree and the desktop list card. desk: each row selects (data-sel) and the selected row is marked.
function treeRowsHtml({ show, hits, jump, inlawJump, chi, plain, isOpen, desk, sel }) {
  const out = []; const up = plain ? upperCards() : { html: '', any: false };
  if (up.html) out.push(up.html);
  const walk = (p, depth) => {
    if (show.size && !show.has(p.id)) return;
    const ks = M.kids(p.id); const open_ = isOpen(p, depth);
    const d = p.data;
    const sub = [depth ? '' : 'Đời ' + (d.gen || '?'), yearsHtmlOf(p), d.gio_lunar || d.death_lunar ? 'Giỗ ' + esc(d.gio_lunar || d.death_lunar) + ' ÂL' : ''].filter(Boolean).join(' · ');
    const toggle = ks.length ? `<button class="tg ${open_ ? 'op' : ''}" data-tg="${p.id}" aria-expanded="${open_}" aria-label="${open_ ? 'Đóng' : 'Mở'} nhánh">${open_ ? '−' : '+' + ks.length}</button>` : '';
    out.push(personItem({ rank: isLabelOnly(d) ? '' : rank(d), name: nameOf(d), sex: d.sex }, { variant: 'tree', depth, href: hf(`person/${p.id}`), hit: !!hits?.has(p.id), on: desk && p.id === sel, attrs: desk ? `data-sel="${p.id}"` : '', badge: d.name_han ? ` <span class="nhan" lang="zh-Hant">${esc(d.name_han)}</span>` : '', sub, action: toggle }));
    const sp = spouseList(M, p);
    for (const s of sp.list) out.push(spouseRow({ name: s.name, note: s.note, n: s.n, multi: sp.multi, id: s.id, href: s.id ? hf('person/' + s.id) : '', hit: !!s.id && s.id === inlawJump, sex: d.sex, depth }) + (plain ? spouseTree(s, depth) : ''));
    if (plain) out.push(lowerCards(p, depth));
    if (open_ && ks.length) out.push(`<div class="tgen" style="--d:${depth + 1}">Đời ${(d.gen || 0) + 1} · ${ks.length} người con</div>`);
    if (open_) for (const c of ks) walk(c, depth + 1);
  };
  for (const r of chi && M.byId.get(chi) ? [M.byId.get(chi)] : M.roots) walk(r, 0);
  if (plain) out.push(maybeCards());
  return out.join('') || '<p class="sub">Không tìm thấy.</p>';
}
// The controls both modes share: Chi, the ⋯ menu, the search box (the route keeps the query). keep: the desktop path to the
// selection, which Đóng hết leaves open (null on phone).
function treeWire({ desk, arg, keep }) {
  setUntag(() => { setChi(''); if (desk) pickSel(M.roots[0].id); render(); });
  $('#chi').onchange = (e) => { setChi(e.target.value); pickSel(e.target.value || M.roots[0].id); render(); };
  $('#mchart')?.addEventListener('click', () => { localStorageSet('gp_tmode', 'chart'); render(); });
  $('#mlist')?.addEventListener('click', () => { localStorageSet('gp_tmode', 'list'); render(); });
  $('#mfan')?.addEventListener('click', () => { location.hash = hf(`quat/${encodeURIComponent(localStorageGet('gp_sel') || M.roots[0]?.id || '')}`); }); // Biểu đồ quạt of the selected person
  $('#tmore').onclick = (e) => { e.stopPropagation(); popMenu(e.currentTarget, [['Mở hết', () => { M.ps.forEach((p) => M.kids(p.id).length && open.add(p.id)); saveOpen(); treeReset = true; render(); }], ['Đóng hết', () => { open.clear(); if (keep) M.ps.forEach((p) => M.kids(p.id).length && !keep.has(p.id) && open.add('!' + p.id)); saveOpen(); treeReset = true; render(); }], ['Ý nghĩa các đường nối', treeLinesSheet]], '<span class="dot m"></span> Nam · <span class="dot f"></span> Nữ · <b class="badge">+6</b> nhánh đóng'); };
  $('#tr')?.querySelector('[data-tier-more]')?.addEventListener('click', () => { localStorageSet('gp_tier', tierOpen() ? '0' : '1'); render(); });
  $('#q').oninput = (e) => { clearTimeout(tree.t); tree.t = setTimeout(() => {
    const v = e.target.value;
    if (desk) { const first = hitsOf(fold(v).trim()); pickSel(first && first.size ? [...first][0] : localStorageGet('gp_sel') || M.roots[0].id); }
    history.replaceState(null, '', hf('tree/' + encodeURIComponent(v))); render(); const i = $('#q'); i.focus({ preventScroll: true }); i.setSelectionRange(v.length, v.length); }, 250); };
}
function tree(arg) {
  if (S.isAll()) { AC.cayPage(); return; }
  const q = fold(arg || '').trim();
  const jump0 = arg.startsWith('@') ? arg.slice(1) : '';
  const inlawJump = M.byId.get(jump0)?.data.spouse_of ? jump0 : ''; // dâu / rể: show their spouse's place in the tree
  const jump = inlawJump ? M.byId.get(jump0).data.spouse_of : jump0;
  BT.ensureInfo(S.curFamily()); BT.ensureBranches(S.curFamily());
  if (isDesk()) return treeDesk({ arg, q, jump, inlawJump });
  const chi = S.getPrefs().filters?.chi || '';
  main.innerHTML = `<h1 class="vh">Cây gia phả</h1>${treeHead({ arg, jump, chi })}<div class="tree" id="tr"></div>`;
  if (jump) { let p = M.byId.get(jump); while (p) { open.add(p.id); p = M.byId.get(p.data.parent); } saveOpen(); }
  if (chi) open.add(chi);
  const hits = jump ? new Set([jump]) : hitsOf(q);
  const show = hits ? searchShow(hits) : new Set();
  $('#tr').innerHTML = treeRowsHtml({ show, hits, jump, inlawJump, chi, plain: !chi && !hits, isOpen: (p, depth) => (hits ? true : open.has(p.id) || depth < 2 && !open.has('!' + p.id)), desk: false, sel: '' });
  treeWire({ desk: false, arg, keep: null });
  if (jump) { const el = $(inlawJump ? '#tr .tsp.hit' : '#tr .tn.hit'); el?.scrollIntoView({ block: 'center' }); }
}
main.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tg]'); if (t) { const id = t.dataset.tg; const wasOpen = t.classList.contains('op') || t.getAttribute('aria-expanded') === 'true'; if (wasOpen) { open.delete(id); open.add('!' + id); } else { open.add(id); open.delete('!' + id); } saveOpen(); render(); return; }
  const a = e.target.closest('[data-act]'); if (a) { act(a.dataset.act, a.dataset.id); return; }
  const ce = e.target.closest('[data-ct-edit]'); if (ce) { const p = M.byId.get(ce.dataset.ctEdit); if (p) goForm({ kind: 'sua', p }); return; }
  if (e.target.closest('[data-contact-import-fam]')) { withChunk('contacts', () => CI.openContactImport({ fam: S.curFamily(), done: render })); return; }
  const add = e.target.closest('[data-add]'); if (add) { addFromBar(add.dataset.add); return; }
  const mn = e.target.closest('[data-menu]'); if (mn) { rowMenu(mn.dataset.menu, mn, mn.dataset.menuCtx); }
});

// The toolbar "+" on Tìm, Giỗ and Bản đồ: a new person, prefilled from the page's filters and search (web/js/prefill.js).
// A search that matched no name, alias or place becomes the name; everything stays editable until Lưu / Gửi góp ý.
function addFromBar(kind) {
  const hit = (q) => nameHit(M.all.flatMap((p) => [p.data.name, p.data.alias || '', p.data.place || '']), q);
  if (kind === 'gio') { const q = $('#gq')?.value || ''; const prefill = gioPrefill({ q, qMatched: hit(q) }); return startAdd({ prefill, title: 'Thêm người đã khuất', q: prefill.gio_lunar ? '' : q }); }
  if (kind === 'map') { const q = AM.MF.qRaw || ''; return startAdd({ prefill: listPrefill({ gen: AM.MF.gen, living: AM.MF.living, place: AM.mapSel || '', q, qMatched: hit(q) }), q }); }
  const F = listView.f || {}; const q = $('#q')?.value || '';
  return startAdd({ prefill: listPrefill({ gen: F.gen, living: F.living, q, qMatched: hit(q) }), q });
}
// Every "add new person" entry point (toolbar +, the tree's Thêm người, add relative): step 1 search, then the basic
// form with the duplicate check (web/js/addflow.js). In "Tất cả" the full form still asks for the family first.
// onPicked(id, how): the person used or created (how: 'existing' | 'created'), or null for a suggestion.
function startAdd({ prefill = {}, title = 'Thêm người', q = '', onPicked = openAfterAdd }) {
  if (S.isAll()) return goForm({ kind: 'them', prefill, title });
  const fam = S.curFamily(); const people = M.all; const model = { people: M.ps, byId: M.byId };
  return withChunk('addflow', () => ADDF.addSearch({ fam, people, q, prefill, title, onPicked, model }));
}
function openAfterAdd(id) { location.hash = id ? hf(`person/${id}`) : gopyHref('mine'); }

// ---------- list with row actions ----------
function listView(arg) {
  const q = fold(arg || '').trim();
  const F = listView.f || (listView.f = { gen: '', flag: false, living: false, chi: '', fam: '' });
  // Default set = everyone (people married in too); Chi, Đời, Còn sống and Cần xác minh narrow it.
  const gd = giaDateQuery(arg || ''); // "3/8", "mồng 3 tháng 8": giỗ on that lunar day and month (the giỗ page's gioOf)
  const cq = codeQuery(arg || ''); // "D-3.2.1" or "D-3.2" (see web/js/codes.js)
  const sq = normalizeSid(arg || ''); const sidHits = sq ? M.all.filter((p) => p.data.sid === sq) : []; // stable ID "D7K2-QX3"
  const hitIds = q ? new Set((sidHits.length ? sidHits : cq ? M.all.filter((p) => matchCode(codeOf(M, p.id), cq)) : gd ? M.all.filter((p) => { const g = gioOf(p.data); return g && g.d === gd.d && g.m === gd.m; }) : searchPeople(M.all, arg || '', { all: true })).map((p) => p.id)) : null;
  const rows = M.everyone.filter((p) => (!q || hitIds.has(p.id) || (!gd && fold(p.data.place || '').includes(q)))
    && (!F.gen || String(genOf(M, p)) === F.gen) && (!F.flag || p.data.verify) && (!F.living || !isDead(p.data)) && inChi(M, p, F.chi) && (!F.fam || p.fam === F.fam));
  const gens = [...new Set(M.all.map((p) => genOf(M, p)).filter(Boolean))].sort((a, b) => a - b);
  const branches = branchesOf(M);
  main.innerHTML = `<h1>Tìm</h1>
   ${toolbar({ id: 'q', ph: 'Tìm tên, tên khác, nơi sống, mã', val: arg, active: [F.chi, F.gen, F.living, F.flag, F.fam].filter(Boolean).length, quick: multiFam() ? famSelect('ffam', F.fam) : '', add: addBtn('data-add="list"', 'Thêm người') })}
   ${ltags([F.fam && ['fam', 'Dòng họ: ' + S.familyLabel(F.fam)], F.chi && ['chi', 'Chi ' + (M.byId.get(F.chi)?.data.name || '')], F.gen && ['gen', 'Đời ' + F.gen], F.living && ['living', 'Đang sống'], F.flag && ['flag', 'Cần xác minh']].filter(Boolean))}
   <p class="sub lcount">${rows.length} / ${M.all.length} người</p>
   ${arg && !rows.length ? `<p class="sub lempty">Không thấy “${esc(String(arg).trim())}”. Bấm + để thêm người này.</p>` : ''}
   ${fpanel(`${multiFam() ? `<label>Dòng họ${famSelect('ffamp', F.fam)}</label>` : ''}<label>Chi<select id="fchi"><option value="">Mọi chi</option>${branches.map((b) => `<option value="${b.id}" ${F.chi === b.id ? 'selected' : ''}>Chi ${esc(chiName(b.data.name))}</option>`).join('')}</select></label>
   <label>Đời<select id="fgen"><option value="">Mọi đời</option>${gens.map((g) => `<option ${String(g) === F.gen ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
   <div class="row wrap">${tag('Đang sống', { kind: 'chip', on: F.living, attrs: 'id="fliv"' })}${tag('Cần xác minh', { kind: 'chip', on: F.flag, attrs: 'id="fflag"' })}</div>`)}
   ${isWide() ? `<div class="kpis lk">${[['Tổng số', M.all.length, 'ia'], ['Nam / Nữ', M.all.filter((p) => p.data.sex !== 'f').length + ' / ' + M.all.filter((p) => p.data.sex === 'f').length, 'c2'], ['Có ngày giỗ', M.all.filter((p) => gioOf(p.data)).length, 'c3'], ['Cần xác minh', M.all.filter((p) => p.data.verify).length, 'warn']].map(([l, v, c]) => `<div class="kpi" style="border-top-color:var(--${c})"><span class="sub">${l}</span><b>${v}</b></div>`).join('')}</div>` : ''}
   ${!isWide() ? `<div class="cards">${rows.slice(0, 400).map((p) => { const d = p.data; return personItem({ rank: isLabelOnly(d) ? '' : rank(d), name: nameOf(d), sex: d.sex }, { variant: 'card', href: ph(p, `person/${p.id}`), flag: !!d.verify, badge: famChipIf(p), sub: `${sidHits.length && d.sid ? esc(formatSid(d.sid)) + ' · ' : cq && codeOf(M, p.id) ? esc(codeOf(M, p.id)) + ' · ' : ''}${gd ? `Giỗ ${esc(gioOf(d).label)} ÂL` : `${d.hidden_living && !genOf(M, p) ? '' : `Đời ${genOf(M, p) || '?'}`}${yearsHtmlOf(p) ? ' · ' + yearsHtmlOf(p) : ''}${d.place ? ' · ' + esc(d.place) : ''}`}`, foot: d.verify ? `${tag(`${esc(d.verify)}`, { tone: 'yellow', sm: true })}` : '', action: iconButton({ icon: 'more', label: 'Thao tác', attrs: `data-menu="${p.id}" aria-haspopup="menu"` }) }); }).join('')}</div>` : `<div class="scroll"><table class="tb"><thead><tr><th></th><th>Đời</th><th>Họ tên</th><th>Cha/Mẹ</th><th>Sinh</th><th>Mất</th><th>Giỗ ÂL</th><th>Nơi sống</th><th>Cần xác minh</th><th>Thao tác</th></tr></thead><tbody>
   ${rows.map((p) => { const d = p.data; const par = M.byId.get(d.parent); return `<tr class="${d.verify ? 'flag' : ''}"><td>${sexMark(d.sex)}</td><td class="num">${genOf(M, p) || ''}</td>
   <td><a href="${ph(p, `person/${p.id}`)}"><b>${isLabelOnly(d) ? esc(nameOf(d)) : `${esc(rank(d))} ${esc(d.name)}`}</b></a>${famChipIf(p)}</td><td>${esc(par?.data.name || '')}</td><td class="num">${esc(d.born || '')}${d.born ? '' : estCell(p, 'born')}</td><td class="num">${esc(d.died || '')}${d.died ? '' : estCell(p, 'died')}</td><td class="num">${esc(d.gio_lunar || d.death_lunar || '')}</td><td>${esc(d.place || '')}</td><td>${esc(d.verify || '')}</td>
   <td class="acts">${S.isEditor() ? `${iconButton({ icon: 'pencil', label: 'Sửa', attrs: `data-act="edit" data-id="${p.id}"` })}${iconButton({ icon: 'plus', label: 'Thêm con', attrs: `data-act="child" data-id="${p.id}"` })}` : ''}${iconButton({ icon: 'more', label: 'Thao tác', attrs: `data-menu="${p.id}" aria-haspopup="menu"` })}</td></tr>`; }).join('')}
   </tbody></table></div>`}`;
  $('#q').oninput = (e) => { clearTimeout(listView.t); listView.t = setTimeout(() => { history.replaceState(null, '', hf('list/' + encodeURIComponent(e.target.value))); render(); const i = $('#q'); i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  $('#fchi').onchange = (e) => { F.chi = e.target.value; render(); };
  for (const id of ['#ffam', '#ffamp']) $(id)?.addEventListener('change', (e) => { F.fam = e.target.value; render(); }); $('#fgen').onchange = (e) => { F.gen = e.target.value; render(); };
  $('#fliv').onclick = () => { F.living = !F.living; render(); }; $('#fflag').onclick = () => { F.flag = !F.flag; render(); };
  setUntag((k) => { if (k === '*') Object.assign(F, { chi: '', gen: '', living: false, flag: false, fam: '' }); else F[k] = k === 'living' || k === 'flag' ? false : ''; render(); });
}
// ctx 'prof': the ⋯ on the profile, which leaves out what the page already shows (Xem hồ sơ and the Sửa button). The
// add-relative items come from profRelItems below. List rows keep every item.
// The profile ⋯ adds relatives only where Quan hệ cannot: in a legacy-relations family the Quan hệ card is read-only,
// so Thêm con / anh chị em / cha mẹ go through the same search-first add flow as the list row. In a relation-table family
// Quan hệ already adds them (its "+"), so the menu leaves them out.
function profRelItems(p) {
  return relTable(p.fam || S.curFamily()) ? [] : [['parent', 'Thêm cha / mẹ'], ['child', 'Thêm con'], ['sibling', 'Thêm anh chị em']];
}
// A read-only copy of a tree on another server (F1b): its own tree is read-only and takes no claims or links.
const isCopy = (fam) => !!S.familyMeta(fam)?.read_only;
function rowMenu(id, anchor, ctx = '') {
  const p = M.byId.get(id); const ed = S.isEditor() && !isCopy(p.fam || S.curFamily()); const prof = ctx === 'prof'; // a copy: no edit, link or claim entries
  const items = [...(prof ? [] : [['view', 'Xem hồ sơ']]), ['treeview', 'Xem trên cây'], ...(prof ? [['relpath', RPV.button], ['fan', FANV.button]] : []),...(gioOf(p.data) ? [['ics', 'Thêm vào lịch']] : []), ...(S.isMember() && !S.isAll() ? [['gedcom', 'Xuất nhánh (GEDCOM)']] : []), ...(S.isAdmin() && !S.isAll() && !BT.isBranch(S.curFamily()) ? [['branch', 'Tạo cây cho nhánh này']] : []), ['history', 'Lịch sử sửa'],
    ...(prof && !isCopy(p.fam || S.curFamily()) ? CLM.profileClaimItems(p.data) : []), // Đây là tôi / Tôi là con cháu người này (profile claims, claim.js)
    ...(prof && S.signedIn() && !isCopy(p.fam || S.curFamily()) && CLM.trustedCan(id) ? [['trusted', GOVV.trust_menu]] : []), // G2: Người tin cậy (managers only)
    ...(prof && S.signedIn() && !isCopy(p.fam || S.curFamily()) ? [['watch', WT.isWatched(p.fam || S.curFamily(), id) ? GOVV.watch_off : GOVV.watch_on]] : []), // G1: Theo dõi hồ sơ
    ...(prof && S.signedIn() && !isCopy(p.fam || S.curFamily()) ? [['verify', GOVV.verify_menu]] : []), // G3: Đã xác minh (vote sheet)
    ...(S.signedIn() ? elder.MENU_ITEMS : []),
    ...(ed ? [...(prof ? profRelItems(p) : [['edit', 'Sửa thông tin'], ['parent', 'Thêm cha / mẹ'], ['child', 'Thêm con'], ['spouse', 'Thêm vợ / chồng'], ['sibling', 'Thêm anh chị em']]), ['xlink', 'Liên kết với người ở cây khác'], ['xfed', 'Cùng một người với người ở máy chủ khác'], ['xvar', 'Thêm giá trị từ nguồn khác'], ['flag', 'Đánh dấu cần xác minh'], ['delete', dangerLabel('Gỡ khỏi gia phả…')]]
      : [...(prof ? [] : [['suggest', 'Sửa']]), ['login', 'Đăng nhập để sửa']])];
  popMenu(anchor, items.map(([k, l]) => [l, () => act(k, id), k === 'delete', { 'data-act': k, 'data-id': id, ...(k === 'delete' ? { 'data-danger': '' } : {}) }]), '', { title: `${rank(p.data)} ${p.data.name}` });
}
addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu({ focus: true }); closeSheets(); } });

function act(k, id) {
  const p = M.byId.get(id);
  if (k === 'view') location.hash = hf('person/' + id);
  else if (k === 'treeview') { setChi(''); location.hash = hf('tree/@' + id); }
  else if (k === 'relpath') location.hash = hf(`relpath/${encodeURIComponent(id)}`); // Quan hệ với… (was the Quan hệ card button)
  else if (k === 'fan') location.hash = hf(`quat/${encodeURIComponent(id)}`); // Biểu đồ quạt (fan.js)
  else if (k === 'ics') { const a = document.createElement('a'); a.href = calUrl([id]); a.download = `gio-${id}.ics`; a.click(); }
  else if (k === 'gedcom') withChunk('settings', () => AS.gedBranch(id, p.fam || S.curFamily()));
  else if (k === 'branch') BT.openCreate({ fam: S.curFamily(), personId: id, personName: p.data.name, done: () => renderSoon() });
  else if (k === 'history') historyDialog(id);
  else if (k === 'watch') toggleWatch(p.fam || S.curFamily(), id);
  else if (k === 'trusted') withChunk('govg2', () => GG2.openTrusted(p.fam || S.curFamily(), id, p.data.name)); // G2
  else if (k === 'verify') GG3.openVerify(p.fam || S.curFamily(), id, p.data.name, { onChange: () => {}, onThread: () => document.querySelector('[data-g3-thread]')?.scrollIntoView({ block: 'start' }) }); // G3
  else if (k === 'login') loginDialog();
  else if (k === 'claim_self' || k === 'claim_desc') { if (!S.signedIn()) loginDialog(); else CLM.openPersonClaim(id, k === 'claim_desc' ? 'desc' : 'self', p.data.name, p.fam || S.curFamily()); }
  else if (elder.MENU_ITEMS.some(([x]) => x === k)) elder.personAct(k, id);
  else if (k === 'edit') goForm({ kind: 'sua', p });
  else if (k === 'suggest') goForm({ kind: 'sua', p });
  // a relation-table family: no legacy parent / spouse field on the new person (the server refuses it); the relation sets it
  else if (['child', 'sibling', 'parent', 'spouse'].includes(k) && relTable(p.fam || S.curFamily()))
    addNewRelated(M, id, k, k === 'child' ? { order: (M.kids(id).at(-1)?.data.order ?? p.data.order ?? 0) + 0.5 } : k === 'sibling' ? { order: (p.data.order ?? 0) + 0.5 } : {});
  else if (k === 'child') startAdd({ prefill: { parent: id, gen: (p.data.gen || 0) + 1, order: (M.kids(id).at(-1)?.data.order ?? p.data.order ?? 0) + 0.5 }, title: `Thêm con của ${p.data.name}`,
    onPicked: (pid, how) => { if (pid && how === 'existing') S.edit(pid, { parent: id }); openAfterAdd(pid); } });
  else if (k === 'sibling') startAdd({ prefill: { parent: p.data.parent || '', gen: p.data.gen, order: (p.data.order ?? 0) + 0.5 }, title: `Thêm anh chị em của ${p.data.name}`,
    onPicked: (pid, how) => { if (pid && how === 'existing' && p.data.parent) S.edit(pid, { parent: p.data.parent }); openAfterAdd(pid); } });
  else if (k === 'spouse') goForm({ kind: 'sua', p, only: ['spouse', 'married'], title: `Vợ / chồng của ${p.data.name}` });
  else if (k === 'parent') startAdd({ prefill: { parent: p.data.parent || '', order: p.data.order ?? 0 }, title: `Thêm cha / mẹ của ${p.data.name}`,
    onPicked: (pid) => { if (pid) S.edit(id, { parent: pid }); openAfterAdd(pid); } });
  else if (k === 'xfed') withChunk('fedlinks', () => FD.openProposeSheet({ fam: p.fam || S.curFamily(), personId: id, personName: p.data.name, done: render }));
  else if (k === 'xlink') { const fam = p.fam || S.curFamily(); LK.openSheet({ fam, personId: id, personName: p.data.name, families: S.scopeFams().filter((f) => f !== fam).map((f) => ({ id: f, label: S.familyLabel(f) })), done: render }); }
  else if (k === 'xvar') VR.openAdd({ fam: p.fam || S.curFamily(), personId: id, personName: p.data.name, done: () => { S.sync(); renderSoon(); } });
  else if (k === 'flag') { const why = prompt2('Cần xác minh điều gì?', p.data.verify || '', (v) => S.edit(id, { verify: v })); }
  else if (k === 'delete') withChunk('council', () => CN.openRemoval({ p, fam: famOfP(p), onDone: async () => { await S.sync(); render(); } }));
}

// G1: the profile's watch (signed in). The change makes a notice for the watcher (gov-routes.js), at most one a day.
async function toggleWatch(fam, id) {
  const on = !WT.isWatched(fam, id);
  try { await WT.setWatch(fam, id, on); toast(on ? GOVV.watch_on_done : GOVV.watch_off_done); }
  catch (e) { toast(e.message); }
}

// ---------- person ----------
function person(id) {
  const p = M.byId.get(id); if (!p) { main.innerHTML = '<p>Không tìm thấy người này.</p>'; return; }
  // the address names the open tab (?tab=story): a plain link to the person opens Thông tin, as before the tabs had addresses
  const urlTab = route().qs.get('tab'); PROF.profTab = PTABS.some(([k]) => k === urlTab) ? urlTab : 'info';
  if (PROF.profFor !== id) PROF.profFor = id;
  if (p.data.hidden_living) { main.innerHTML = `<section class="card"><h1 class="keep">${esc(nameOf(p.data))}</h1></section>`; return; } // a living person (visitor view): the label only, no data
  if (S.signedIn()) WT.loadWatches(p.fam || S.curFamily()); // G1: the ⋯ menu's watch entry reads this
  const d = p.data; const sp = d.spouse_of && M.byId.get(d.spouse_of); const ks = sp ? (M.kidsOf2(id).length || M.inlaws(sp.id).length > 1 ? M.kidsOf2(id) : M.kids(sp.id)) : M.kids(id); const br = branchOf(M, sp || p);
  const row = (k, v) => (v ? [k, v] : null); // one fact: [label, value html], or null when empty
  const loc = locate(d);
  const cf = currentFacts(EVD.get(evKey(famOfP(p), id))?.items || [], d); // Nơi sống, Nghề, Tôn giáo: current values (events-life.js)
  const curHtml = (f) => esc(f.value) + (f.year ? ` <span class="sub">(${esc(FORMS_VI.from_year.replace('{v}', f.year))})</span>` : '');
  const plo = { editable: S.isEditor(), placeHref: (x) => hf(`place/${x}`) }; PL.ensure(p.fam || S.curFamily(), id); // place links (shared gazetteer)
  VR.ensure(p.fam || S.curFamily(), id); const vt = (k) => VR.tag(id, k); // "N nguồn khác nhau" (conflicting data)
  // Facts: one card (facts.js). Life basics (Sinh, Mất) sit under "Tóm tắt"; the other groups keep their own labels.
  const bornHint = bornHintShown({ born: d.born, dead: isDead(d), member: S.isMember() }, new Date().getFullYear());
  const groups = [
    { title: 'Sinh', basic: true, rows: [
      row('Sinh', esc(d.birth_cal ? personDateText(d, 'birth') : [d.birth_date || d.born, d.birth_lunar && d.birth_lunar + ' ÂL'].filter(Boolean).join(' · ')) + (bornHint ? ' <span class="sub">(ngày sinh chỉ hiện khi đăng nhập)</span>' : '') + (d.born || d.birth_date ? vt('born') : '')),
      row('Nơi sinh', d.birth_place ? PL.fieldHtml(id, 'birth_place', d.birth_place, plo) + vt('birth_place') : '')] },
    { title: 'Mất', basic: true, rows: [
      row('Mất', d.died || d.death_lunar || d.death_cal ? esc(d.death_cal ? personDateText(d, 'death') : [d.died, d.death_lunar && d.death_lunar + ' ÂL'].filter(Boolean).join(' · ')) + vt('died') : ''),
      row('Giỗ', d.gio_lunar ? clamp2(d.gio_lunar) + ' ÂL' : ''),
      row('An táng', d.burial ? PL.fieldHtml(id, 'burial', d.burial, plo) + vt('burial') : '')] },
    { title: 'Nơi sống & nghề', rows: [
      // the current value from the life events (latest one, with its year), else the old field as it is
      row('Nơi sống', cf.place?.source === 'event' ? curHtml(cf.place) : d.place ? PL.fieldHtml(id, 'place', d.place, { ...plo, extra: loc ? ` · <a href="https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lon}" target="_blank" rel="noopener">Google Maps</a>` : '' }) + vt('place') : ''),
      row('Nghề', cf.job?.source === 'event' ? curHtml(cf.job) : esc(d.job)),
      row('Tôn giáo', cf.religion?.source === 'event' ? curHtml(cf.religion) : esc(d.religion))] },
    { title: 'Ghi chú & nguồn', rows: [row('Ghi chú', esc(d.note)), row('Nguồn', esc(d.source))] }];
  const surnG = SN.surnameGroup(id, d, M, { editor: S.isEditor() }); if (surnG) groups.splice(groups.length - 1, 0, surnG); // Họ qua các thời kỳ, before Ghi chú
  main.innerHTML = `<div class="prof">${d.photo ? `<img src="${esc(d.photo)}" alt="" class="photo">` : ''}<div class="stack s"><div class="row wrap">${sp ? `${tag(`${esc(inLaw(p))}`, { tone: 'purple' })}` : `${tag(`Đời ${d.gen || '?'}`, { tone: 'blue' })}`}${SEX_LABEL[d.sex] ? `<span class="tag gray sxtag">${sexMark(d.sex)}${SEX_LABEL[d.sex]}</span>` : ''}${d.sid ? `<button type="button" class="tag gray pcode" data-copy-code="${esc(formatSid(d.sid))}" title="${esc(SID_HELP)} Bấm để chép." aria-label="Mã người ${esc(formatSid(d.sid))}. Bấm để chép.">${esc(formatSid(d.sid))}</button>` : ''}${br ? `${tag(`Chi ${esc(rank(br.data))} ${esc(br.data.name)}`, { tone: 'gray' })}` : ''}${S.myPersonId() === id ? '<span class="tag green">Đây là bạn</span>' : ''}</div>
   <h1 class="big keep">${esc(rank(d))} ${esc(d.name)}</h1>${d.name_han ? `<div class="nhan nhan-h" lang="zh-Hant">${esc(d.name_han)}</div>` : ''}${vt('name') ? `<div class="var-name">${vt('name')}</div>` : ''}<div class="sub">${esc(sp ? (d.sex === 'm' ? 'chồng ' : 'vợ ') + rank(sp.data).toLowerCase() + ' ' + sp.data.name : relation(M, p))}${d.alias ? ' · ' + esc(d.alias) : ''}</div></div></div>
   ${estHeadHtml(p)}
   <div data-g3-status></div>
   <div class="kpis">${[['Mất', d.died || (d.death_lunar ? d.death_lunar + ' ÂL' : '—'), 'c2'], ['Giỗ (ÂL)', gioTile(d.gio_lunar || d.death_lunar), 'c3'], ['Con', ks.length, 'c5'], ['Cháu chắt', M.desc(sp ? sp.id : id) - ks.length, 'c1']].filter(([, v]) => v && v !== '—').map(([l, v]) => `<div class="kpi"><span class="sub">${l}</span><b>${esc(v)}</b></div>`).join('')}</div>
   <div class="row acts2"><div class="acts2-go">${gioOf(d) ? followBar(p) : ''}<button class="btn sm" data-act="${S.isEditor() ? 'edit' : 'suggest'}" data-id="${id}">${icon('pencil')}Sửa</button></div><button class="ib" data-menu="${id}" data-menu-ctx="prof" aria-label="Thêm thao tác">⋯</button></div>
   <div data-prof-claim></div>
   ${profTabsHtml()}
   ${profBody(p, { groups, id, d })}${PROF.profTab === 'info' ? '<div data-gal-slot></div>' : ''}${PROF.profTab === 'info' ? GG3.threadSectionHtml() : ''}`; // G3: Thảo luận section (gov-g3.js)
  relWire(main, () => M);
  const fam3 = p.fam || S.curFamily(); const toThread = () => main.querySelector('[data-g3-thread]')?.scrollIntoView({ block: 'start' }); // G3: the section sits on Thông tin
  GG3.decorateProfile(main, fam3, id, { onThread: toThread }); // G3: the badge and the lock notices
  GG3.mountThreadTab(main, fam3, id); // G3: Thảo luận (a section of Thông tin)
  const claimSlot = main.querySelector('[data-prof-claim]'); if (claimSlot && !isCopy(S.curFamily())) CLM.decorateProfile(claimSlot, { id, name: d.name }); // managers row, notices (claim.js)
  if (PROF.profTab === 'info') LV.decorateSelf(main, id); // P1d: the own-profile setting, at the end of the Thông tin tab (only when the server says this viewer may change it)
  if (S.isEditor()) SN.bindSurnames(main, id, d, { edit: (pid, fields) => S.edit(pid, fields) });
  main.querySelector('[data-copy-code]')?.addEventListener('click', (e) => { const c = e.currentTarget.dataset.copyCode; (navigator.clipboard?.writeText(c) || Promise.reject()).then(() => toast(`Đã chép mã ${c}`), () => toast(`Mã người: ${c}`)); });
  if (PROF.profTab === 'life' || PROF.profTab === 'story' || PROF.profTab === 'src' || PROF.profTab === 'info') evEnsure(p);
  if (PROF.profTab === 'life') setUntag(ALF.lifeUntag);
  if (PROF.profTab === 'story') setUntag(ALF.storyUntag);
  if (PROF.profTab === 'info') galMount(main, { fam: famOfP(p), pid: id, editor: S.isEditor(), upload: uploadPhoto, render, onProfile: (url) => { const q = M.byId.get(id); if (q) { if (url) q.data.photo = url; else delete q.data.photo; } } });
}

// ---------- life events and stories: data, the Hồ sơ tabs and the timeline (Dòng đời) ----------
// Loaded per person (GET /api/events). Writes go to the server at once (editors) or as suggestions (everyone else).
const EVD = new Map(); const evPending = new Set();
const evKey = (fam, pid) => `${fam}|${pid}`;
const famOfP = (p) => p.fam || 'duong';
const personsOf = (fam) => M.all.filter((x) => (x.fam || 'duong') === fam);
// Live estimates of one family (estimate-graph.js, memoized per model): the same inputs for Dòng đời, the profile, the
// lists, the tree and the Cần bổ sung page. Nothing here is stored.
const FEST = new WeakMap();
function famEst(fam) {
  let per = FEST.get(M); if (!per) { per = new Map(); FEST.set(M, per); }
  if (!per.has(fam)) {
    const dataOf = new Map(personsOf(fam).map((x) => [x.id, x.data]));
    const r = S.relOf(fam); const eventsOf = (id) => (EVD.get(evKey(fam, id))?.items || []);
    const rel = r.source === 'table' ? relAccess(relIndex(r.parent_child, r.couple)) : null;
    per.set(fam, estimateFamilyCached(fam, dataOf, rel || legacyAccess(dataOf), { eventsOf, today: new Date().toISOString().slice(0, 10) }));
  }
  return per.get(fam);
}
// The estimates to show for a person (est-years.js): none for a hidden living person, a conflict or a wide range.
function estOfP(p) { return estItems(p.data, famEst(famOfP(p)).get(p.id)); }
// Attaches the estimate reader to a model, so the tree chart (treechart.js) reads it through M.estOf.
function withEst(m) { m.estOf = estOfP; return m; }
// Years of one row, as HTML: the stored years, then the estimate for a missing year (muted, "ước tính").
function yearsHtmlOf(p) {
  const d = p.data; const it = estOfP(p);
  return [years(d) ? yearsHtml(d) : '', it.length ? estHtml(it, { hasOther: !!(d.died || d.death_date) }) : ''].filter(Boolean).join(' · ');
}
// A table cell for a missing year: the estimate of that kind only (muted), with the basis as its tooltip.
function estCell(p, kind) {
  return estOfP(p).filter((it) => it.kind === kind).map((it) => `<span class="est-yr" title="${esc(basisText(it))}">≈ ${esc(it.range)}</span>`).join('');
}
// The profile header: "≈ 1880–1910 · ước tính", and the basis under "Cách tính ›" (the repo's details pattern, tap to open).
function estHeadHtml(p) {
  const d = p.data; const items = estOfP(p);
  if (!items.length) return '';
  const line = items.map((it) => `<span class="est-item"><span class="est-yr">${esc(estLabel(it, !!(d.died || d.death_date)))} · ${esc(NEEDS_VI.est_label)}</span></span>`).join(' ');
  // closed by default; one short line per basis (the lifespan defaults are not evidence, see est-years.js shownBasis)
  const why = items.flatMap((it) => it.basis).map((b) => `<span class="est-why-line">${esc(b)}</span>`).join('');
  return `<p class="prof-est">${line}</p><details class="est-why"><summary>${esc(NEEDS_VI.est_why)} ›</summary><div class="sub">${why}</div></details>`;
}
// The same as plain text (map rows, pickers, the tree chart label).
function yearsPlainOf(p) {
  const d = p.data; const it = estOfP(p);
  return [years(d), it.length ? estPlain(it, !!(d.died || d.death_date)) : ''].filter(Boolean).join(' · ');
}
const evDirect = (fam) => !modeOf(fam); // editors write at once; others send a suggestion
const evMemberOf = (fam) => isMemberRole(S.roleIn(fam));
const evNameOf = (fam) => { const names = new Map(personsOf(fam).map((x) => [x.id, x.data.name])); return (id) => names.get(id) || ''; };
const evPickList = (fam) => personsOf(fam).map((x) => ({ id: x.id, name: x.data.name, years: years(x.data), data: x.data })); // data: for the fuzzy picker
const storyPickList = (fam, ownerId) => evPickList(fam).filter((x) => x.id !== ownerId); // a story's tagged people (not its owner)
async function evLoad(fam, pid, force = false) {
  const k = evKey(fam, pid); const cur = EVD.get(k);
  if (!force && cur && cur.loaded) return cur;
  let j;
  try {
    const r = await fetch(`/api/events?family=${encodeURIComponent(fam)}&person=${encodeURIComponent(pid)}`, { cache: 'no-store' });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Không tải được sự kiện.');
    S.evCacheSet(fam, pid, j); // kept on the device for offline reading
  } catch (e) {
    // no network: the last online read of this person, when there is one (writes not yet sent are drawn on top)
    if (!(e instanceof TypeError)) throw e;
    const c = await S.evCacheGet(fam, pid);
    if (!c) throw e;
    j = { ...c, cached: true };
  }
  const v = { ...j, loaded: true, at: Date.now() }; EVD.set(k, v); return v;
}
const evInvalidate = (fam, pid) => EVD.delete(evKey(fam, pid));
async function evApi(method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, cache: 'no-store', body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Chưa làm được: ' + r.status);
  return j;
}
const evOpId = () => 'ev-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
// An event create or edit: sent now; when the network fails before the server answers, kept on the device (the outbox)
// with the same op_id, so the retry is applied once. The timeline draws it as "Chưa gửi" until it is on the server.
async function evWriteOrQueue(fam, personId, method, url, body, show) {
  const op_id = evOpId(); const full = { ...body, op_id };
  try { return await evApi(method, url, full); } catch (e) {
    if (!(e instanceof TypeError) || !S.hasOutbox()) throw e;
    await S.queueEv({ op_id, family: fam, person_id: personId, ts: Date.now(), ev: { method, url, body: full }, show });
    return { ok: true, queued: true, op_id };
  }
}
S.hooks.evSynced = (fam, pid) => { evInvalidate(fam, pid); evLoad(fam, pid, true).catch(() => {}).finally(() => { if (route().view === 'person') render(); }); };
// Queued writes of this person as timeline rows: an add is a new card; an edit shows the new values; both say "Chưa gửi".
function withPending(fam, pid, items) {
  let out = items.slice();
  for (const o of S.pendingEvs(fam, pid)) {
    const s = o.show; if (!s || s.kind !== 'event') continue;
    if (s.act === 'add') out.push({ ...s.item, id: 'pend-' + o.op_id, person_id: pid, pending: true });
    else if (s.act === 'edit') { const i = out.findIndex((x) => x.id === s.id); if (i >= 0) out[i] = { ...out[i], ...s.item, pending: true }; }
  }
  return out;
}
// Loads a person's events once per visit (30 s); the page is drawn again when they arrive.
function evEnsure(p) {
  const fam = famOfP(p); const k = evKey(fam, p.id); const cur = EVD.get(k);
  if (evPending.has(k) || (cur && cur.loaded && Date.now() - cur.at < 30000)) return;
  evPending.add(k);
  evLoad(fam, p.id, true).then(() => evPending.delete(k), (e) => { evPending.delete(k); EVD.set(k, { loaded: true, at: Date.now(), error: e.message, items: [], stories: [] }); })
    .finally(() => { if (route().view === 'person' && route().arg === p.id) render(); });
}
// The timeline's entries for one person: stored events + derived family events (when the family switch is on).
function lifeModel(p) {
  const fam = famOfP(p); const ev = EVD.get(evKey(fam, p.id));
  const member = evMemberOf(fam);
  const visible = (d) => canSeeEventsOf(d, { member, familyReadable: true });
  const dataOf = new Map(personsOf(fam).map((x) => [x.id, x.data]));
  const r = S.relOf(fam); const eventsOf = (id) => (EVD.get(evKey(fam, id))?.items || []);
  const rel = r.source === 'table' ? relAccess(relIndex(r.parent_child, r.couple)) : null;
  // One estimate for the whole family (memoized): read for this person only; relatives' undated years give no row.
  const fest = famEst(fam);
  const derived = deriveLifeEvents(p.id, dataOf, { rel, visible, eventsOf });
  // No birth year (or a dead person without a death year): an estimated life window from the evidence. One estimate
  // for the whole family (memoized), read for this person.
  const d0 = p.data; const dead = !!(d0.died || d0.living === 'dead' || d0.gio_lunar || d0.death_lunar || ageAtDeathOf(d0.note));
  const known = birthIso(d0);
  const e0 = fest.get(p.id);
  const deadish = dead || !!(e0 && e0.ruleDead); // deceased by rule: born more than 110 years ago, no death
  const need = !known || (deadish && !d0.died);
  const est = need && e0 && !(e0.bornKnown && e0.diedKnown) && (e0.born || e0.died) ? e0 : null;
  const okEst = est && !est.conflict ? est : null;
  const window = okEst ? { from: known || okEst.from, to: deadish ? (d0.died ? String(okEst.died[0]) : okEst.to) : new Date().toISOString().slice(0, 10) } : null;
  // auto rows Sinh / Mất (ước tính): shown in Dòng đời, never written to born or died
  const estRows = estimatedLifeRows(p.id, est, eventsOf(p.id));
  const hist = historyRows(d0, HISTORY_ALL, { country: S.familyMeta(fam)?.country || 'VN', events: [...eventsOf(p.id), ...derived, ...estRows], window });
  const birth = known || (okEst ? okEst.from : null); // estimated birth: ages read "khoảng N tuổi"
  // with an estimated life, family rows outside it (e.g. a grandchild born after the estimated death) are left out
  const yOf = (r) => Number(String(r.date_from || '').slice(0, 4)) || null;
  const inWin = (r) => !window || r.group === 'self' || !yOf(r) || (yOf(r) >= Number(String(window.from).slice(0, 4)) && yOf(r) <= Number(String(window.to).slice(0, 4)));
  const evm = ev ? { ...ev, items: withPending(fam, p.id, ev.items || []) } : ev;
  return { fam, ev: evm, derived: [...derived.filter(inWin), ...estRows], hist, birth, est, nameOf: evNameOf(fam) };
}

// The profile's open tab, its person, and LIFE: the person whose timeline is on screen ({ p }). One object: app-life.js sets them.
const PROF = { profTab: 'info', profFor: '', LIFE: null };
const PTABS = [['info', 'Thông tin'], ['life', 'Dòng đời'], ['story', STORIES_VI.tab], ['src', 'Tư liệu']]; // Quan hệ sits on Thông tin
function profTabsHtml() {
  return `<nav class="ptabs" role="tablist" aria-label="Hồ sơ">${PTABS.map(([k, l]) => `<button type="button" role="tab" class="ptab${PROF.profTab === k ? ' on' : ''}" data-ptab="${k}" aria-selected="${PROF.profTab === k}">${l}</button>`).join('')}</nav>`;
}
  // The API call for one item: direct (editor) or a suggestion. id is null for a new item.
async function evApiSave({ fam, p, kind, id, item, direct, action, reason = '' }) {
  const act = action || (id ? 'edit' : 'add');
  const q = `?family=${encodeURIComponent(fam)}`;
  const base = kind === 'event' ? '/api/events' : '/api/stories';
  if (direct && act === 'delete') return evApi('POST', `${base}/${id}/delete${q}`, { op_id: evOpId() });
  if (!direct && act === 'delete') { const j = await S.suggest({ family: fam, person_id: p.id, changes: { _ev: { action: 'delete', kind: kind === 'event' ? 'event' : 'story', id } } }); S.addReceipt(j.id, j.receipt); return j; }
  if (direct) {
    if (kind === 'event') {
      const show = { kind, act, id, item };
      if (act === 'add') return evWriteOrQueue(fam, p.id, 'POST', '/api/events' + q, { person_id: p.id, event: item, reason }, show);
      return evWriteOrQueue(fam, p.id, 'PUT', `/api/events/${id}${q}`, { event: item, reason }, show);
    }
    if (act === 'add') return evApi('POST', '/api/stories' + q, { op_id: evOpId(), person_id: p.id, story: item, reason });
    return evApi('PUT', `/api/stories/${id}${q}`, { op_id: evOpId(), story: item, reason });
  }
  const ev = { action: act, kind: kind === 'event' ? 'event' : 'story', item };
  if (act !== 'add') ev.id = id;
  const j = await S.suggest({ family: fam, person_id: p.id, changes: { _ev: ev }, by_name: '', by_contact: '', reason });
  S.addReceipt(j.id, j.receipt);
  return j;
}
// Hồ sơ: one tab's content. The Thông tin tab keeps the facts; Quan hệ keeps the relations.
// Liên hệ: its own group card on the profile. Values when the viewer may see them (members, or the person made them
// public); otherwise, when the server says there are some (has_contact), a sign-in prompt. No card when nothing to show.
function contactCard(d, id, fam) {
  const items = contactList(d);
  const rows = items.map((c) => {
    const t = CTYPE[c.type]; const h = contactHref(c);
    const val = h ? `<a href="${esc(h)}"${/^https?:/.test(h) ? ' target="_blank" rel="noopener"' : ''}>${esc(c.value)}</a>` : esc(c.value);
    return `<dt>${esc(c.type === 'other' && c.label ? c.label : t.label)}</dt><dd>${val}</dd>`;
  }).join('');
  const body = rows ? `<dl class="facts">${rows}</dl>`
    : !d.has_contact ? ''
    : !S.signedIn() ? '<p class="sub">Thông tin liên hệ chỉ hiện cho người trong họ đã đăng nhập.</p><p><button type="button" class="btn sm" data-acct="in">Đăng nhập</button></p>'
    : '<p class="sub">Bạn cần được thêm vào dòng họ để xem liên hệ.</p>';
  const edit = S.isEditor() && id ? `<p><button type="button" class="btn ter sm" data-ct-edit="${esc(id)}">${items.length ? 'Sửa liên hệ' : 'Thêm liên hệ'}</button></p>` : '';
  return body || edit ? section('Liên hệ', `${body}${edit}`, { variant: 'card', label: 'Liên hệ', cls: 'consec sec-card', level: 2 }) : '';
}
function profBody(p, { groups, id, d }) {
  if (PROF.profTab === 'life') return ALF.lifePanelHtml(p);
  if (PROF.profTab === 'story') return ALF.storyTabHtml(p);
  if (PROF.profTab === 'src') return ALF.srcHtml(p);
  PROF.LIFE = { p };
  const facts = factCardHtml(factGroups(groups));
  return `${d.verify ? `<div class="ntc warn"><b>Cần xác minh</b><span class="sub">${esc(d.verify)}</span></div>` : ''}${facts}${codeOf(M, id) ? `<p class="sub">Vị trí trong cây <span class="ppos" title="${esc(CODE_HELP)}">${esc(codeOf(M, id))}</span></p>` : ''}${contactCard(d, id, p.fam || S.curFamily())}`
    + `${(LK.ensure(p.fam || S.curFamily()), '')}${relSection(M, p, { editable: S.isEditor(), treeHref: hf(`tree/@${id}`), treeOf: (x) => hf(`tree/@${x}`), personHref: (x) => hf(`person/${x}`), links: LK.linesHtml(p.fam || S.curFamily(), id, { clan: CL.clanLinkHtml(S.familyName(p.fam || S.curFamily()), 'clan-in', S.familyMeta(p.fam || S.curFamily())?.country) }) + (BT.ensureBranches(p.fam || S.curFamily()), BT.rootLinkHtml(p.fam || S.curFamily(), id)) })}`
    + pedigreeHtml(M, id, { personHref: (x) => hf(`person/${x}`), subOf: (x) => ['Đời ' + (x.data.gen || '?'), yearsHtmlOf(x)].filter(Boolean).join(' · '), clanHtml: [...clanHeadCards(p.fam || S.curFamily()).head].reverse().map((c) => CL.treeCardHtml(c)).join('') });
}
// The open tab is in the address (?tab=…), so a reload or a shared link opens it. Thông tin is the default (no parameter).
function setTabUrl() {
  const qs = new URLSearchParams(route().qs);
  if (PROF.profTab === 'info') qs.delete('tab'); else qs.set('tab', PROF.profTab);
  const q = qs.toString(); const base = location.hash.split('?')[0];
  try { history.replaceState(null, '', location.pathname + location.search + base + (q ? '?' + q : '')); } catch {}
}
// Delegated clicks for the profile tabs, the timeline and the event/story dialogs.
// The profile tabs; the life, story and source tabs' own handlers are in app-life.js (loaded with those tabs).
document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-ptab]');
  if (tab && main.contains(tab)) { PROF.profTab = tab.dataset.ptab; setTabUrl(); render(); return; }
  ALF?.lifeClick(e);
});
document.addEventListener('change', (e) => ALF?.lifeChange(e));
document.addEventListener('click', (e) => ALF?.lifeTlClick(e));
document.addEventListener('input', (e) => ALF?.lifeInput(e));

// ---------- giỗ ----------
// ---------- follow giỗ (device-local) + calendar ----------
const follows = () => S.getPrefs().follows || [];
const setChi = (v) => S.setPrefs({ filters: { ...S.getPrefs().filters, chi: v } });
const isFollow = (id) => follows().includes(id);
function toggleFollow(id) { const f = [...follows()]; const i = f.indexOf(id); if (i < 0) f.push(id); else f.splice(i, 1); S.setPrefs({ follows: f }); render(); }
const calUrl = (ids) => `${location.origin}/lich.ics${ids && ids.length ? '?ids=' + ids.join(',') : ''}`;
function followBar(p) {
  const on = isFollow(p.id);
  return `<button type="button" class="btn ${on ? '' : 'ter'} sm" data-follow="${p.id}" aria-pressed="${on}">${on ? '★ Đang theo dõi' : '☆ Theo dõi'}</button>`;
}
function soonBanner() {
  const f = follows(); if (!f.length) return '';
  const now = new Date(); const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const soon = f.map((id) => M.byId.get(id)).filter(Boolean).map((p) => { const g = gioOf(p.data); const at = g && nextAnniversary(g.d, g.m, now); return at ? { p, g, n: Math.round((at - t0) / 864e5) } : null; })
    .filter((x) => x && x.n <= 7).sort((a, b) => a.n - b.n);
  const rows = soon.map(({ p, g, n }) => `<a class="ntc warn soon" href="${ph(p, `person/${p.id}`)}"><b>Sắp tới · ${n === 0 ? 'Hôm nay' : n === 1 ? 'Ngày mai' : 'Còn ' + n + ' ngày'}: giỗ ${esc(rank(p.data))} ${esc(p.data.name)}</b><span class="sub">${g.label} âm lịch</span></a>`).join('');
  return rows ? `<section class="soon-blk" aria-labelledby="soon-h"><h2 id="soon-h" class="soon-h">${DG.block_title}</h2>${rows}</section>` : '';
}
document.addEventListener('change', (e) => { const t = e.target.closest('[data-gioall]'); if (t && !t.disabled) { e.target.closest('dialog')?.close(); AL.setGioAll(t.dataset.gioall); } });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-follow]'); if (b) { e.preventDefault(); e.stopPropagation(); toggleFollow(b.dataset.follow); } }, true);
// Print / PDF: the tree as a print-only block (app.css .tree-print: A3 landscape, three columns), then the browser's print
// dialog, where "Lưu dưới dạng PDF" makes the file. window.print() blocks until the dialog closes, then the block goes.
// A block built for the print sheet (fan.js): app.css shows only .fan-print while printing, then the block goes.
// A gap in the fan (fan.js): an editor adds the missing parent with the add-parent flow; a viewer sends a góp ý for the
// child, with the request prefilled in its note.
function gapAdd(childId) {
  const p = M.byId.get(childId); if (!p) return;
  if (S.isEditor() && !S.isAll() && !isCopy(p.fam || S.curFamily())) return act('parent', childId);
  goForm({ kind: 'sua', p, note_hint: FANV.gap_request.replace('{name}', p.data.name) });
}
function printSheet(node) { document.body.append(node); try { window.print(); } finally { node.remove(); } }
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

// ---------- review of anonymous suggestions (editors) ----------
// field label (F is defined further down, so look it up at call time)
const FL = (k) => ({ parent: 'Cha/mẹ', order: 'Thứ tự', source: 'Nguồn', _rel: 'Quan hệ' }[k] || F.find((f) => f[0] === k)?.[1] || k);
function sugShow(field, v) {
  if (v === null || v === undefined || v === '') return '(trống)';
  if (field === 'parent' || field === 'other_parent') return M.byId.get(v)?.data.name || String(v);
  const opt = F.find((f) => f[0] === field && f[2]);
  return opt ? (opt[2].find(([x]) => x === String(v))?.[1] ?? String(v)) : String(v);
}
// ---------- Góp ý: ONE route, two tabs (#/<fam>/gop-y?tab=review | mine). Cần duyệt is for reviewers; everyone else sees Của tôi.
// Old addresses (#mine, #review) are sent to their tab by the router.
const gopyHref = (tab, rec = '') => hf(`gop-y?tab=${tab}${rec ? `&r=${encodeURIComponent(rec)}` : ''}`);
document.addEventListener('change', (e) => { const c = e.target.closest?.('#rlist .rv'); if (c) AD.refreshApprove(c); });
document.addEventListener('input', (e) => { const c = e.target.closest?.('#rlist .rv'); if (c) AD.refreshApprove(c); });
main.addEventListener('click', async (e) => {
  const nm = e.target.closest('[data-note-more]');
  if (nm) { nm.parentElement.querySelector('.rv-clamp')?.classList.remove('rv-clamp'); nm.remove(); return; }
  const x = e.target.closest('[data-rvx]');
  if (x && $('#rlist')?.contains(x)) { const card = x.closest('.rv'); const m = card.querySelector('.rv-more'); const open = m.hidden; m.hidden = !open; x.setAttribute('aria-expanded', String(open)); return; }
  const bulk = e.target.closest('[data-rvbulk]');
  if (bulk) {
    const sel = AD.review.sel || (AD.review.sel = { on: false, ids: new Set() }); const a = bulk.dataset.rvbulk;
    if (a === 'on' || a === 'off') { sel.on = a === 'on'; sel.ids.clear(); return AD.paintReview(); }
    const ids = [...sel.ids]; if (!ids.length) return;
    if (a === 'reject') return AD.rejectDialog(ids.join(','));
    bulk.disabled = true; let skipped = 0;
    for (const card of [...$('#rlist').querySelectorAll('.rv')]) {
      const own = card.dataset.ids.split(','); if (!own.some((i) => sel.ids.has(i))) continue;
      try { if (!(await AD.approveIds(card, own))) skipped++; } catch (err) { toast(err.message); skipped++; }
    }
    sel.ids.clear(); sel.on = false; await S.sync(); refreshSugCount(true); await AD.loadReview();
    if (skipped) toast(`${skipped} góp ý cần chọn giá trị: mở từng góp ý để duyệt.`);
    return;
  }
  const b = e.target.closest('[data-rv]'); if (!b) return;
  if (b.dataset.rv === 'reject') return AD.rejectDialog(b.dataset.id);
  b.disabled = true;
  try { if (await AD.approveIds(b.closest('.rv'), b.dataset.id.split(','))) { await S.sync(); refreshSugCount(true); await AD.loadReview(); } else b.disabled = false; }
  catch (err) { alert(err.message); b.disabled = false; }
});
main.addEventListener('change', (e) => {
  const c = e.target.closest?.('[data-rvsel]'); if (!c) return;
  const sel = AD.review.sel; for (const id of c.dataset.rvsel.split(',')) { if (c.checked) sel.ids.add(id); else sel.ids.delete(id); }
  AD.paintReview();
});

// ---------- members & roles (owner + admin) ----------
const ROLE_LBL = { owner: 'Chủ họ', admin: 'Người quản lý', curator: GOVV.role_curator, editor: 'Biên tập viên', member: 'Thành viên', guest: 'Khách' };
const ROLE_TAG = { owner: 'purple', admin: 'blue', curator: 'yellow', editor: 'green', member: 'gray', guest: 'magenta' };
const ROLE_DESC = [['owner', 'Toàn quyền, giao quyền.'], ['admin', 'Sửa trực tiếp, duyệt đóng góp, mời người.'], ['curator', GOVV.role_curator_desc], ['editor', 'Sửa trực tiếp, có lịch sử và hoàn tác.'], ['member', 'Xem thông tin riêng tư. Sửa = đề xuất chờ duyệt.'], ['guest', 'Chỉ xem được hồ sơ công khai. Đề xuất chờ duyệt.']];
const roleTag = (r) => tag(ROLE_LBL[r] || r, { tone: ROLE_TAG[r] || 'gray' });
// Thành viên & quản trị: one hub (#/<fam>/members?tab=…). Each tab draws its page into the hub body; the top bar carries the title.
function hubTabs() {
  return [
    ['thanh-vien', 'Thành viên', canAdminHere(), (b) => AD.members(b)],
    ['bieu-quyet', 'Biểu quyết', S.isMember() && !S.isAll(), (b) => CN.decisionsPage(b, { fam: S.curFamily() })],
    ['hieu-dinh', 'Hiệu đính', S.isMember() && !S.isAll(), (b) => GG2.curatorPage(b, { fam: S.curFamily() })],
    ['nhan-quan-ly', 'Nhận quản lý', S.signedIn(), (b) => CLM.reviewPage(b)],
  ].filter((t) => t[2]);
}
document.addEventListener('input', (e) => {
  if (e.target.id !== 'mq2') return;
  clearTimeout(AD.members.t); AD.members.t = setTimeout(() => { AD.mst.q = e.target.value; AD.paintMembers(); const i = $('#mq2'); i?.focus({ preventScroll: true }); i?.setSelectionRange(i.value.length, i.value.length); }, 150);
});
document.addEventListener('change', (e) => {
  if (e.target.name === 'mrole') { AD.mst.role = e.target.value; e.target.closest('dialog')?.close(); AD.paintMembers(); }
  if (e.target.id === 'mfamp2') { AD.mst.fam = e.target.value; e.target.closest('dialog')?.close(); render(); }
});
main.addEventListener('click', async (e) => {
  if (e.target.closest('#minv')) return popMenu(e.target.closest('#minv'), [['Mời qua email', () => AD.inviteDialog()], ['Tạo liên kết mời', () => AD.inviteLinkDialog()]], '', { title: 'Mời thành viên' });
  if (e.target.closest('#minvrow')) return AD.invitesSheet();
  const mm = e.target.closest('[data-mmenu]');
  if (mm) {
    const m = AD.memberById(mm.dataset.mmenu); if (!m) return;
    const items = [];
    if (m.editor_suggest) items.push([GOVV.sug_editor_item, () => AD.promoteEditor(m)]);
    if (AD.canMenuOf(m)) items.push(['Đổi vai trò', () => AD.roleDialog(m)], dangerItem('Gỡ khỏi họ', () => confirmDanger({ title: `Gỡ ${m.name || m.email} khỏi họ?`, lose: 'Người này không còn đăng nhập được với quyền thành viên.', restore: 'Có thể mời lại sau.', confirm: 'Gỡ khỏi họ', onConfirm: async () => { await S.removeMember(m.id, m.fam); AD.loadMembers(); } })));
    popMenu(mm, items); return;
  }
  const b = e.target.closest('[data-mact]'); if (!b) return;
  const id = b.dataset.id; const fam = b.dataset.fam;
  if (b.dataset.mact === 'reject') return confirmDialog('Từ chối yêu cầu?', 'Người này có thể gửi yêu cầu lại sau.', 'Từ chối', async () => { await S.rejectMember(id, fam); AD.loadMembers(); });
  const m = AD.memberById(id); if (m) AD.approveSheet(m);
});

const acctRow = () => S.signedIn()
  ? calmRow({ attrs: 'data-acct="sheet"', icon: cic('user', 16), title: `Tài khoản trên thiết bị này · ${(S.myAccounts().items || []).length}`, dense: true })
  : calmRow({ attrs: 'data-acct="in"', icon: cic('user', 16), title: 'Đăng nhập để sửa', dense: true });
// Book inside the app shell (header, side nav, bottom nav); print/PDF from its own toolbar prints only the book.
// The version of the family's data the book was loaded with: when a sync brings changes after that, a bar at the top offers a
// reload (the book is not reloaded by itself: a page being read does not jump).
let bookSeen = null;
function bookLink(chi) {
  if (S.isAll()) { famPicker('book', 'Sách gia phả', 'Chọn dòng họ để mở sách.'); return; }
  main.classList.add('wide', 'bookm');
  bookSeen = { fam: S.curFamily(), ver: S.famVersion(S.curFamily()) };
  main.innerHTML = `<iframe class="bookfr" src="/book?inapp=1&family=${encodeURIComponent(S.curFamily())}${chi ? '&chi=' + encodeURIComponent(chi) : ''}" title="Sách gia phả"></iframe>`;
}
// Drawn or removed on every render: the bar shows while the family has changed since the book was loaded.
function bookBar() {
  const fr = main.querySelector('iframe.bookfr'); if (!fr) return;
  const fam = S.curFamily();
  const stale = !!bookSeen && bookSeen.fam === fam && S.famVersion(fam) !== bookSeen.ver;
  const bar = main.querySelector('.bkupd');
  if (stale && !bar) fr.insertAdjacentHTML('beforebegin', '<div class="fbar bkupd" role="status"><span>Có cập nhật —</span> <button type="button" class="btn sm" id="bkreload">Tải lại</button></div>');
  else if (!stale && bar) bar.remove();
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#bkreload')) return;
  const fam = S.curFamily(); bookSeen = { fam, ver: S.famVersion(fam) };
  const fr = main.querySelector('iframe.bookfr'); if (fr) fr.src = fr.src;
  main.querySelector('.bkupd')?.remove();
});
main.addEventListener('click', (e) => {
  const b = e.target.closest('[data-mine-act]');
  if (b) { const s = AD.MINE.rows?.find((x) => String(x.id) === b.dataset.id); if (!s) return; if (b.dataset.mineAct === 'edit') AD.mineEdit(s); else AD.mineWithdraw(s); return; }
  if (e.target.closest('#mrec')) AD.mineRecovery();
});

// ---------- dialogs ----------
const dialog = (html, onSubmit) => sheet(html, onSubmit, { after: () => render() }); // the shared sheet (ui.js)
elder.init({ loginDialog, render });
LK.setOnChange(() => renderSoon());
BT.setOnChange(() => renderSoon());
main.addEventListener('click', (e) => { if (e.target.closest?.('[data-bt-del]')) BT.deleteBranch(S.curFamily(), () => renderSoon()); });
PL.setOnChange(() => renderSoon());
VR.setOnChange(() => renderSoon());
VR.wire(main, { fam: () => { const pp = M.byId.get(route().arg); return pp?.fam || S.curFamily(); }, nameOf: (pid) => M.byId.get(pid)?.data?.name || '', done: () => { S.sync(); renderSoon(); } });
PL.wire(main, { fam: () => { const pp = M.byId.get(route().arg); return pp?.fam || S.curFamily(); }, textOf: (pid, field) => M.byId.get(pid)?.data?.[field] || '', done: () => renderSoon() });
addEventListener('hashchange', () => elder.handleHash());
elder.handleHash();
{ const m = /^#login-error=(.*)$/.exec(location.hash); if (m) { const t = decodeURIComponent(m[1]); history.replaceState(null, '', '#tree'); setTimeout(() => alert(t), 300); } }
function loginDialog() {
  const dl = dialog(`<h2>Đăng nhập để sửa</h2><p class="sub">Xem thì không cần đăng nhập. Mã sửa do người quản lý gia phả cấp.</p>
   <label class="fld">Mã sửa<input name="code" type="password" autocomplete="current-password" required id="code"></label>
   <div class="row end"><button type="button" class="btn gh" data-cancel>Hủy</button><button class="btn">Đăng nhập</button></div>
   <div class="pk-login" hidden><button type="button" class="btn" data-pk-login>Đăng nhập bằng passkey</button><p class="sub">Đăng nhập bằng vân tay / khuôn mặt trên điện thoại, không cần mật khẩu.</p><p class="err" role="alert"></p></div>
   <p><button type="button" class="btn ter" data-elder>Cách khác</button></p>
   <p class="gsep" hidden><a class="btn ter" href="${googleUrl(hashNext())}">Đăng nhập bằng Google</a></p>`, async (f) => { await S.login(f.get('code')); });
  elder.wireLogin(dl);
  fetch('/api/me').then((r) => r.json()).then((j) => { if (j.google) document.querySelectorAll('.gsep').forEach((e) => { e.hidden = false; }); }).catch(() => {});
}
const F = [['name', 'Họ tên'], ['name_han', 'Tên chữ Hán'], ['thu', 'Thứ (2, 3… hoặc Út)'], ['sex', 'Giới tính', [['m', 'Nam'], ['f', 'Nữ']]], ['gen', 'Đời'], ['spouse', 'Vợ / chồng'], ['other_parent', 'Mẹ / cha (vợ hoặc chồng của cha mẹ)'], ['married', 'Năm cưới'],
  ['born', 'Năm sinh'], ['birth_date', 'Ngày sinh (dd/mm/yyyy)'], ['birth_lunar', 'Ngày sinh âm lịch (dd/mm)'], ['died', 'Năm mất'], ['death_lunar', 'Ngày mất (ÂL, ví dụ 2/8)'], ['gio_lunar', 'Ngày giỗ (ÂL, nếu khác ngày mất)'], ['living', 'Tình trạng', [['', 'Chưa rõ'], ['living', 'Đang sống'], ['dead', 'Đã khuất']]],
  ['place', 'Nơi sống'], ['alias', 'Tên khác'], ['title_name', 'Tên húy / tự / hiệu'], ['job', 'Nghề'], ['religion', 'Tôn giáo'], ['burial', 'An táng'], ['photo', 'Ảnh'],
  ['phone', 'Điện thoại'], ['email', 'Email'], ['zalo', 'Zalo'], ['facebook', 'Facebook'], ['address', 'Địa chỉ'], ['contact_public', 'Liên hệ công khai?', [['', 'Không'], ['yes', 'Có']]],
  ['note', 'Ghi chú'], ['verify', 'Cần xác minh'], ['source', 'Nguồn'], ['birth_place', 'Nơi sinh'], ['death_date', 'Ngày mất (dd/mm/yyyy)'],
  ['birth_cal', PDATE_VI.birth_cal], ['birth_text', PDATE_VI.birth_text], ['death_cal', PDATE_VI.death_cal], ['death_text', PDATE_VI.death_text]];
// Resize in the browser (longest side 800 px, JPEG) and upload; the person keeps the returned URL.
async function uploadPhoto(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 800 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const r = await fetch(`/api/photos?family=${encodeURIComponent(S.curFamily())}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: c.toDataURL('image/jpeg', 0.82) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Chưa tải được ảnh.');
  const { PHOTO_PREVIEW } = await import('./events-ui.js'); // the event editors' module (lazy: app-life.js, app-form.js load it)
  PHOTO_PREVIEW.set(j.url, c.toDataURL('image/jpeg', 0.82)); // shown from the device until it is saved with its record
  return j.url;
}
// An event's photo: uploaded now (needs the network) and kept in the form until Lưu.
document.addEventListener('change', async (e) => {
  const inp = e.target.closest?.('[data-evx-photo]'); if (!inp || !inp.files[0]) return;
  const root = inp.closest('[data-evx]'); const msg = root.querySelector('[data-evx-photomsg]'); const list = root.querySelector('[data-phs]');
  if (list.querySelectorAll('[data-ph]').length >= EVENT_PHOTO_MAX) { msg.textContent = `Tối đa ${EVENT_PHOTO_MAX} ảnh.`; inp.value = ''; return; }
  if (!navigator.onLine) { msg.textContent = 'Cần có mạng để tải ảnh.'; inp.value = ''; return; }
  msg.textContent = 'Đang tải ảnh…';
  try { const url = await uploadPhoto(inp.files[0]); const { photoRow, PHOTO_PREVIEW } = await import('./events-ui.js'); list.insertAdjacentHTML('beforeend', photoRow(url, PHOTO_PREVIEW.get(url))); msg.textContent = 'Đã tải ảnh. Bấm Lưu để giữ.'; }
  catch (err) { msg.textContent = err.message; }
  inp.value = '';
});
document.addEventListener('change', async (e) => {
  const inp = e.target.closest?.('[data-photo]'); if (!inp || !inp.files[0]) return;
  const box = inp.closest('.fld'); const msg = $('[data-photomsg]', box);
  if (!navigator.onLine) { msg.textContent = 'Cần có mạng để tải ảnh.'; return; }
  msg.textContent = 'Đang tải ảnh…';
  try {
    const url = await uploadPhoto(inp.files[0]); const { PHOTO_PREVIEW } = await import('./events-ui.js');
    $('input[name=photo]', box).value = url;
    let im = $('.phup img', box); if (!im) { im = document.createElement('img'); im.alt = ''; $('.phup', box).prepend(im); } im.src = PHOTO_PREVIEW.get(url) || url;
    msg.textContent = 'Đã tải ảnh. Bấm Lưu để giữ.';
  } catch (err) { msg.textContent = err.message; }
});
// ---------- accounts on this device: switcher sheet, switch, sign-out ----------
const ACC_COL = ['#6929c4', '#198038', '#0043ce', '#b28600', '#9f1853', '#005d5d'];
const TOP_ROLE = ['owner', 'admin', 'curator', 'editor', 'member'];
const accCol = (i) => ACC_COL[Math.max(0, i) % ACC_COL.length];
const activeAcc = () => (S.myAccounts().items || []).find((x) => x.active) || null;
const accName = () => activeAcc()?.name || S.editorName() || '';
const accWho = (a) => a.email || a.name;
// One line per account: "Chủ họ · Họ Dương — Củ Chi". Several families: "Người quản lý ở 2 dòng họ ›" expands to the list.
function accMemLine(a) { const ms = a.memberships || []; return ms.length ? `${ROLE_LBL[ms[0].role] || ms[0].role} · ${ms[0].family.name}` : 'Chưa tham gia dòng họ nào'; }
function accSummary(ms) { const top = TOP_ROLE.find((r) => ms.some((m) => m.role === r)); return `${ROLE_LBL[top] || ''} ở ${ms.length} dòng họ`; }
function accRowHtml(a, i) {
  const ms = a.memberships || []; const id = a.email ? `data-email="${esc(a.email)}"` : 'data-code="1"';
  return `<div class="acc-row${a.active ? ' on' : ''}">
    <button type="button" class="acc-main" data-switch ${id}${a.active ? ' aria-current="true"' : ''}>
      <span class="av" style="background:${accCol(i)}" aria-hidden="true">${esc(a.initial)}</span>
      <span class="acc-tx"><b>${esc(a.name)}</b>${a.email ? `<span class="sub">${esc(a.email)}</span>` : ''}${ms.length <= 1 ? `<span class="acc-mem">${esc(accMemLine(a))}</span>` : ''}</span>
      ${a.active ? '<span class="acc-on" aria-label="Đang dùng"><svg viewBox="0 0 32 32" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M13 24 4 15l1.4-1.4 7.6 7.6L26.6 7l1.4 1.4z"/></svg></span>' : ''}
    </button>
    ${ms.length >= 2 ? `<button type="button" class="acc-more" aria-expanded="false" data-more>${esc(accSummary(ms))} ›</button>
      <ul class="acc-mems" hidden>${ms.map((m) => `<li>${esc(ROLE_LBL[m.role] || m.role)} · ${esc(m.family.name)}</li>`).join('')}</ul>` : ''}
  </div>`;
}
const googleUrl = (next = '') => '/api/auth/google' + (next ? '?next=' + encodeURIComponent(next) : '');
// Where the app is now, for the return after Google sign-in (plain route text only).
const hashNext = () => { const h = location.hash.slice(1).split('?')[0]; return /^[a-z0-9/_-]{1,80}$/i.test(h) ? h : ''; };
// The account sheet: bottom sheet on a phone, centred from md. One row per account, each with its own families and roles.
function openAccountSheet() {
  document.querySelector('dialog.acct-sh')?.remove();
  const { items = [], max = 5 } = S.myAccounts();
  const act = activeAcc();
  const d = document.createElement('dialog'); d.className = 'acct-sh'; d.setAttribute('aria-labelledby', 'acct-h');
  d.innerHTML = `<div class="acct-box"><div class="acct-grab" aria-hidden="true"></div>
    <div class="csw-hd"><h2 id="acct-h" tabindex="-1" autofocus>Tài khoản</h2><button type="button" class="csw-x" aria-label="Đóng" title="Đóng">${cic('close', 20)}</button></div>
    <div class="acc-list">${[...items.filter((x) => x.active), ...items.filter((x) => !x.active)].map(accRowHtml).join('')}</div>
    ${act?.kind === 'google' ? `<a class="acc-add acc-manage" href="${hf('tai-khoan')}">${cic('user', 20)}<span>Quản lý tài khoản</span><span class="acc-go" aria-hidden="true">›</span></a>` : ''}
    ${items.length < max ? `<a class="acc-add" href="${googleUrl(hashNext())}">${icon('plus')}<span>Thêm tài khoản</span></a>` : `<p class="sub acc-max">Đã có ${max} tài khoản trên thiết bị này. Đăng xuất bớt để thêm.</p>`}
    ${act ? '<button type="button" class="acc-out" data-out="one">Đăng xuất tài khoản này</button>' : ''}
    ${items.length ? '<button type="button" class="acc-out dng" data-danger data-out="all">Đăng xuất tất cả</button>' : ''}</div>`;
  document.body.append(d);
  const close = () => { d.close(); d.remove(); };
  d.querySelector('.csw-x').addEventListener('click', close);
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.addEventListener('click', (e) => {
    if (e.target === d) return close();
    if (e.target.closest('.acc-manage')) { close(); return; } // the link opens the Account page
    const more = e.target.closest('[data-more]');
    if (more) { const ul = more.nextElementSibling; ul.hidden = !ul.hidden; more.setAttribute('aria-expanded', String(!ul.hidden)); return; }
    const sw = e.target.closest('[data-switch]');
    if (sw) {
      const same = act && (sw.dataset.email ? act.email === sw.dataset.email : !act.email);
      if (same) return close();
      switchTo(sw.dataset.email ? { email: sw.dataset.email } : { code: true }); return;
    }
    if (e.target.closest('[data-out="one"]')) { close(); askSignOut(act); return; }
    if (e.target.closest('[data-out="all"]')) { close(); askSignOutAll(); }
  });
  d.showModal();
}
// Switch: the family on screen stays when the new account can see it (the server decides), else its default.
// The page then reloads, so the device data of that account opens.
async function switchTo(which) {
  const cur = S.curFamily();
  try {
    await flushDraft();
    const j = await S.switchAccount(which, cur);
    if (j.family !== cur) location.hash = S.famHash(j.family, 'tree');
    location.reload();
  } catch (e) { alert(e.message); }
}
// Unsent changes and drafts of one account, named in the confirm. They stay on this device for that account.
function pendingWarn(p) {
  const unsent = p.outbox + p.queued;
  if (!unsent && !p.drafts) return '';
  const parts = [unsent ? `${unsent} thay đổi chưa gửi` : '', p.drafts ? `${p.drafts} bản nháp` : ''].filter(Boolean).join(' và ');
  return `Còn ${parts} của tài khoản này trên thiết bị này. Chúng vẫn được giữ lại và sẽ gửi khi tài khoản này đăng nhập lại.`;
}
// Sign out of one account (default: the active one). The others stay signed in.
async function askSignOut(item = activeAcc()) {
  if (!item) return;
  await flushDraft();
  const p = await S.pendingFor(item.key);
  const others = (S.myAccounts().items || []).length - 1;
  confirmModal({ title: 'Đăng xuất khỏi tài khoản này?', body: `${accWho(item)} sẽ không còn đăng nhập trên thiết bị này.${others ? ` ${others} tài khoản khác vẫn đăng nhập.` : ''} Bạn sẽ cần đăng nhập lại để sửa và xem thông tin riêng tư.`,
    warn: pendingWarn(p), ok: 'Đăng xuất', danger: true,
    onOk: async () => { try { await flushDraft(); await S.signOutAccounts(item.email ? { email: item.email } : { code: true }); location.reload(); } catch (e) { alert(e.message); } } });
}
// Sign out of every account on this device; the confirm counts the unsent items of all of them.
async function askSignOutAll() {
  await flushDraft();
  const items = S.myAccounts().items || [];
  const ps = await Promise.all(items.map((a) => S.pendingFor(a.key)));
  const sum = ps.reduce((t, p) => ({ outbox: t.outbox + p.outbox, queued: t.queued + p.queued, drafts: t.drafts + p.drafts }), { outbox: 0, queued: 0, drafts: 0 });
  confirmDanger({ title: 'Đăng xuất tất cả tài khoản?', lose: [`Bạn sẽ đăng xuất khỏi ${items.length} tài khoản trên thiết bị này. Bạn sẽ cần đăng nhập lại để sửa và xem thông tin riêng tư.`, pendingWarn(sum)].filter(Boolean).join(' '), restore: 'Đăng nhập lại bất cứ lúc nào.', confirm: 'Đăng xuất tất cả', onConfirm: async () => { await flushDraft(); await S.signOutAccounts({ all: true }); location.reload(); } });
}
// queued suggestions reach the server on reconnect: say so
S.hooks.queueFlushed = (r) => { if (r.sent) toast(`Đã gửi ${r.sent} góp ý đang chờ`); if (r.refused) toast(`${r.refused} góp ý bị máy chủ từ chối và không được gửi lại`); if (location.hash.includes('tab=mine')) AD?.loadMine(); }; // AD: the Góp ý chunk, loaded with that page

// ---------- edit / suggest / add as a PAGE: #/<family>/sua/<personId> and #/<family>/them ----------
// Entry points call goForm(); the page reads formSt (set just before navigating). After a reload formSt is gone:
// sua still loads the person from the store; them starts blank.
// Sections, in order: Tên · Gia đình · Sinh · Mất · Nơi sống & nghề · Ghi chú & nguồn · Người góp ý.
// Auto values (Đời, Thứ, âm lịch) are recomputed on every change and saved as computed. "Sửa" stores an override,
// "Tự tính" drops it. Pure rules: web/js/formrules.js.
const FP_WIDE = ['note', 'verify', 'source', 'spouse', 'address', 'birth_place', 'burial', 'contact_public'];
const FP_AU = { gen: 'Đời', thu: 'Thứ', birth_lunar: 'Âm lịch', death_lunar: 'Âm lịch' };
const FP_AU_INPUT = { gen: 'Đời (số)', thu: 'Thứ', birth_lunar: 'Âm lịch (ngày/tháng)', death_lunar: 'Âm lịch (ngày/tháng)' };
const FP_SIMPLE = ['name', 'name_han', 'alias', 'title_name', 'place', 'job', 'religion', 'spouse', 'married', 'birth_place', 'photo', 'note', 'verify', 'source', 'contact_public'];
// The form page's state, one object so the lazy form chunk (app-form.js) can set it:
// formSt {kind: 'sua'|'them', p, prefill, title, only, patch, note}; formDirty: unsaved changes on the form page;
// formDraftSaved: a draft of this form is on the device (leaving loses nothing); formHash: hash of the form page (the
// guard compares against it); formNow: the open form (its draft is written at once when the page is left).
const FORM = { formSt: null, formDirty: false, formDraftSaved: false, formHash: null, formNow: null };
// Quan hệ → Tạo người mới (relui.js): the basic form with the relation's prefill; the relation sheet follows the person
setNewPersonHandler((o) => {
  if (S.isAll()) return goForm(o);
  const args = { fam: S.curFamily(), prefill: o.prefill, title: o.title, model: { people: M.ps, byId: M.byId }, onPicked: (id) => { if (id) o.afterSave?.(id); } };
  return withChunk('addflow', () => ADDF.addBasic(args));
});
function goForm(st) {
  FORM.formSt = st; FORM.formDirty = false;
  // In "Tất cả" a form belongs to one family: the person's (or the parent's), else the family picker comes first.
  const fOf = st.kind === 'sua' ? st.p?.fam : (st.prefill?.parent && M.byId.get(st.prefill.parent)?.fam);
  const target = S.isAll() && !fOf ? hf('them') : fOf && S.isAll() ? S.famHash(fOf, st.kind === 'sua' ? `sua/${st.p.id}` : 'them') : hf(st.kind === 'sua' ? `sua/${st.p.id}` : 'them');
  if (location.hash === target) render(); else location.hash = target;
}
// Leaving the form with unsaved changes asks first. Returns true when the render must stop.
function formGuard() {
  if (!FORM.formDirty || !FORM.formHash) return false;
  if (location.hash === FORM.formHash) return true; // same page (a sync re-render): keep what was typed
  if (FORM.formNow) AF.fpDraftSave(FORM.formNow.form, FORM.formNow.st, true); // leaving: the draft is written now, nothing is lost, no prompt
  FORM.formDirty = false; return false;
}
addEventListener('beforeunload', (e) => { if (FORM.formDirty) { e.preventDefault(); e.returnValue = ''; } });
 // A switch or a sign-out writes the open form's pending draft first (a debounced write would be lost or misplaced by the reload).
async function flushDraft() { if (FORM.formNow) await AF.fpDraftSave(FORM.formNow.form, FORM.formNow.st, true).catch(() => {}); }

// Role-based mode of a family: editors change people directly, everyone else sends a suggestion (see can()).
const isMemberRole = (r) => ['owner', 'admin', 'curator', 'editor', 'member'].includes(r);
const modeOf = (f) => !S.can(S.roleIn(f), 'edit');
const draftKeyOf = (f, mode, p, patch) => `${S.familyIdOf(f) || f}|${patch ? 'patch' : mode ? 'suggest' : 'edit'}|${patch ? patch.id : p ? p.id : 'new'}`;
// confirm: the shared confirm (ui.js); the dialog stays open until the action is done, a failure shows in it
// Destructive-style question with a pending OK: the dialog stays open while fn runs and closes when it resolves.
function confirmDialog(t, body, ok, fn) {
  closeConfirms();
  openConfirm({ id: 'cfm', title: t, message: body, confirmLabel: ok, cancelLabel: CFM_CANCEL, danger: true, onConfirm: async () => { await fn(); render(); } });
}
function prompt2(t, v, fn) { dialog(`<h2>${esc(t)}</h2><label class="fld">Nội dung<input name="v" value="${esc(v)}"></label><div class="row end"><button type="button" class="btn gh" data-cancel>Hủy</button><button class="btn">Lưu</button></div>`, (f) => fn(f.get('v'))); }
async function historyDialog(id) {
  const rows = await fetch('/api/history/' + id).then((r) => r.json()).catch(() => []);
  dialog(`<h2>Lịch sử sửa</h2><div class="histlog">${rows.map((r) => `<div class="li"><span class="grow"><b>${esc(r.field)}</b> <span class="sub">${esc(r.by_user || '')} · ${fmtTime(r.at)}</span><span class="sub">${esc(JSON.stringify(r.old_value))} → ${esc(JSON.stringify(r.new_value))}</span>${r.reason ? `<span class="sub">${esc(GOVV.hist_reason)} ${esc(r.reason)}</span>` : ''}</span></div>`).join('') || '<p class="sub">Chưa có (hoặc đang offline).</p>'}</div><div class="row end"><button class="btn">Đóng</button></div>`, () => {});
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.id === 'login') loginDialog();
  if (t.id === 'logout') askSignOut();
  if (t.id === 'cbback') goBack();
});
// Giỗ date typed as lunar day/month: "3/8", "3-8", "3 tháng 8", "mồng 3 tháng 8" (accent-insensitive). null when not a date.
function giaDateQuery(raw) {
  const m = /^(?:mong|mung|ngay)?\s*(\d{1,2})\s*(?:\/|-|thang)\s*(\d{1,2})$/.exec(fold(raw).trim());
  if (!m) return null; const d = +m[1], mo = +m[2];
  return d >= 1 && d <= 30 && mo >= 1 && mo <= 12 ? { d, m: mo } : null;
}
// "/" and Ctrl+K open Tìm with its search field focused (the list view focuses #q after it renders)
let timFocus = false;
function focusTimSearch() { timFocus = true; if (location.hash === hf('list')) render(); else location.hash = hf('list'); }
// The top-bar search button: on Tìm just focus the field (the query stays); anywhere else open Tìm focused.
function openTopSearch() { if (route().view === 'list' && $('#q')) $('#q').focus({ preventScroll: true }); else focusTimSearch(); }
let gKey = 0;
addEventListener('keydown', (e) => {
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]');
  if (typing || e.metaKey || e.altKey) { if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); focusTimSearch(); } return; }
  if (e.key === '/' || (e.ctrlKey && e.key === 'k')) { e.preventDefault(); focusTimSearch(); return; }
  if (e.key === 'g') { gKey = Date.now(); return; }
  if (Date.now() - gKey < 1200) { const to = { c: 'tree', t: 'list', s: 'book', g: 'lich', b: 'map', k: 'stats' }[e.key]; gKey = 0; if (to) location.hash = hf(to); }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('#ics,#share'); if (!b) return;
  const now = new Date(); const list = M.all.map((p) => { const g = gioOf(p.data); const at = g && nextAnniversary(g.d, g.m, now); return at ? { p, g, at } : null; }).filter(Boolean).sort((a, x) => a.at - x.at);
  if (!list.length) return;
  if (b.id === 'ics') {
    const ymd = (t) => `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`;
    const ev = list.map(({ p, g, at }) => `BEGIN:VEVENT\r\nUID:${p.id}-${ymd(at)}@${location.host}\r\nDTSTAMP:${ymd(now)}T000000Z\r\nDTSTART;VALUE=DATE:${ymd(at)}\r\nSUMMARY:Giỗ ${rank(p.data)} ${p.data.name} (${g.label} ÂL)\r\nDESCRIPTION:${location.origin}/#person/${p.id}\r\nBEGIN:VALARM\r\nTRIGGER:-P2D\r\nACTION:DISPLAY\r\nDESCRIPTION:Sắp đến ngày giỗ\r\nEND:VALARM\r\nEND:VEVENT`).join('\r\n');
    download('ngay-gio.ics', icsCalendar(ev), 'text/calendar');
  } else {
    const { p, g, at } = list[0];
    const text = `Giỗ ${rank(p.data)} ${p.data.name}: ${g.label} âm lịch, ${at.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' })}. ${location.origin}/#person/${p.id}`;
    (navigator.share ? navigator.share({ text }) : navigator.clipboard.writeText(text).then(() => { b.textContent = 'Đã chép, dán vào Zalo'; })).catch(() => {});
  }
});
// ---------- desktop tree chart (design D1) ----------
let zoom = null;
// Desktop tree (Sơ đồ and Danh sách, one page): the card on the left (chart or list), the side panel of the selected person.
// Focus rule: the path to the selection, the selection and its children are open; a search draws only its set.
// Scrolls the canvas only as far as needed to show el (one spacing token from the edge). A visible element moves nothing,
// so the tree starts at its left and top edges when the root is selected.
// The selection in view: a tree narrower than the canvas is centered by its svg's auto margins; a wider one scrolls the
// selected card to the middle of the canvas, clamped to the content edges. Vertically the canvas only moves when the card
// is off the top or bottom edge (the tree starts at the top).
function centerInCanvas(cv, el) {
  if (!el) return;
  const m = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sp-4')) || 16;
  if (cv.scrollWidth > cv.clientWidth + 1) {
    const r = el.getBoundingClientRect(), c = cv.getBoundingClientRect();
    const dx = (r.left - c.left + r.width / 2) - (cv.clientLeft + cv.clientWidth / 2); // the card's distance from the middle
    cv.scrollLeft = Math.max(0, Math.min(cv.scrollWidth - cv.clientWidth, cv.scrollLeft + dx));
  }
  const r = el.getBoundingClientRect(), c = cv.getBoundingClientRect();
  if (r.top < c.top + m) cv.scrollTop -= c.top + m - r.top; else if (r.bottom > c.bottom - m) cv.scrollTop += r.bottom - c.bottom + m;
}
// Dòng dõi (tree side panel): the direct line from the root down to p, one row each (root first, p last). hrefOf(q): the
// row's link, or '' for a row that is not a link. A hidden living person shows the privacy label (nameOf), as everywhere.
function lineageList(M, p, hrefOf) {
  return `<ol class="tl">${lineage(M, p).map((q) => {
    const h = hrefOf(q); const name = `<b>${esc(nameOf(q.data))}</b>`;
    return `<li>${h ? `<a href="${esc(h)}">${name}</a>` : name}<span class="sub">Đời ${q.data.gen || '?'}${q.data.place ? ' · ' + esc(q.data.place.split('→').pop().trim()) : ''}</span></li>`;
  }).join('')}</ol>`;
}
function treeDesk({ arg, q, jump, inlawJump }) {
  if (!M.roots.length) { main.innerHTML = '<p class="sub">Đang tải dữ liệu…</p>'; return; }
  const chi = S.getPrefs().filters?.chi || '';
  const mode = localStorageGet('gp_tmode') || 'chart';
  const hits = jump ? new Set([jump]) : hitsOf(q);
  const show = hits ? searchShow(hits) : new Set();
  let root = (chi && M.byId.get(chi)) || M.roots[0];
  let sel = jump || localStorageGet('gp_sel') || root.id; if (!M.byId.get(sel)) sel = root.id;
  if (hits && hits.size && !hits.has(sel)) sel = [...hits][0]; // the first match is the selection
  if (hits && hits.size) root = lineage(M, M.byId.get([...hits][0]))[0] || root;
  const selP = M.byId.get(sel); const keep = new Set(lineage(M, selP).map((p) => p.id));
  const focus = new Set(keep); for (const c of M.kids(sel)) focus.add(c.id);
  const isOpen = hits ? () => true : (p) => open.has(p.id) || (focus.has(p.id) && !open.has('!' + p.id));
  const linked = (LK.ensure(S.curFamily()), LK.linkedIds(S.curFamily()));
  let L = null; let ctx = null; let body;
  if (hits && !hits.size) body = '<p class="sub">Không tìm thấy.</p>';
  else if (mode === 'list') body = `<div class="canvas tlist" id="cv"><div class="tree" id="tr">${treeRowsHtml({ show, hits, jump, inlawJump, chi, plain: !chi && !hits, isOpen, desk: true, sel })}</div></div>`;
  else {
    L = chartLayout(M, root, isOpen, hits ? show : null);
    ctx = !chi && !hits ? chartContext() : null; // as the list: no context rows on a branch tree or a search
    if (zoom == null) zoom = Math.max(0.85, Math.min(1, ((main.clientWidth || innerWidth) - 340 - 16 - 48) / (L.w + 8)));
    body = `<div class="canvas" id="cv"><div class="zwrap"><div class="zbar"><button id="zin" aria-label="Phóng to">+</button><button id="zout" aria-label="Thu nhỏ">−</button><button id="zfit" aria-label="Vừa khung">⤢</button></div></div>${chartSvg(M, L, sel, zoom, linked, ctx)}</div>`;
  }
  const p = selP; const d = p.data;
  main.innerHTML = `<h1 class="vh">Cây gia phả</h1>${treeHead({ arg, jump, chi, desk: true, mode })}
   <div class="tdesk">${body}
   <aside class="tside"><div class="row"><span class="tag blue">Đời ${d.gen || '?'}</span>${S.isEditor() ? `<button class="btn gh sm" data-act="edit" data-id="${p.id}" style="margin-left:auto">Sửa</button>` : ''}</div>
     <h2 class="big">${esc(d.name)}</h2><span class="sub">${esc([rank(d), relation(M, p)].filter(Boolean).join(' · '))}</span>
     <div class="kpis s">${[['Giỗ (ÂL)', gioTile(d.gio_lunar || d.death_lunar), 'c3'], ['Con', M.kids(p.id).length, 'c5'], ['Cháu chắt', M.desc(p.id) - M.kids(p.id).length, 'c1']].filter(([, v]) => v && v !== '—').map(([l, v]) => `<div class="kpi"><span class="sub">${l}</span><b>${esc(v)}</b></div>`).join('')}</div>
     <dl class="facts cd">${[['Sinh', d.born], ['Mất', d.died], [d.sex === 'f' ? 'Chồng' : 'Vợ', d.spouse], ['Giỗ (ÂL)', (d.gio_lunar || d.death_lunar || '').length > 12 ? d.gio_lunar || d.death_lunar : ''], ['Nơi sống', d.place], ['Tên khác', d.alias]].filter((x) => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${clamp2(v)}</dd>`).join('')}</dl>
     <h3>Dòng dõi</h3>${lineageList(M, p, (q) => hf(`tree/@${q.id}`))}
     <a class="btn sm" href="${hf(`person/${p.id}`)}">Mở hồ sơ đầy đủ</a></aside></div>`;
  treeWire({ desk: true, arg, keep });
  const cv = $('#cv'); const svg = cv?.querySelector('svg');
  if (!cv) return;
  if (svg) {
    const setZ = (z) => { zoom = Math.max(0.5, Math.min(1.6, z)); render(); };
    $('#zin').onclick = () => setZ(zoom + 0.15); $('#zout').onclick = () => setZ(zoom - 0.15);
    $('#zfit').onclick = () => setZ(Math.min(1.2, (cv.clientWidth - 24) / (L.w + 8)));
  }
  // keep the selected card or row in view (block and inline start, one spacing token from the edge); the chart pans by drag.
  // No selection on screen: the canvas starts at the top-left (the root).
  if (treeKeep) { cv.scrollLeft = treeKeep.l; cv.scrollTop = treeKeep.t; } // same selection: keep where the reader was
  else centerInCanvas(cv, cv.querySelector('.cbx.sel, .tn.sel'));
  if (svg) {
    let drag = null;
    cv.onpointerdown = (e) => { if (e.target.closest('.cbx,button')) return; drag = { x: e.clientX, y: e.clientY, l: cv.scrollLeft, t: cv.scrollTop }; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = (e) => { if (drag) { cv.scrollLeft = drag.l - (e.clientX - drag.x); cv.scrollTop = drag.t - (e.clientY - drag.y); } };
    cv.onpointerup = () => { drag = null; };
  }
}
main.addEventListener('click', (e) => {
  if (e.target.closest('[data-tg]')) return;
  const g = e.target.closest('.cbx[data-sel], .tn[data-sel]'); if (!g) return;
  e.preventDefault(); pickSel(g.dataset.sel); history.replaceState(null, '', hf('tree')); render();
});
main.addEventListener('keydown', (e) => { const g = e.target.closest?.('.cbx[data-sel]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
addEventListener('resize', () => { clearTimeout(window.__rz); window.__rz = setTimeout(() => route().view === 'tree' && render(), 200); });
addEventListener('hashchange', () => { trailUpdate(); render(); UPD.decide('nav'); });
S.subscribe(() => { const a = document.activeElement; if (a && main.contains(a) && a.tagName === 'INPUT') { M = withEst(build()); chrome(); } else renderSoon(); });
// ---------- app update: a new deploy while the app is open (web/js/update.js) ----------
// Busy (a form with unsaved changes or a dialog open): "Có bản mới · Tải lại". Idle: applied by itself on start, when
// the app comes back, on a manual check, on the next navigation or when the app is hidden (a day at the latest).
let updReg = null, updApplying = false;
function applyUpdate() { // Tải lại: the waiting worker takes over (skip-waiting), then the page reloads
  if (updApplying) return; updApplying = true;
  const w = updReg?.waiting;
  if (w) { w.postMessage({ type: 'skip-waiting' }); setTimeout(() => location.reload(), 3000); } // controllerchange reloads
  else location.reload();
}
const UPD = createUpdater({
  build: BUILD,
  fetchVersion: () => fetch('/api/version', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('version'); return r.json(); }),
  isIdle: () => !FORM.formDirty && !document.querySelector('dialog[open]'),
  applyNow: () => applyUpdate(),
  showNotice: (on) => updateNotice(on, () => applyUpdate()),
  store: { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) },
  now: () => Date.now(),
});
navigator.serviceWorker?.addEventListener('controllerchange', () => { if (updApplying) location.reload(); });
// Checks: at start and when the app comes back to the foreground, at most once a day (UPD.check); the browser's own
// worker check runs with each of them. Going to the background applies a pending update when idle.
function updChecks(reg) {
  const check = (why) => UPD.check(why).then((r) => { if (!r.skipped) return reg.update().catch(() => {}); })
    .then(() => UPD.decide(why));
  check('open');
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check('visible'); else UPD.decide('hide');
  });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').then((reg) => {
  updReg = reg;
  if (reg.waiting && navigator.serviceWorker.controller) UPD.waitingFound();
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) UPD.markPending('detect'); });
  });
  updChecks(reg);
}).catch(() => {});
else UPD.check('open');
document.addEventListener('click', (e) => { if (e.target.closest('#chkupd')) UPD.check('manual').then((r) => { if (r.ok && !r.newer) toast('Đã là bản mới nhất'); else if (!r.ok) toast('Chưa kiểm tra được. Thử lại khi có mạng.'); }); });
// A person page on a cold device fetches that person and their relatives first (store.init focus).
S.init({ focus: () => { const r = route(); return (r.view === 'person' || r.view === 'sua') && r.arg && r.fam !== S.ALL_FAMS ? { fam: r.fam, id: r.arg } : null; } })
  .then(() => { const r = S.lastAccountSync(); if (r?.first && r.matched) toast(`Đã đồng bộ ${r.matched} góp ý`); });

// shell: switcher + nav toggle (W12)
document.addEventListener('click', (e) => {
  if (e.target.closest('#nav a')) document.activeElement?.blur?.();
  if (e.target.closest('#swbtn')) openSwitcher();
  else if (e.target.closest('[data-acct="in"]')) loginDialog();
  else if (e.target.closest('[data-acct="sheet"]')) openAccountSheet();
  else if (e.target.closest('#topsearch')) openTopSearch();
  else if (e.target.closest('#thm')) setTheme(isDark() ? 'light' : 'dark');
  else if (e.target.closest('#sntoggle')) { localStorageSet('gp_rail', railPref() ? '0' : '1'); chrome(); e.target.closest('#sntoggle')?.blur(); }
});

// ---------- search suggestions (W16) ----------
const ac = { box: null, i: -1, hits: [] };
function acDesc(p) {
  const d = p.data;
  return [d.spouse_of ? inLaw(p) : `Đời ${d.gen || '?'}`, d.spouse_of ? (d.sex === 'm' ? 'chồng ' : 'vợ ') + (M.byId.get(d.spouse_of)?.data.name || '') : relation(M, p), years(d), d.place && d.place.split(/[,→]/)[0].trim()].filter(Boolean).join(' · ');
}
function acPick(p) {
  acHide();
  location.hash = hf(route().view === 'tree' ? 'tree/@' + (p.data.spouse_of || p.id) : 'person/' + p.id);
}
function acHide() { if (ac.box) ac.box.hidden = true; ac.i = -1; }
function acShow() {
  const inp = $('#q'); const v = route().view;
  if (!inp || document.activeElement !== inp || !['tree', 'list'].includes(v)) return acHide();
  const q = fold(inp.value).trim();
  if (q.length < 2) return acHide();
  ac.hits = searchPeople(M.all, inp.value, { all: true, limit: 8 });
  if (!ac.hits.length) return acHide(); // no suggestion: no popup; the page's own empty line says it
  if (!ac.box) { ac.box = document.createElement('div'); ac.box.className = 'acbox'; ac.box.setAttribute('role', 'listbox'); ac.box.id = 'acbox'; document.body.append(ac.box);
    ac.box.addEventListener('mousedown', (e) => { const o = e.target.closest('[data-ac]'); if (o) { e.preventDefault(); acPick(M.byId.get(o.dataset.ac)); } }); }
  const r = inp.getBoundingClientRect();
  const w = Math.min(Math.max(r.width, 320), innerWidth - 32); const l = Math.max(16, Math.min(r.left, innerWidth - 16 - w));
  Object.assign(ac.box.style, { left: l + 'px', top: r.bottom + 'px', width: w + 'px' });
  ac.box.innerHTML = ac.hits.map((p, i) => personItem({ rank: isLabelOnly(p.data) ? '' : rank(p.data), name: nameOf(p.data) }, { variant: 'compact', tag: 'div', on: i === ac.i, attrs: `role="option" id="aco${i}" data-ac="${p.id}" aria-selected="${i === ac.i}"`, sub: esc(acDesc(p)) })).join('');
  inp.setAttribute('aria-controls', 'acbox'); inp.setAttribute('aria-expanded', 'true');
  ac.box.hidden = false;
}
document.addEventListener('input', (e) => { if (e.target.id === 'q') { ac.i = -1; acShow(); } });
document.addEventListener('focusin', (e) => { if (e.target.id === 'q') acShow(); });
document.addEventListener('focusout', (e) => { if (e.target.id === 'q') setTimeout(() => { if (document.activeElement?.id !== 'q') acHide(); }, 150); });
document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'q' || !ac.box || ac.box.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = ac.hits.length; if (!n) return; ac.i = (ac.i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; acShow(); }
  else if (e.key === 'Enter' && ac.i >= 0) { e.preventDefault(); acPick(ac.hits[ac.i]); }
  else if (e.key === 'Escape') { acHide(); }
}, true);
// every modal (login, edit, quick search, family switcher) closes on a click outside its box
document.addEventListener('mousedown', (e) => {
  const d = e.target; if (!(d instanceof HTMLDialogElement) || !d.open) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { d.close(); d.remove(); if (d.classList.contains('csw')) $('#swbtn')?.focus(); }
});
// The rail (tablet and up) opens over the page while focus is in it: Esc or a nav item tap gives the focus back to the page.
addEventListener('keydown', (e) => { const a = document.activeElement; if (e.key === 'Escape' && a?.closest?.('#nav')) a.blur(); });
addEventListener('hashchange', acHide); addEventListener('resize', () => acShow());
addEventListener('layoutchange', () => render()); addEventListener('scroll', () => { if (ac.box && !ac.box.hidden) acShow(); }, true);

// Giỗ page search: filter rows in place
document.addEventListener('input', (e) => {
  if (e.target.id !== 'gq') return;
  const q = fold(e.target.value).trim(); let n = 0;
  for (const r of main.querySelectorAll('.gior')) { const hit = (!q || r.dataset.q.includes(q)) && NW.kindHit(r); r.hidden = !hit; if (hit) n++; }
  let em = main.querySelector('#gqnone'); if (!n && !em) main.querySelector('.gior')?.parentElement.insertAdjacentHTML('beforeend', '<p class="sub pad" id="gqnone">Không thấy ngày giỗ nào.</p>'); else if (n && em) em.remove();
});
document.addEventListener('input', (e) => { if (e.target.id === 'fq') AC.cayInput(e.target.value); });

// ---------- one family's settings: #/<family>/cai-dat-dong-ho ----------
const VIS_OPTS = [['public', 'Công khai', 'Ai cũng tìm thấy và xem được.'],
  ['link', 'Ai có đường dẫn', 'Không hiện khi tìm kiếm. Chỉ mở được bằng đường dẫn.'],
  ['private', 'Riêng tư', 'Chỉ thành viên thấy. Người khác không tìm thấy và không mở được.']];
function confirmPrivate(onOk, onCancel) {
  let ok = false;
  const d = dialog(`<h2>Đặt dòng họ thành riêng tư?</h2><p class="sub">Người không phải thành viên sẽ không còn tìm thấy hay mở được dòng họ này. Thành viên vẫn xem như bình thường.</p><div class="row end"><button type="button" class="btn gh" data-cancel>Hủy</button><button class="btn dng">Đặt riêng tư</button></div>`,
    () => { ok = true; return onOk(); });
  d.addEventListener('close', () => { if (!ok) onCancel(); });
}
// Cài đặt dòng họ: one page, four tabs. The open tab is in the address (#/<fam>/cai-dat-dong-ho?tab=…); Thông tin is the default.
const FSET_TABS = [['thong-tin', 'Thông tin'], ['rieng-tu', 'Quyền riêng tư'], ['thanh-vien', 'Thành viên'], ['nang-cao', 'Nâng cao']];
// The address of one tab of a family's settings, for links from elsewhere (the family list's ⋯ menu uses it).
export const famSettingsHref = (ref, tab = 'thong-tin') => S.famHash(ref, `cai-dat-dong-ho?tab=${FSET_TABS.some(([k]) => k === tab) ? tab : 'thong-tin'}`);
// Opening a family you do not follow: a bar offers to follow it. Members follow every family they belong to.
function famBar() {
  const slug = S.curFamily(); const f = S.familyMeta(slug);
  main.querySelector(':scope > .fbar.famfollow')?.remove(); // one bar at most: a kept page (book, map) is not cleared by render, so it is replaced here
  if (!f || f.read_only || S.isFollowing(slug) || NO_FAM.includes(route().view)) return; // a copy (F1b) is already here
  main.insertAdjacentHTML('afterbegin', `<div class="fbar famfollow" role="status"><span>Bạn chưa theo dõi <b>${esc(f.name)}</b>. Theo dõi để dòng họ hiện trong danh sách của bạn.</span><button type="button" class="btn sm" data-fam-follow="${esc(slug)}">Theo dõi</button></div>`);
}
// Family details for the page on screen; a link or private family that cannot be opened shows a plain message.
const famErr = { fam: null, msg: '', priv: false, name: '', join: null };
// The family whose join request was sent from the landing (kept for this page).
const JOIN = { joinSentFam: null }; // the family a join request was just sent to (set by app-members.js too)
const famAsk = new Set();
// The landing of a private tree (guest or non-member): the lock, the family name only, one line of copy, two actions.
// Copy from privacy-copy-vi.js (one place). Đăng nhập returns to this deep link; Xin tham gia opens the join form.
const PG_LOCK = '<svg class="pg-lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
const PG_TAG = '<span class="tag pg-tag"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>Riêng tư</span>';
// The landing of a private tree. One flow: a guest sees one primary button (Đăng nhập, back to this deep link); a signed-in
// non-member sees the join step on the same page; a pending request stays pending on a revisit. Reuses POST /api/join.
function privacyScreen(name, deep) {
  const next = /^[a-z0-9/_-]{1,80}$/i.test(deep) ? deep : '';
  return `<section class="privacy-gate" aria-labelledby="pg-h">${PG_LOCK}<h1 id="pg-h" class="keep">${esc(name)}</h1>${PG_TAG}`
    + '<p class="pg-state"><b>Riêng tư</b> — Gia phả này chỉ thành viên dòng họ xem được.</p>'
    + `<div class="pg-actions"><a class="btn" href="/api/auth/google${next ? '?next=' + encodeURIComponent(next) : ''}">Đăng nhập</a></div></section>`;
}
function joinStep(name, accountName) {
  const needName = !String(accountName || '').trim();
  return `<section class="privacy-gate" aria-labelledby="pg-h">${PG_LOCK}<h1 id="pg-h" class="keep">${esc(name)}</h1>${PG_TAG}`
    + `<form class="pg-join form-stack" id="pg-join"><p class="pg-state">Bạn chưa là thành viên ${esc(name)}. Gửi yêu cầu tham gia?</p>`
    + (needName ? '<label class="fld">Họ<input name="ho" required maxlength="40"></label><label class="fld">Tên<input name="ten" required maxlength="40"></label>' : '')
    + '<label class="fld">Lời nhắn cho ban quản trị<textarea name="note" maxlength="200" rows="3"></textarea></label>'
    + '<p class="err" id="pg-err" hidden></p>'
    + '<div class="pg-actions"><button class="btn" type="submit">Gửi yêu cầu</button><a class="btn gh" href="#/">Bỏ qua</a></div></form></section>';
}
function pendingStep(name) {
  return `<section class="privacy-gate" aria-labelledby="pg-h">${PG_LOCK}<h1 id="pg-h" class="keep">${esc(name)}</h1>${PG_TAG}<p class="pg-state">Đã gửi, chờ ban quản trị duyệt</p></section>`;
}
// The join step's submit: the name comes from the account (or the two fields when the account has none); one request.
function bindJoinStep(fam) {
  const form = main.querySelector('#pg-join'); if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault(); const err = form.querySelector('#pg-err'); err.hidden = true;
    const parts = String(S.myAccount().name || '').trim().split(/\s+/).filter(Boolean);
    const ho = form.ho ? form.ho.value.trim() : (parts[0] || '');
    const ten = form.ten ? form.ten.value.trim() : (parts.slice(1).join(' ') || parts[0] || '');
    if (!ho || !ten) { err.textContent = 'Cần ghi họ và tên.'; err.hidden = false; return; }
    const btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
    try { await S.joinRequest({ first_name: ten, last_name: ho, note: form.note.value.trim().slice(0, 200) }); JOIN.joinSentFam = fam; main.innerHTML = pendingStep(famErr.name || fam); }
    catch (x) { btn.disabled = false; err.textContent = x.message; err.hidden = false; }
  };
}
// The family's details come from the device when it has them; otherwise the page waits for them (the book asks the server itself).
function famGate(view) {
  const fam = S.curFamily();
  // the join form needs no family details, and a non-member of a private tree must reach it from the privacy screen
  if (NO_FAM.includes(view) || view === 'book' || view === 'join' || fam === S.ALL_FAMS) return true;
  if (famErr.fam === fam && famErr.priv) {
    const name = famErr.name || fam;
    if (!S.signedIn()) { main.innerHTML = privacyScreen(name, location.hash.replace(/^#\/?/, '')); return false; }
    if (JOIN.joinSentFam === fam || famErr.join === 'pending') { main.innerHTML = pendingStep(name); return false; }
    main.innerHTML = joinStep(name, S.myAccount().name); bindJoinStep(fam); return false;
  }
  if (famErr.fam === fam) { main.innerHTML = `<h1>Dòng họ</h1><p class="sub">${esc(famErr.msg)}</p><p><a class="btn sm" href="#/${S.ALL_FAMS}/tree">Tìm / lập dòng họ</a></p>`; return false; }
  if (!S.familyMeta(fam) && !famAsk.has(fam)) {
    famAsk.add(fam);
    S.fetchFamily(fam).then(() => render(), (e) => {
      famErr.fam = fam; famErr.priv = e.status === 403;
      if (!famErr.priv) { famErr.msg = 'Không tìm thấy dòng họ này. Kiểm tra lại đường dẫn.'; return render(); }
      // a private tree: the privacy screen (name only), never a blank page or a bare error
      fetch(`/api/families/${encodeURIComponent(fam)}/gate`, { cache: 'no-store' }).then((r) => r.json()).then((g) => { famErr.name = g.name || fam; famErr.join = g.join || null; }, () => { famErr.name = fam; }).finally(() => render());
    });
  }
  if (S.familyMeta(fam) || S.hasData(fam)) return true;
  main.innerHTML = '<div class="skel" role="status" aria-live="polite"><p class="sub">Đang mở dòng họ…</p><span class="skel-l"></span><span class="skel-l w2"></span></div>';
  return false;
}
// Views that read the family's people: until the device has some (or the first pull ends), they draw a loading skeleton.
const DATA_VIEWS = ['tree', 'list', 'lich', 'tin', 'tin-sua', 'verify', 'map', 'stats', 'doi-chi', 'person', 'sua', 'su-kien', 'them', 'export', 'place', 'relpath', 'quat'];
const skeleton = () => { main.innerHTML = '<div class="skel" role="status" aria-live="polite"><p class="sub">Đang tải dữ liệu…</p><span class="skel-l"></span><span class="skel-l w2"></span><span class="skel-l w3"></span></div>'; };
// Delegated follow buttons (follow bar, find page).
document.addEventListener('click', (e) => {
  const fo = e.target.closest('[data-fam-follow]'); const un = e.target.closest('[data-fam-unfollow]');
  if (fo) { S.followFamily(fo.dataset.famFollow); toast('Đã theo dõi'); render(); }
  else if (un) { S.unfollowFamily(un.dataset.famUnfollow); render(); }
});

CLM.init({ render, S, dialog, fieldLabel: (k) => (F.find((x) => x[0] === k) || [])[1] || k }); CLM.wire(); LK.wire({ render }); // a notice's objection button (links.js)
// Lazy chunks (app-*.js) import these back from app.js; see CHUNKS above.
export { $, EVD, F, FAM_VIS_LBL, FL, FORM, FP_AU, FP_AU_INPUT, FP_SIMPLE, FP_WIDE, FSET_TABS, JOIN, M, NAV, PROF, ROLE_DESC, ROLE_LBL, SUG, VIS_OPTS, YM, accCol, acctRow, activeAcc, askSignOut, canAdminHere, chiName, chipOf, chrome, confirmDialog, confirmPrivate, dialog, download, draftKeyOf, evApi, evApiSave, evDirect, evInvalidate, evKey, evLoad, evMemberOf, evNameOf, evOpId, evPending, evPickList, famChipIf, famOfP, famPicker, famRowHtml, famSelect, famsFor, famsHere, fold, followedRecs, follows, goBack, goForm, gopyHref, hf, hubTabs, icon, inLaw, isDark, isFollow, isMemberRole, lifeModel, loginDialog, main, modeOf, multiFam, multiHere, need, openAccountSheet, openDefaultSheet, ph, refreshFams, refreshSugCount, render, roleTag, route, rowHref, setTheme, soonBanner, storyPickList, sugShow, themePref, yearsPlainOf };
