// Lazy chunk of app.js (loaded on first use, see CHUNKS in app.js). Moved as is; it reads the app's shared helpers
// and state from app.js (live bindings).
import * as S from './store.js';
import { PKG_VI } from './package-vi.js';
import { esc } from './model.js';
import { CHEV_SVG, cic, toolbar, addBtn, toast, familyCrest, calmRow, calmAct, popMenu, tag, card } from './ui.js';
import * as SUC from './succession.js';
import * as CL from './clan.js';
import { FOLLOW_VI } from './follow-vi.js';
import { sheet as dsSheet, openSheet as dsOpenSheet, raw } from '../vendor/reika-ds/js/index.js';
import { $, FAM_VIS_LBL, ROLE_LBL, VIS_OPTS, confirmPrivate, main } from './app.js';

// ---------- Cây gia phả for all families: #/tat-ca/tree (the old find page is merged in) ----------
// Search (name, Hán, quê quán) filters both sections. "Dòng họ của bạn": followed or member families, one row each,
// opens the tree. "Khám phá · công khai": public families not followed, the row opens the read-only preview and
// "Theo dõi" follows it. "Xem cả họ X" is the first item of a row's ⋯ menu when that surname has more than one family.
let cayQ = ''; let cayT = null; let cayCounts = new Map(); // families per surname (clan rule), set by each paint
export function cayPage() {
  // a same-route re-render keeps the page (render() leaves it in place): repaint the list when the new data is in
  if ($('#flist') && $('#fq')) return paintCay(cayQ);
  // the shared list toolbar; no filter button on this page (filter: false), the "+" opens the add sheet
  main.innerHTML = `${toolbar({ id: 'fq', ph: 'Tìm họ, chữ Hán, quê quán', val: cayQ, filter: false, add: addBtn('data-addfam', 'Thêm dòng họ') })}
    <div id="flist" class="cay"><p class="sub">Đang tìm…</p></div>`;
  main.querySelector('[data-addfam]').onclick = addFamSheet;
  $('#flist')?.addEventListener('click', (e) => { const b = e.target.closest('[data-fam-menu]'); if (!b) return; e.preventDefault(); const f = S.familyMeta(b.dataset.famMenu); if (f) cayMenu(b, f); });
  paintCay(cayQ);
}
// "+" on the family list: one choice sheet "Thêm dòng họ" (the DS sheet: bottom on phones, centred when wide). Esc and a
// tap outside close it (the DS dialog); a row opens its page, and signed-out users sign in there, as before.
const ADD_FAM_SUB = 'Bắt đầu một gia phả trống cho dòng họ của bạn';
function addFamSheet() {
  document.getElementById('addfam')?.remove();
  const rows = [
    { href: '#lap-gia-pha', title: 'Lập gia phả mới', subtitle: ADD_FAM_SUB },
    { href: `#/${S.ALL_FAMS}/nhap-goi`, title: PKG_VI.nav_import, subtitle: PKG_VI.nav_import_sub },
    { href: `#/${S.ALL_FAMS}/theo-doi`, title: FOLLOW_VI.nav_title, subtitle: FOLLOW_VI.nav_sub },
  ];
  const tpl = document.createElement('template');
  tpl.innerHTML = dsSheet({ id: 'addfam', title: 'Thêm dòng họ', body: raw(rows.map((r) => calmRow({ ...r, dense: true })).join('')) });
  const d = tpl.content.firstElementChild; document.body.append(d);
  d.addEventListener('click', (e) => { if (e.target.closest('a.calm')) d.close('pick'); });
  d.addEventListener('close', () => d.remove(), { once: true });
  dsOpenSheet('addfam');
}
// The ⋯ menu of a row of mine. Admins: the settings tabs (Sửa thông tin, Quyền riêng tư) and the quick "Ai thấy" switch;
// every member: Mở cây; a followed tree that is not mine: Bỏ theo dõi. The row's family is switched by its hash.
function cayMenu(btn, f) {
  const admin = ['owner', 'admin'].includes(f.my_role);
  const items = [['Mở cây', () => { location.hash = S.famHash(f.id, 'tree'); }]];
  // the clan page first: only for a surname with more than one family (the same href the old inline link used)
  const clan = CL.clanHref(f.name, f.country); const surname = CL.familySurname(f.name);
  if (clan && (cayCounts.get(surname) || 0) > 1) items.unshift([`Xem cả họ ${surname}`, () => { location.hash = clan; }]);
  if (admin) {
    items.push(['Sửa thông tin', () => { location.hash = S.famHash(f.id, 'cai-dat-dong-ho?tab=thong-tin'); }]);
    items.push(['Quyền riêng tư', () => { location.hash = S.famHash(f.id, 'cai-dat-dong-ho?tab=rieng-tu'); }]);
    items.push([`Ai thấy: ${FAM_VIS_LBL[f.visibility] || ''}`, () => visSheet(f)]);
  }
  if (!f.my_role && S.isFollowing(f.id)) items.push(['Bỏ theo dõi', () => { S.unfollowFamily(f.id); paintCay(cayQ); }]);
  popMenu(btn, items, '', { title: f.short_name || f.name });
}
// "Ai thấy": the three visibility options as radios; saves at once (as the settings page does), private asks first.
function visSheet(f) {
  document.getElementById('visfam')?.remove();
  const radios = VIS_OPTS.map(([v, l, d]) => `<label class="radio fvis"><input type="radio" name="vis" value="${v}" ${f.visibility === v ? 'checked' : ''}> <span><b>${l}</b><span class="sub">${d}</span></span></label>`).join('');
  const tpl = document.createElement('template');
  tpl.innerHTML = dsSheet({ id: 'visfam', title: 'Ai thấy dòng họ này', body: raw(radios) });
  const d = tpl.content.firstElementChild; document.body.append(d);
  d.addEventListener('close', () => d.remove(), { once: true });
  d.querySelectorAll('input[name=vis]').forEach((r) => { r.onchange = () => {
    const save = async () => {
      try { await S.patchFamily(f.slug, { visibility: r.value }); toast('Đã lưu quyền xem'); }
      catch (x) { toast(x.message || 'Không lưu được.'); }
      d.close('saved'); paintCay(cayQ);
    };
    if (r.value === 'private') confirmPrivate(save, () => { d.querySelector(`input[name=vis][value="${f.visibility}"]`).checked = true; });
    else save();
  }; });
  dsOpenSheet('visfam');
}
// Mine rows: the role and visibility as Carbon tags (non-members: only "Đang theo dõi"), then the people count.
const cayMineSub = (f) => {
  if (!f.my_role) return tag('Đang theo dõi', { sm: true });
  const people = f.people != null ? `${f.people} người` : '';
  return [tag(ROLE_LBL[f.my_role] || f.my_role, { sm: true, tone: 'purple' }), f.visibility ? tag(FAM_VIS_LBL[f.visibility] || '', { sm: true }) : '', people ? `<span>${esc(people)}</span>` : ''].filter(Boolean).join(' ');
};
const cayRow = (f, mine) => {
  const facts = [f.people != null ? `${f.people} người` : '', f.place].filter(Boolean).join(' · ');
  const name = f.short_name || f.name;
  // a row of mine: the ⋯ button (its own hit area, outside the link) before the chevron; the row link still opens the tree
  const action = mine ? calmAct({ icon: cic('more', 20), label: `Tùy chọn ${name}`, attrs: `data-fam-menu="${esc(f.id)}" aria-haspopup="menu"` })
    : `<button type="button" class="btn sm cay-follow" data-fam-follow="${esc(f.id)}" aria-pressed="false">Theo dõi</button>`;
  const row = calmRow({ href: S.famHash(f.id, 'tree'), tile: familyCrest(f, 'md'), title: name, subtitle: mine ? cayMineSub(f) : esc(facts), dense: true,
    action, trailing: mine ? CHEV_SVG : 'chevron' });
  return `<div class="cay-item">${row}</div>`;
};
async function paintCay(q) {
  const box = $('#flist'); if (!box) return;
  try {
    const [items, all] = await Promise.all([S.searchFamilies(q), q ? S.searchFamilies('') : null]);
    if (!$('#flist')) return;
    const counts = new Map();
    for (const f of all || items) { if (!CL.inClan(f.name, f.country)) continue; const k = CL.familySurname(f.name); counts.set(k, (counts.get(k) || 0) + 1); }
    cayCounts = counts; // the ⋯ menu reads the clan rule from the same counts
    const mine = items.filter((f) => f.my_role || S.isFollowing(f.id));
    const disc = items.filter((f) => !mine.includes(f) && f.visibility === 'public');
    let html = '';
    if (mine.length) html += `<h2 class="cay-h">Dòng họ của bạn · ${mine.length}</h2>${card(`${mine.map((f) => cayRow(f, true)).join('')}`, { cls: 'cay-list' })}`;
    if (disc.length) html += `<h2 class="cay-h">Khám phá · công khai</h2>${card(`${disc.map((f) => cayRow(f, false)).join('')}`, { cls: 'cay-list' })}`;
    if (!mine.length && !disc.length) html += `<p class="sub">Không thấy dòng họ nào${q ? ' khớp "' + esc(q) + '"' : ''}.</p>`;
    html += SUC.createCardHtml();
    html += '<p class="sub cay-help">Chạm một dòng để mở cây. Dòng họ chưa theo dõi mở ở chế độ xem trước.</p>';
    $('#flist').innerHTML = html;
  } catch (e) { $('#flist').innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
}
export function cayInput(v) { cayQ = v; clearTimeout(cayT); cayT = setTimeout(() => paintCay(cayQ.trim()), 220); }
