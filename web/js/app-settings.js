// Lazy chunk of app.js (loaded on first use, see CHUNKS in app.js). Moved as is; it reads the app's shared helpers
// and state from app.js (live bindings).
import * as S from './store.js';
import { esc, rank, isDead, branchOf, baseOf, genOf } from './model.js';
import { calmRow, section, card, fsheet, toast, fmtDate, famChip, tag } from './ui.js';
import { BUILD, buildLabel } from './update.js';
import { VI as CSV } from './consistency-vi.js';
import { NEEDS_VI } from './needs-vi.js';
import { SLUG_COPY as SC } from './slug-vi.js';
import { checkSlugForm, slugUrlText } from './slug-core.js';
import * as LV from './living-vis.js';
import { domainCard, wireDomain } from './domain-card.js';
import { dangerButton, dangerZone, confirmDanger } from './danger.js';
import * as CN from './council.js';
import * as NW from './news.js';
import { branchesOf, branchInfo, founderOf } from './branches.js';
import { bareName } from './famlabel.js';
import DG from './digest-vi.js';
import { locate } from './geo.js';
import { emblemField, bindEmblem } from './emblem.js';
import * as SUC from './succession.js';
import { AI_RECIPES } from './ai-recipes.js';
import * as SN from './surnames.js';
import { COUNTRIES, countryName, countryCode } from './countries.js';
import { TEXT_SIZE_VI } from './text-size-vi.js';
import { CAL_VI } from './calendars-vi.js';
import { ALTCAL_KEY, altCalPref } from './calendars.js';
import { GEDCOM_VI } from './gedcom-vi.js';
import { KIN_REGION_KEY, resolveRegion } from './kin/index.js';
import { movedCardHtml, wireMoved } from './moved-notice.js';
import { GOV_VI as GOVV } from './gov-vi.js';
import * as GG3 from './gov-g3.js';
import * as GG2 from './gov-g2.js';
import { mirrorCardHtml, wireMirror } from './mirror-settings.js';
import { $, FSET_TABS, M, NAV, ROLE_DESC, ROLE_LBL, SUG, VIS_OPTS, accCol, acctRow, activeAcc, canAdminHere, confirmPrivate, dialog, famRowHtml, famSettingsHref, followedRecs, hf, hubTabs, icon, loginDialog, main, multiFam, openDefaultSheet, ph, refreshFams, render, roleTag, route, setTheme, themePref } from './app.js';

// ---------- statistics: generation x branch flow, KPIs, places ----------
// The generation x branch counts: the Thống kê summary and its sub-page read the same numbers.
function genBranch(ps) {
  const gens = [...new Set(ps.map((p) => genOf(M, p)).filter(Boolean))].sort((x, y) => x - y);
  const chis = branchesOf(M, M.branchCfg, { all: true });
  const pal = ['c1', 'c2', 'c3', 'c5', 'ia', 'warn'];
  const col = (i) => `var(--${pal[i % pal.length]})`;
  const bi = (p) => { const b = branchOf(M, baseOf(M, p)); const i = b ? chis.indexOf(b) : -1; return i; };
  const rows = gens.map((g) => { const c = new Map(); for (const p of ps.filter((q) => genOf(M, q) === g)) { const i = bi(p); c.set(i, (c.get(i) || 0) + 1); } return { g, c, n: [...c.values()].reduce((s, v) => s + v, 0) }; });
  const max = Math.max(...rows.map((r) => r.n), 1);
  return { gens, chis, col, rows, max };
}
export function stats() {
  const ps = M.all; const { gens, chis } = genBranch(ps);
  const alive = ps.filter((p) => !isDead(p.data)).length;
  const places = new Map(); for (const p of ps) { const l = locate(p.data); if (l && l.key) places.set(l.key, (places.get(l.key) || 0) + 1); }
  const top = [...places].sort((x, y) => y[1] - x[1]).slice(0, 8); const pmax = top[0]?.[1] || 1;
  const kpi = [['Tổng số', ps.length], ['Số đời', gens.length], ['Đang sống hoặc chưa rõ', alive], ['Đã khuất', ps.length - alive], ['Nam / Nữ', ps.filter((p) => p.data.sex !== 'f').length + ' / ' + ps.filter((p) => p.data.sex === 'f').length], ['Có nơi sống', ps.filter((p) => locate(p.data)).length]];
  main.innerHTML = `<h1>Thống kê</h1>
   <div class="kpis">${kpi.map(([l, v]) => `<div class="kpi"><span class="sub">${l}</span><b>${esc(v)}</b></div>`).join('')}</div>
   ${multiFam() ? `<h2>Theo dòng họ</h2>${card(`${S.scopeFams().map((f) => { const fp = ps.filter((p) => p.fam === f); const al = fp.filter((p) => !isDead(p.data)).length; return `<div class="li"><span class="grow">${famChip(S.familyName(f), S.familyHan(f), S.familyMeta(f))}</span><span class="sub">${fp.length} người · ${al} đang sống hoặc chưa rõ · ${fp.length - al} đã khuất</span></div>`; }).join('')}`)}` : ''}
   ${card(`${calmRow({ href: hf('doi-chi'), title: 'Theo đời và chi', subtitle: `${gens.length} đời · ${chis.length} chi`, dense: true })}`)}
   <h2>Nơi sống nhiều nhất</h2>
   <div class="gbars">${top.length ? top.map(([k, n]) => `<div class="gb"><span class="gl wide">${esc(k)}</span><span class="gt"><i style="width:${(n / pmax) * 100}%;background:var(--c-accent)"></i></span><b>${n}</b></div>`).join('') : '<p class="sub">Chưa có nơi sống.</p>'}</div>
   <p class="sub"><a href="${hf(`map`)}">Xem trên bản đồ ›</a></p>`;
}
// Theo đời và chi (sub-page of Thống kê): people per generation, split by chi.
export function statsGenPage() {
  const { chis, col, rows, max } = genBranch(M.all);
  main.innerHTML = `<h1>Theo đời và chi</h1>
   <div class="lgd">${chis.map((c, i) => `<a href="${ph(c, `tree/@${c.id}`)}"><i style="background:${col(i)}"></i>${esc(rank(c.data) + ' ' + c.data.name)} <span class="sub">${M.desc(c.id) + 1}</span></a>`).join('')}</div>
   <div class="gbars">${rows.map((r) => `<div class="gb"><span class="gl">Đời ${r.g}</span><span class="gt">${[...r.c].sort((x, y) => x[0] - y[0]).map(([i, n]) => `<i style="width:${(n / max) * 100}%;background:${i < 0 ? 'var(--c-border-strong)' : col(i)}" title="${i < 0 ? 'Trước khi chia chi' : esc(chis[i].data.name)}: ${n}"></i>`).join('')}</span><b>${r.n}</b></div>`).join('')}</div>`;
}
// 'Cách gọi': the user's region for kinship labels (device-local). Standard by default; Miền Nam gives Southern wording.
const KIN_REGIONS = [['chuan', 'Chuẩn (mặc định)', 'Ông/Bà cụ, ông/bà kỵ, như cách gọi chung trong cả nước.'], ['nam', 'Miền Nam', 'Ông/Bà cố, ông/bà sơ, như cách gọi ở miền Nam.']];
const kinRegionPref = () => { try { return localStorage.getItem(KIN_REGION_KEY) || 'chuan'; } catch { return 'chuan'; } };
const kinRegionLabel = (v) => (KIN_REGIONS.find(([k]) => k === (resolveRegion(v) === 'nam' ? 'nam' : 'chuan')) || KIN_REGIONS[0])[1];
export function kinRegionView() {
  const cur = resolveRegion(kinRegionPref());
  main.innerHTML = `<h1>Cách gọi</h1><p class="sub">Chọn cách gọi họ hàng trên hồ sơ và cây gia phả. Chỉ áp dụng trên máy này.</p>
    ${card(`${KIN_REGIONS.map(([v, l, d]) => `<label class="radio"><input type="radio" name="kreg" value="${v}" ${(v === 'nam' ? 'nam' : 'bac') === cur ? 'checked' : ''}> <span><b>${l}</b><span class="sub">${d}</span></span></label>`).join('')}`)}`;
  main.querySelectorAll('input[name=kreg]').forEach((r) => {
    r.onchange = () => { try { localStorage.setItem(KIN_REGION_KEY, r.value); } catch { /* private window: not kept */ } toast('Đã lưu cách gọi'); render(); };
  });
}
// Giỗ reminder e-mail (N1): the opt-in toggle, saved on the account (user_prefs). Needs a Google sign-in.
async function digestToggle() {
  const box = $('#dgt'); const note = $('#dgs'); if (!box) return;
  try {
    const r = await fetch('/api/me/digest', { cache: 'no-store' });
    if (r.status === 401) { note.textContent = DG.toggle_need_login; return; }
    if (!r.ok) throw new Error(String(r.status));
    box.checked = !!(await r.json()).enabled; box.disabled = false;
  } catch { note.textContent = DG.toggle_need_login; return; }
  box.onchange = async () => {
    box.disabled = true;
    try {
      const r = await fetch('/api/me/digest', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: box.checked }) });
      if (!r.ok) throw new Error(String(r.status));
      note.textContent = DG.toggle_saved;
    } catch { box.checked = !box.checked; note.textContent = DG.toggle_need_login; }
    box.disabled = false;
  };
}
// Cỡ chữ (per device): 'normal' or 'large' / 'xlarge' as html[data-text]; tokens.css maps it to --text-scale. index.html sets it before first paint.
const TEXT_KEY = 'gp_text';
const TEXT_SIZES = [['normal', TEXT_SIZE_VI.normal], ['large', TEXT_SIZE_VI.large], ['xlarge', TEXT_SIZE_VI.xlarge]];
const textPref = () => { try { const v = localStorage.getItem(TEXT_KEY); return v === 'large' || v === 'xlarge' ? v : 'normal'; } catch { return 'normal'; } };
function setText(v) {
  try { localStorage.setItem(TEXT_KEY, v); } catch { /* private window: not kept, this page still scales */ }
  if (v === 'normal') delete document.documentElement.dataset.text; else document.documentElement.dataset.text = v;
}
// Lịch phụ (per device): the calendar shown under an exact date in the event editor (calendars.js altCalPref).
const ALTCAL_OPTS = [['', CAL_VI.opt_vn], ['cn-lunar', CAL_VI.opt_cn], ['japanese', CAL_VI.opt_jp], ['hebrew', CAL_VI.opt_he], ['islamic-umalqura', CAL_VI.opt_is], ['none', CAL_VI.opt_none]];
function setAltCal(v) {
  try { localStorage.setItem(ALTCAL_KEY, v); } catch { /* private window: not kept */ }
  toast(CAL_VI.toast_saved); render();
}
export function settings() {
  const t = themePref();
  const x = textPref();
  const alt = altCalPref();
  main.innerHTML = `<h1>Cài đặt</h1>${section('Giao diện', `${[['', 'Theo hệ thống'], ['light', 'Sáng'], ['dark', 'Tối']].map(([v, l]) => `<label class="radio"><input type="radio" name="thm" value="${v}" ${t === v ? 'checked' : ''}> ${l}</label>`).join('')}`, { variant: 'card' })}`;
  main.insertAdjacentHTML('beforeend', `${section(TEXT_SIZE_VI.label, `${TEXT_SIZES.map(([v, l]) => `<label class="radio"><input type="radio" name="txt" value="${v}" ${x === v ? 'checked' : ''}> ${l}</label>`).join('')}`, { variant: 'card' })}`);
  main.insertAdjacentHTML('beforeend', `${section(CAL_VI.alt_label, `<p class="sub">${CAL_VI.alt_help}</p>${ALTCAL_OPTS.map(([v, l]) => `<label class="radio"><input type="radio" name="altcal" value="${v}" ${alt === v ? 'checked' : ''}> ${l}</label>`).join('')}`, { variant: 'card' })}`);
  main.insertAdjacentHTML('beforeend', `${section('Dòng họ', `
    ${followedRecs().map((f) => famRowHtml(f, S.famHash(f.id, 'cai-dat-dong-ho'))).join('')}
    <a class="famr add" href="#/${S.ALL_FAMS}/tree"><span class="famr-tx"><span class="famr-nm">＋ Tìm / lập dòng họ</span></span></a>`, { variant: 'card', cls: 'fam-sec' })}`);
  main.insertAdjacentHTML('beforeend', `${section('Cách gọi', calmRow({ href: hf('cach-goi'), title: 'Cách gọi', subtitle: kinRegionLabel(kinRegionPref()), dense: true }), { variant: 'card' })}`);
  main.insertAdjacentHTML('beforeend', `${section('Nhắc giỗ', `<label class="radio"><input type="checkbox" id="dgt" disabled> ${DG.toggle_label}</label><p class="sub">${DG.toggle_hint}</p><p class="sub" id="dgs" aria-live="polite"></p>`, { variant: 'card' })}`);
  main.insertAdjacentHTML('beforeend', `${section('Tài khoản', acctRow(), { variant: 'card' })}`);
  digestToggle();
  main.insertAdjacentHTML('beforeend', `${section(GOVV.med_title, GG3.mediatorHtml(), { variant: 'card' })}`); // G3: mediator opt-in
  GG3.wireMediator(main);
  main.querySelectorAll('input[name=thm]').forEach((r) => { r.onchange = () => setTheme(r.value); });
  main.querySelectorAll('input[name=txt]').forEach((r) => { r.onchange = () => setText(r.value); });
  main.querySelectorAll('input[name=altcal]').forEach((r) => { r.onchange = () => setAltCal(r.value); });
  refreshFams();
  aiSection();
}
// Ứng dụng AI đã kết nối: signed out, a line on what it is and a sign-in button; signed in, the apps (revoke with a confirm),
// a "Kết nối ứng dụng AI" row that opens the connect sheet, and AI requests waiting for an admin.
const AI_ROLE = { admin: 'người quản lý', editor: 'biên tập', member: 'thành viên' };
const aiTitle = (r) => { const t = AI_ACT(r.payload, r.action); return t.charAt(0).toUpperCase() + t.slice(1); };
const AI_ACT = (p, a) => ({ invite_member: `mời ${p.email} làm ${AI_ROLE[p.role] || p.role}`, change_role: `đổi ${p.name} thành ${AI_ROLE[p.role] || p.role}`, remove_member: `gỡ ${p.name}` })[a] || a;
async function aiSection() {
  const host = document.createElement('div'); host.className = 'cd ai-sec';
  main.append(host);
  const draw = async () => {
    const [c, q] = await Promise.all([fetch('/api/ai/connections', { cache: 'no-store' }), fetch('/api/ai/requests', { cache: 'no-store' })]);
    if (c.status === 401) {
      host.innerHTML = '<h3>Ứng dụng AI đã kết nối</h3><p class="sub">Cho phép Claude, ChatGPT… đọc/ghi gia phả của bạn, theo quyền của bạn.</p>'
        + '<button type="button" class="btn" data-login>Đăng nhập</button>';
      host.querySelector('[data-login]').onclick = () => loginDialog(); // the app's sign-in; Google returns to this page
      return;
    }
    if (!c.ok) { host.remove(); return; } // the section is optional: no list, no card
    const cj = await c.json(); const qj = q.ok ? await q.json().catch(() => ({})) : {};
    if (!Array.isArray(cj.items)) { host.remove(); return; }
    const reqItems = Array.isArray(qj.items) ? qj.items : [];
    const conn = cj.items.length ? cj.items.map((i) => `<div class="calm dense ai-row" data-id="${i.id}"><span class="calm-t"><b class="calm-n">${esc(i.client_name)}</b><span class="calm-s">${esc(i.family.name)}${i.last_used_at ? ' · dùng ' + fmtDate(i.last_used_at) : ''}</span></span>
      ${dangerButton('Gỡ kết nối', 'data-revoke', { size: 'sm' })}</div>`).join('') : '<p class="sub">Chưa có ứng dụng AI nào.</p>';
    const connect = `<button type="button" class="calm dense ai-connect" data-connect><span class="calm-t"><b class="calm-n">Kết nối ứng dụng AI</b><span class="calm-s">Claude, ChatGPT: lấy địa chỉ để dán vào ứng dụng</span></span></button>`;
    // Each request is a calm row; tapping it opens a sheet with the two decisions (one primary action).
    const reqs = reqItems.map((r) => `<button type="button" class="calm dense ai-req" data-req="${r.id}"><span class="calm-t"><b class="calm-n">${esc(aiTitle(r))}</b><span class="calm-s">${esc(r.client_name)} · ${esc(r.family.name)}</span></span></button>`).join('');
    host.innerHTML = `<h3>Ứng dụng AI đã kết nối</h3>${conn}${connect}${reqs ? '<h3>Yêu cầu từ AI</h3>' + reqs : ''}`;
    host.querySelector('[data-connect]').onclick = () => connectSheet();
    host.querySelectorAll('[data-revoke]').forEach((b) => b.onclick = () => {
      const id = b.closest('[data-id]').dataset.id;
      confirmDanger({ title: 'Gỡ kết nối này?', lose: 'Ứng dụng AI sẽ không truy cập được gia phả nữa.', restore: 'Có thể kết nối lại sau.', confirm: 'Gỡ kết nối',
        onConfirm: async () => { const r = await fetch(`/api/ai/connections/${id}/revoke`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); if (!r.ok) throw new Error('Không gỡ được. Thử lại sau.'); draw(); } });
    });
    host.querySelectorAll('[data-req]').forEach((btn) => btn.onclick = () => {
      const r = reqItems.find((x) => String(x.id) === btn.dataset.req);
      if (!r) return;
      const d = document.createElement('dialog'); d.className = 'dlg cfm ai-sheet';
      d.innerHTML = `<div class="cfm-body"><h2>${esc(aiTitle(r))}</h2>
        <p class="sub">${esc(r.client_name)} · ${esc(r.family.name)}</p>
        <div class="row end cfm-acts"><button type="button" class="btn gh" data-no>Không</button><button type="button" class="btn" data-yes>Duyệt</button></div></div>`;
      document.body.append(d);
      d.addEventListener('close', () => d.remove());
      d.querySelector('[data-no]').onclick = async () => { await fetch(`/api/ai/requests/${r.id}/reject`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); d.close(); draw(); };
      d.querySelector('[data-yes]').onclick = async () => { const res = await fetch(`/api/ai/requests/${r.id}/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); d.close(); if (!res.ok) toast((await res.json()).error || 'Không duyệt được.'); draw(); };
      d.showModal();
    });
  };
  await draw();
}
// The connect sheet: the MCP address (same origin as this page) to paste into the AI app, and short steps for each.
function connectSheet() {
  const url = `${location.origin}/mcp`;
  const d = document.createElement('dialog'); d.className = 'dlg cfm ai-sheet';
  d.innerHTML = `<div class="cfm-body"><h2>Kết nối ứng dụng AI</h2>
    <p class="sub">Sao chép địa chỉ này. Lần đầu, ứng dụng AI sẽ mở trang để bạn đăng nhập và cho phép.</p>
    <div class="ai-url"><code>${esc(url)}</code><button type="button" class="btn sm" data-copy>Chép</button></div>
    <h3>Claude</h3>
    <ol class="ai-steps"><li>Mở Settings → Connectors.</li><li>Chọn Add custom connector.</li><li>Dán địa chỉ trên rồi nhấn Add.</li></ol>
    <h3>ChatGPT</h3>
    <ol class="ai-steps"><li>Mở Plugins, chọn dấu + rồi Add custom MCP server.</li><li>Dán địa chỉ trên vào ô Connection, chọn xác thực OAuth nếu được hỏi.</li><li>Xác nhận cảnh báo, chọn Create as a plugin, đăng nhập và cho phép.</li></ol>
    <h3>Gợi ý câu lệnh</h3>
    <p class="sub">Dán câu lệnh vào Claude hoặc ChatGPT sau khi đã kết nối. Sửa phần trong [ngoặc] trước khi gửi.</p>
    ${AI_RECIPES.map((r, i) => `<div class="ai-rec"><b class="ai-rec-t">${esc(r.title)}</b><p class="ai-rec-p">${esc(r.prompt)}</p><button type="button" class="btn sm" data-recipe="${i}">Chép</button></div>`).join('')}
    <div class="row end cfm-acts"><button type="button" class="btn gh" data-close>Đóng</button></div></div>`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.querySelector('[data-close]').onclick = () => d.close();
  d.querySelector('[data-copy]').onclick = () => {
    (navigator.clipboard?.writeText(url) || Promise.reject()).then(() => toast('Đã chép địa chỉ.'), () => toast(`Địa chỉ: ${url}`));
  };
  d.querySelectorAll('[data-recipe]').forEach((b) => b.onclick = () => {
    const text = AI_RECIPES[Number(b.dataset.recipe)].prompt;
    (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast('Đã chép câu lệnh.'), () => toast('Không sao chép được. Chọn và sao chép bằng tay.'));
  });
  d.showModal();
}
const famRowsHtml = (rows) => rows.map(([k, v]) => `<div class="famr-kv"><span class="sub">${esc(k)}</span><span>${esc(v || '—')}</span></div>`).join('');
// Chi và thủy tổ (clan step 1): everything is worked out from the tree (web/js/branches.js); the admin only overrides.
// Shown: computed values with a "Tự động" tag and the reason. One "Sửa tay" switch reveals the overrides + "Về tự động".
const clanDefault = (f) => [bareName(f.name), f.origin_place || f.place].filter(Boolean).join(' · ');
const branchLabel = (p) => `Chi ${rank(p.data)} ${p.data.name}`;
const autoTag = (auto) => tag(auto ? 'Tự động' : 'Sửa tay', { tone: auto ? 'blue' : 'gray', sm: true });
function clanOrderRows(list, arrows) {
  return list.map((p, i) => `<li class="clan-row" data-bid="${esc(p.id)}"><span class="clan-n">${i + 1}. ${esc(branchLabel(p))}</span>${arrows
    ? `<span class="clan-acts"><button type="button" class="btn gh sm" data-up aria-label="Đưa ${esc(p.data.name)} lên"${i ? '' : ' disabled'}>↑</button><button type="button" class="btn gh sm" data-dn aria-label="Đưa ${esc(p.data.name)} xuống"${i < list.length - 1 ? '' : ' disabled'}>↓</button></span>` : ''}</li>`).join('') || '<li class="sub">Dòng chưa chia nhánh.</li>';
}
// the computed view for a settings object (saved or being edited)
function clanView(f, c) {
  const fo = founderOf(M, c, f.id); const bi = branchInfo(M, c, f.id, { all: true });
  const kv = (k, v, tag, why) => `<div class="famr-kv"><span class="sub">${esc(k)}</span><span>${esc(v || '—')} ${tag || ''}${why ? `<span class="sub clan-why">${esc(why)}</span>` : ''}</span></div>`;
  return kv('Tên ngắn', c.short_name || clanDefault(f), autoTag(!c.short_name), c.short_name ? '' : 'tên họ và quê gốc')
    + kv('Thủy tổ', fo.person ? `Đời ${fo.person.data.gen ?? '?'} · ${rank(fo.person.data)} ${fo.person.data.name}` : '', fo.person ? autoTag(fo.auto) : '', fo.person && fo.auto ? fo.reason : '')
    + kv('Chi', bi.founders.length ? `${bi.founders.length} chi · đời ${bi.gen ?? '?'}` : '', autoTag(bi.auto), bi.reason)
    + `<h4 class="clan-h">Thứ tự chi ${autoTag(!c.branch_order)}<span class="sub">${c.branch_order ? '' : 'Thứ, ngày sinh, tên'}</span></h4>`;
}
function clanCard(f, admin) {
  const c = { short_name: f.short_name, founder_person_id: f.founder_person_id, branch_gen: f.branch_gen, branch_order: f.branch_order };
  const list = branchInfo(M, c, f.id, { all: true }).founders;
  const manualOn = !!(f.short_name || f.founder_person_id || f.branch_gen || f.branch_order);
  const view = `<div id="clan-view">${clanView(f, c)}</div><ol class="clan-list" id="clan-order">${clanOrderRows(list, admin && manualOn)}</ol>`;
  if (!admin) return section('Chi và thủy tổ', `${view}${famRowsHtml([['Quê gốc', f.origin_place], ['Quốc gia', f.country ? countryName(f.country) : '']])}`, { variant: 'card', attrs: 'id="clan"' });
  const people = M.ps.filter((p) => !p.fam || p.fam === f.id).filter((p) => !p.data.parent || !M.byId.get(p.data.parent) || (p.data.gen || 99) <= 3)
    .sort((x, y) => (x.data.gen || 99) - (y.data.gen || 99) || String(x.data.name).localeCompare(String(y.data.name), 'vi'));
  return section('Chi và thủy tổ', `
    <div id="fclan" class="form-stack">
      ${view}
      <label class="fld">Quê gốc<input name="origin_place" value="${esc(f.origin_place || '')}" maxlength="120"></label>
      <label class="fld">Quốc gia<input name="country" list="qg-list" value="${esc(f.country ? countryName(f.country) : '')}" placeholder="Gõ để tìm, ví dụ Việt Nam" autocomplete="off"></label>
      <datalist id="qg-list">${COUNTRIES.map(([, n]) => `<option value="${esc(n)}">`).join('')}</datalist>
      <label class="swt"><input type="checkbox" name="manual"${manualOn ? ' checked' : ''}> <span>Sửa tay <span class="sub">(chỉ khi tự động chưa đúng)</span></span></label>
      <fieldset id="clan-man" class="form-stack"${manualOn ? '' : ' hidden'}>
        <label class="fld">Tên ngắn<input name="short_name" value="${esc(f.short_name || '')}" maxlength="60" placeholder="${esc(clanDefault(f))}"></label>
        <label class="fld">Thủy tổ<select name="founder_person_id"><option value="">Tự động</option>${people.map((p) => `<option value="${esc(p.id)}"${p.id === f.founder_person_id ? ' selected' : ''}>Đời ${esc(p.data.gen || '?')} · ${esc(rank(p.data))} ${esc(p.data.name)}</option>`).join('')}</select></label>
        <label class="fld">Đời của chi<input name="branch_gen" type="number" inputmode="numeric" min="1" max="30" value="${esc(f.branch_gen || '')}" placeholder="Tự động"></label>
        <p class="sub">Thứ tự chi: dùng ↑ ↓ trong danh sách trên.</p>
        <div class="row"><button type="button" class="btn ter sm" id="clan-auto">Về tự động</button></div>
      </fieldset>
    </div>`, { variant: 'card', attrs: 'id="clan"' });
}
// The Chi card (a div inside the Thông tin tab, which saves every card at once). Returns { save } for that tab.
function bindClan(f, slug) {
  const form = $('#fclan'); if (!form) return null;
  const fld = (n) => form.querySelector(`[name="${n}"]`);
  let manual = Array.isArray(f.branch_order) ? [...f.branch_order] : null;
  const on = () => fld('manual').checked;
  const cfg = () => (on() ? { short_name: fld('short_name').value.trim() || null, founder_person_id: fld('founder_person_id').value || null, branch_gen: Number(fld('branch_gen').value) || null, branch_order: manual }
    : { short_name: null, founder_person_id: null, branch_gen: null, branch_order: null });
  const draw = () => {
    const c = cfg(); const ff = { ...f, origin_place: fld('origin_place').value.trim() || null };
    $('#clan-view').innerHTML = clanView(ff, c);
    $('#clan-order').innerHTML = clanOrderRows(branchInfo(M, c, f.id, { all: true }).founders, on());
    $('#clan-man').hidden = !on();
  };
  fld('manual').onchange = draw;
  for (const n of ['short_name', 'founder_person_id', 'origin_place']) fld(n).oninput = draw;
  fld('branch_gen').oninput = () => { manual = null; draw(); };
  $('#clan-order').onclick = (e) => {
    const b = e.target.closest('[data-up],[data-dn]'); if (!b) return;
    const ids = [...form.querySelectorAll('#clan-order [data-bid]')].map((x) => x.dataset.bid);
    const i = ids.indexOf(b.closest('[data-bid]').dataset.bid); const j = b.hasAttribute('data-up') ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]]; manual = ids; draw();
    form.querySelector(`[data-bid="${CSS.escape(ids[j])}"] ${b.hasAttribute('data-up') ? '[data-up]' : '[data-dn]'}`)?.focus();
  };
  $('#clan-auto').onclick = () => { manual = null; fld('short_name').value = ''; fld('founder_person_id').value = ''; fld('branch_gen').value = ''; fld('manual').checked = false; draw(); };
  return { save: async () => {
    const qg = countryCode(fld('country').value); if (qg === null) throw new Error('Chọn quốc gia trong danh sách (hoặc để trống).');
    await S.patchFamily(slug, { ...cfg(), origin_place: fld('origin_place').value, country: qg });
  } };
}
// Thông tin tab: ONE Lưu for the tab, in the shared sticky bar (.fp-bar, as on the edit pages). It saves each changed card
// (Thông tin, Chi, Họ gốc) with its own request, then one toast. The bar shows only while a card differs from what was drawn;
// Hủy redraws the tab, which drops the unsaved edits.
function bindInfoTab(f, slug, clan) {
  const box = $('#fset-info'); const btn = $('#fset-save'); const errBox = $('#fset-err'); const bar = $('#fset-bar'); if (!box || !btn) return;
  const origin = $('#origin-form');
  const q = (root, n) => root.querySelector(`[name="${n}"]`);
  const cards = [
    { el: $('#finfo'), save: async () => {
      const name = q($('#finfo'), 'name').value;
      if (!name.trim()) throw new Error('Nhập tên dòng họ.');
      await S.patchFamily(slug, { name, han: q($('#finfo'), 'han').value, place: q($('#finfo'), 'place').value });
    } },
    { el: $('#fclan'), save: clan?.save },
    { el: origin, save: async () => {
      await S.patchFamily(slug, { origin_surname: q(origin, 'origin_surname').value, origin_surname_han: q(origin, 'origin_surname_han').value, origin_year: q(origin, 'origin_year').value, origin_reason: q(origin, 'origin_reason').value, origin_visibility: origin.querySelector('[name="origin_visibility"]:checked')?.value ?? null });
    } },
  ].filter((c) => c.el && c.save);
  const sig = (el) => JSON.stringify([...el.querySelectorAll('input, select, [data-bid]')].map((x) => (x.dataset.bid !== undefined && !x.matches('input, select') ? 'b:' + x.dataset.bid
    : x.type === 'checkbox' || x.type === 'radio' ? x.checked : x.value)));
  const base = new Map(cards.map((c) => [c, sig(c.el)]));
  const changed = () => cards.filter((c) => sig(c.el) !== base.get(c));
  const refresh = () => { bar.hidden = !changed().length; };
  box.addEventListener('input', refresh); box.addEventListener('change', refresh);
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('#fslug') && e.target.matches('input:not([type=checkbox]):not([type=radio])') && !bar.hidden) { e.preventDefault(); btn.click(); } });
  $('#fset-cancel').onclick = () => render();
  btn.onclick = async () => {
    errBox.textContent = ''; btn.disabled = true;
    try { for (const c of changed()) await c.save(); toast('Đã lưu'); render(); }
    catch (x) { errBox.textContent = x.message; btn.disabled = false; refresh(); }
  };
}
// The custom URL field (Cài đặt dòng họ › Thông tin): the copy is in slug-vi.js, the rules in slug-core.js. The server says how
// many changes are left (and the wait); with none left, or within the wait, the field is read-only with the reason.
function slugFieldHtml(f) {
  return `<form id="fslug" class="form-stack">
    <label class="fld">${SC.label}<input name="slug" value="${esc(f.slug)}" maxlength="40" autocomplete="off" spellcheck="false" aria-describedby="fslug-h fslug-err"></label>
    <p class="sub" id="fslug-h">${SC.help}</p>
    <p class="sub" id="fslug-url">${esc(slugUrlText(location.host, f.slug))}</p>
    <p class="sub" id="fslug-left" hidden></p>
    <p class="err" id="fslug-err" hidden></p>
    <div class="row end"><button class="btn" id="fslug-go" disabled>Lưu đường dẫn</button></div></form>`;
}
// Live checks while the custom URL is typed: the form rules at once, then "taken" from the server (debounced; a late answer
// for an older text is dropped). Saving asks first in a confirm sheet, where the new URL is typed again.
function bindSlug(f, slug) {
  const form = $('#fslug'); if (!form) return;
  const inp = form.elements.slug; const err = $('#fslug-err'); const go = $('#fslug-go'); const shown = $('#fslug-url'); const left = $('#fslug-left');
  let seq = 0; let timer = 0; let ok = false; let allowance = null;
  const say = (msg) => { err.hidden = !msg; err.textContent = msg || ''; };
  const setOk = (v) => { ok = v; go.disabled = !v; };
  const showAllowance = (a) => {
    allowance = a;
    left.hidden = false;
    left.textContent = a.left > 0 ? SC.left(a.left) : SC.noneLeft;
    if (a.blocked && !a.free) { say(a.blocked); inp.readOnly = true; setOk(false); }
    else if (a.left === 0 && !a.free) { inp.readOnly = true; setOk(false); }
  };
  const fetchCheck = async (v) => {
    const r = await fetch(`/api/families/${encodeURIComponent(slug)}/slug-check?slug=${encodeURIComponent(v)}`, { cache: 'no-store' });
    return { ok: r.ok, j: await r.json().catch(() => ({})) };
  };
  // The current URL: the server answers with how many changes are left.
  fetchCheck(slug).then(({ ok: good, j }) => { if (good && j.allowance) showAllowance(j.allowance); }, () => {});
  const check = () => {
    const v = inp.value; shown.textContent = slugUrlText(location.host, v || slug);
    clearTimeout(timer); const my = ++seq;
    if (inp.readOnly) return;
    if (v === slug) { say(''); setOk(false); return; }
    const local = checkSlugForm(v);
    if (!local.ok) { say(local.error); setOk(false); return; }
    say(''); setOk(false);
    timer = setTimeout(async () => {
      try {
        const { ok: good, j } = await fetchCheck(v);
        if (my !== seq) return; // a newer text is being checked
        if (!good) { say(j.error || 'Không kiểm tra được đường dẫn.'); return; }
        if (j.allowance) allowance = j.allowance;
        if (!j.ok) { say(j.error); setOk(false); return; }
        if (allowance && allowance.blocked && !allowance.free) { say(allowance.blocked); setOk(false); return; }
        say(''); setOk(true);
      } catch { if (my === seq) say('Không kiểm tra được đường dẫn. Thử lại sau.'); }
    }, 300);
  };
  inp.addEventListener('input', check);
  form.onsubmit = (e) => {
    e.preventDefault(); if (!ok) return;
    const next = inp.value;
    const d = dialog(`<h2>${SC.confirmTitle}</h2><p class="sub">${esc(SC.confirmWarn(allowance ? allowance.left : 0))}</p>
      <p class="sub">${esc(slugUrlText(location.host, next))}</p>
      <label class="fld">${SC.retype}<input name="confirm" autocomplete="off" spellcheck="false" maxlength="40"></label>
      <p class="err" hidden></p>
      <div class="row end"><button type="button" class="btn ter" data-cancel>Hủy</button><button class="btn danger" id="fslug-yes" disabled>Đổi đường dẫn</button></div>`, async (fd, dlg) => {
      if (fd.get('confirm') !== next) { const x = dlg.querySelector('.err'); x.hidden = false; x.textContent = SC.errRetype; return KEEP; }
      try {
        await S.patchFamily(slug, { slug: next, slug_confirm: next });
        toast(SC.saved);
        location.replace(famSettingsHref(next, 'thong-tin'));
      } catch (x) { const e2 = dlg.querySelector('.err'); e2.hidden = false; e2.textContent = x.message; return KEEP; }
    });
    const typed = d.querySelector('input[name=confirm]'); const yes = d.querySelector('#fslug-yes');
    typed.addEventListener('input', () => { yes.disabled = typed.value !== next; });
    typed.focus();
  };
}
export function famSettings() {
  const slug = S.curFamily(); const f = S.familyMeta(slug);
  if (!f) { main.innerHTML = '<h1>Cài đặt dòng họ</h1><p class="sub">Đang mở dòng họ…</p>'; return; }
  const admin = S.isAdmin(); const own = S.isOwner(); const mem = S.isMember(); const following = S.isFollowing(f.id);
  const disabled = admin ? '' : ' disabled';
  const defRec = followedRecs().find((x) => x.id === S.defaultFamily());
  const defLabel = defRec ? defRec.name : S.defaultFamily() === S.ALL_FAMS ? 'Tất cả dòng họ' : 'Họ Dương';
  const urlTab = route().qs.get('tab'); const tab = FSET_TABS.some(([k]) => k === urlTab) ? urlTab : 'thong-tin';
  // Dữ liệu: GEDCOM export for members, import for owners and admins (same rows, same sheet).
  const gxCard = (mem || admin) ? section('Dữ liệu', `
      ${mem ? calmRow({ attrs: 'id="gx-export"', title: GEDCOM_VI.export_title, subtitle: GEDCOM_VI.export_sub, dense: true, trailing: 'none' }) : ''}
      ${mem ? calmRow({ attrs: 'id="gx-export-551"', title: GEDCOM_VI.export_551_title, subtitle: GEDCOM_VI.export_551_sub, dense: true, trailing: 'none' }) : ''}
      ${calmRow({ href: '/book?family=' + encodeURIComponent(S.curFamily()), title: 'Sách gia phả', subtitle: 'Xem, in, và tùy chỉnh các mục của sách', dense: true, trailing: 'none' })}
      ${admin ? calmRow({ attrs: 'id="gx-import"', title: 'Nhập GEDCOM', subtitle: 'Xem trước rồi mới nhập', dense: true, trailing: 'none' }) : ''}`, { variant: 'card', attrs: 'id="gx"' }) : '';
  const panels = {
    'thong-tin': `<div id="fset-info">${section('Thông tin', `
      ${admin ? `<div id="finfo" class="form-stack"><label class="fld">Tên dòng họ<input name="name" value="${esc(f.name)}" required maxlength="80"></label>
        <label class="fld">Chữ Hán<input name="han" value="${esc(f.han || '')}" maxlength="20"></label>
        <label class="fld">Quê quán<input name="place" value="${esc(f.place || '')}" maxlength="120"></label>
        </div>`
        : `${famRowsHtml([['Tên', f.name], ['Chữ Hán', f.han], ['Quê quán', f.place]])}<p class="sub">Chỉ Chủ họ và Người quản lý sửa được.</p>`}
    `, { variant: 'card' })}
    ${admin ? section('Đường dẫn', slugFieldHtml(f), { variant: 'card' }) : ''}
    ${admin ? emblemField(f) : ''}
    ${clanCard(f, admin)}
    ${SN.originCardHtml(f, admin)}
    ${admin ? '<div class="fp-bar" id="fset-bar" role="toolbar" aria-label="Thao tác" hidden><span class="fp-status" id="fset-err" role="alert"></span><button type="button" class="btn gh" id="fset-cancel">Hủy</button><button type="button" class="btn" id="fset-save">Lưu</button></div>' : ''}</div>`,
    'rieng-tu': `${section('Ai thấy', `
      ${VIS_OPTS.map(([v, l, d]) => `<label class="radio fvis"><input type="radio" name="vis" value="${v}" ${f.visibility === v ? 'checked' : ''}${disabled}> <span><b>${l}</b><span class="sub">${d}</span></span></label>`).join('')}
      ${admin ? '' : '<p class="sub">Chỉ Chủ họ và Người quản lý đổi được.</p>'}
    `, { variant: 'card' })}
    ${LV.livingFamilyCard(f, admin)}
    ${admin ? section('Sao lưu', mirrorCardHtml(f, admin), { variant: 'card' }) : ''}`,
    'thanh-vien': `${admin
      ? section('Thành viên', `<div id="fset-mem">${memCounts.get(f.id) || '<p class="sub">Đang đếm…</p>'}</div>${calmRow({ href: S.famHash(f.id, 'members'), title: 'Thành viên & quản trị', dense: true })}`, { variant: 'card' })
      : section('Thành viên', '<p class="sub">Chỉ Chủ họ và Người quản lý xem được danh sách thành viên.</p>', { variant: 'card' })}
    ${admin ? '<div id="mthr"></div>' : ''}
    ${NW.postersCard(S.isOwner())}
    ${section('Theo dõi', `
      ${own ? '<p class="sub">Chủ họ cần giao quyền Chủ họ cho người khác trước khi rời dòng họ.</p>'
        : mem ? calmRow({ attrs: 'id="leave" data-danger', title: 'Rời dòng họ', dense: true, danger: true })
          : following ? calmRow({ attrs: 'id="unfollow"', title: 'Bỏ theo dõi', dense: true })
            : calmRow({ attrs: 'id="follow"', title: 'Theo dõi dòng họ này', dense: true })}
    `, { variant: 'card' })}`,
    'nang-cao': `${domainCard(f, admin)}
    ${CN.voteRuleCard(own)}
    ${admin ? `${card(`${calmRow({ href: hf('nguoi-ke-nhiem'), title: 'Người kế nhiệm', subtitle: 'Ủy thác · thời hạn · chuyển quyền', dense: true })}`)}` : ''}
    ${gxCard}
    ${card(`${calmRow({ attrs: 'id="setdef"', title: 'Mở khi vào ứng dụng', subtitle: defLabel, dense: true })}`)}
    ${admin ? dangerZone([movedCardHtml(f, admin)], { title: 'Chuyển sang máy chủ khác' }) : ''}
    ${admin ? dangerZone(['<button type="button" class="btn ter sm" disabled>Chuyển quyền Chủ họ (Sắp có)</button>', dangerButton('Xóa dòng họ (Sắp có)', 'disabled', { size: 'sm' })]) : ''}`,
  };
  main.innerHTML = `<h1>Cài đặt dòng họ</h1>
    <nav class="ptabs" role="tablist" aria-label="Cài đặt dòng họ">${FSET_TABS.map(([k, l]) => `<a class="ptab${k === tab ? ' on' : ''}" role="tab" aria-selected="${k === tab}" href="${famSettingsHref(slug, k)}">${l}</a>`).join('')}</nav>
    <div id="fset-panel">${panels[tab]}</div>`;
  if (tab === 'thanh-vien' && admin) { fsetMembers(slug); GG2.thresholdsInto($('#mthr'), slug); } // G2: the thresholds (owners and admins)
  if (admin) {
    bindEmblem(f, async (m) => { toast(m); await S.fetchFamily(slug, { fresh: true }); render(); });
    bindInfoTab(f, slug, bindClan(f, slug));
    bindSlug(f, slug);
  }
  main.querySelectorAll('input[name=vis]').forEach((r) => {
    r.onchange = () => {
      const save = async () => { try { await S.patchFamily(slug, { visibility: r.value }); toast('Đã lưu quyền xem'); } catch (x) { alert(x.message); } render(); };
      if (r.value === 'private') confirmPrivate(save, () => render()); else save();
    };
  });
  LV.wireLivingFamily(main, slug, (s, b) => S.patchFamily(s, b), () => render());
  wireDomain(main, slug, { patch: (s, b) => S.patchFamily(s, b), reload: async () => { await S.fetchFamily(slug, { fresh: true }); render(); } });
  $('#setdef')?.addEventListener('click', openDefaultSheet);
  $('#unfollow')?.addEventListener('click', () => { S.unfollowFamily(f.id); render(); });
  $('#follow')?.addEventListener('click', () => { S.followFamily(f.id); render(); });
  $('#leave')?.addEventListener('click', () => confirmDanger({ title: 'Rời dòng họ?', lose: 'Bạn sẽ không còn là thành viên của dòng họ này.', restore: 'Muốn tham gia lại, xin tham gia lần nữa.', confirm: 'Rời dòng họ', onConfirm: async () => { await S.leaveFamily(slug); S.unfollowFamily(f.id); render(); } }));
  $('#gx-export')?.addEventListener('click', () => gedExport(slug));
  $('#gx-export-551')?.addEventListener('click', () => gedExport(slug, '5.5.1'));
  $('#gx-import')?.addEventListener('click', () => gedChoose(slug));
  if (admin) wireMoved(main, { slug, onChanged: async () => { await S.fetchFamily(slug, { fresh: true }); render(); } });
  if (admin) wireMirror(main, { slug, onChanged: async () => { await S.fetchFamily(slug, { fresh: true }); render(); } });
}
// Thành viên tab: how many people hold each role (managers only: the server lists members for them). A failed count leaves the link alone.
// The loaded counts are kept per family, so a re-render of the tab paints them again instead of the placeholder.
const memCounts = new Map();
async function fsetMembers(slug) {
  const box = $('#fset-mem'); if (!box) return;
  try {
    const j = await S.listMembers(slug);
    const act = j.items.filter((m) => m.status === 'active');
    const byRole = Object.keys(ROLE_LBL).filter((r) => act.some((m) => m.role === r)).map((r) => [ROLE_LBL[r], String(act.filter((m) => m.role === r).length)]);
    const html = famRowsHtml([['Đang hoạt động', String(act.length)], ['Chờ duyệt', String(j.counts?.pending || 0)], ...byRole]);
    memCounts.set(S.familyIdOf(slug) || slug, html); box.innerHTML = html;
  } catch { box.innerHTML = '<p class="sub">Không tải được số thành viên.</p>'; }
}
// GEDCOM: export downloads the file; import reads it here (UTF-8, or UTF-16 / Windows-1252 when that is what it is),
// asks the server for the plan (dry run) and shows it in the shared dialog. Apply sends the same text again.
const GED_MAX = 8 * 1024 * 1024;
async function gedExport(slug, v = '') {
  try {
    const r = await fetch(`/api/gedcom?family=${encodeURIComponent(slug)}${v ? '&v=' + v : ''}`, { cache: 'no-store' });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Không tải được tệp.'); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `${slug}.ged`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (x) { toast(x.message); }
}
// One branch (the person, blood descendants, their spouses) as a .ged file; the server names it <ten>-nhanh.ged in ASCII.
export async function gedBranch(id, slug) {
  try {
    const r = await fetch(`/api/persons/${encodeURIComponent(id)}/gedcom?scope=branch&family=${encodeURIComponent(slug)}`, { cache: 'no-store' });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Không tải được tệp.'); }
    const name = (/filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '') || [])[1] || 'nhanh.ged';
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (x) { toast(x.message); }
}
async function gedRead(file) {
  const buf = await file.arrayBuffer(); const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.slice(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.slice(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}
async function gedPost(slug, content, dry) {
  const r = await fetch('/api/gedcom/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family: slug, content, dry_run: dry }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không nhập được tệp.');
  return j;
}
// The file input exists only while the picker is open (an invisible control left in the page is a hidden-control bug).
function gedChoose(slug) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.ged,.gedcom,text/plain';
  input.onchange = () => gedPick(slug, input.files && input.files[0]);
  input.click();
}
async function gedPick(slug, file) {
  if (!file) return;
  if (file.size > GED_MAX) { toast('Tệp quá lớn (tối đa 8 MB).'); return; }
  try {
    const content = await gedRead(file);
    const pv = await gedPost(slug, content, true);
    gedSheet(slug, content, pv);
  } catch (x) { toast(x.message); }
}
function gedSheet(slug, content, pv) {
  const c = pv.counts;
  const nothing = !c.new && !c.conflicts && !c.events_new && !c.relations_new && !c.fields_fill && !c.stories_new;
  const rows = [['Người mới', c.new], ['Khớp người đã có', c.matched], ['Khác giá trị (vào Duyệt đóng góp)', c.conflicts],
    ['Thông tin còn thiếu sẽ thêm', c.fields_fill], ['Sự kiện mới', c.events_new], ['Câu chuyện mới', c.stories_new], ['Quan hệ mới', c.relations_new]];
  if (c.relations_pending) rows.push(['Quan hệ chờ chuyển dữ liệu (chưa nhập)', c.relations_pending]);
  if (c.stories_skipped) rows.push(['Câu chuyện đời khác đã có (giữ bản hiện tại)', c.stories_skipped]);
  const label = { new: 'Người mới', matched: 'Khớp', conflict: 'Khác giá trị, chờ duyệt' };
  const list = pv.items.slice(0, 50).map((it) => calmRow({ title: it.name, subtitle: `${label[it.action]}${it.events ? ` · ${it.events} sự kiện` : ''}`, dense: true, trailing: 'none' })).join('');
  const more = pv.items.length > 50 ? `<p class="sub">Và ${pv.items.length - 50} người khác.</p>` : '';
  const warn = pv.warnings_total ? `<details><summary class="sub">${pv.warnings_total} cảnh báo</summary>${pv.warnings.map((w) => `<p class="sub">${esc(w)}</p>`).join('')}</details>` : '';
  const body = `<dl class="facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
    ${list ? `<div>${list}</div>` : ''}${more}${warn}
    <p class="err" hidden></p>`;
  const actions = `<button type="button" class="btn ter" data-fpx>Hủy</button>${nothing ? '' : '<button type="button" class="btn" id="gx-apply">Nhập</button>'}`;
  document.body.insertAdjacentHTML('beforeend', fsheet('Nhập GEDCOM', body, actions));
  const d = document.body.lastElementChild;
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // outside click closes
  d.querySelector('#gx-apply')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const ap = await gedPost(slug, content, false); const a = ap.applied;
      d.close(); render();
      toast(`Đã nhập: ${a.persons_created} người mới, ${a.persons_filled} người được bổ sung, ${a.suggestions_queued} góp ý chờ duyệt`);
    } catch (x) { btn.disabled = false; const err = d.querySelector('.err'); err.hidden = false; err.textContent = x.message; }
  });
  d.showModal();
}
// Người kế nhiệm (sub-page of Cài đặt dòng họ): trusted contacts, inactivity term, death report, claims. Admins only.
export function successionPage() {
  if (!S.isAdmin()) { main.innerHTML = '<h1>Người kế nhiệm</h1><p class="sub">Chỉ Chủ họ và Người quản lý xem được trang này.</p>'; return; }
  main.innerHTML = `<h1>Người kế nhiệm</h1>${card(`<div id="succ-settings"><p class="sub">Đang tải…</p></div>`, { attrs: `id="succ-card"` })}`;
  SUC.paintSettings(S.curFamily());
}
// Vai trò và quyền (sub-page of Thành viên & quyền): the role legend.
export function rolesPage() {
  main.innerHTML = `<h1>Vai trò và quyền</h1>${card(`<div class="rl">${ROLE_DESC.map(([r, t]) => `<div>${roleTag(r)}<span>${t}</span></div>`).join('')}</div>`, { cls: 'roles' })}`;
}

export function more() {
  const acct = S.myAccount(); const signed = S.signedIn(); const role = S.myRole();
  // Each row: a 40px tile with the icon, the label, an inset divider between rows (Thêm = the More-page look).
  const tile = (ic) => `<span class="ibox" aria-hidden="true">${ic}</span>`;
  const row = (k, label, badge = '', icn) => calmRow({ href: hf(k), icon: tile(icon(icn || NAV.find((x) => x[0] === k)[3])), title: label, badge, dense: true });
  const bdg = (c) => (c ? ` <b class="badge">${c}</b>` : '');
  const grp = (title, rows) => (rows.filter(Boolean).length ? section(title, `<div class="mg-g">${rows.filter(Boolean).join('')}</div>`) : '');
  const view = grp('Xem', [row('map', 'Bản đồ'), row('stats', 'Thống kê'), row('verify', 'Cần bổ sung'), calmRow({ href: hf('consistency'), icon: tile(icon('info')), title: CSV.more_link, subtitle: CSV.more_sub, dense: true }), S.isMember() && !S.isAll() ? calmRow({ href: hf('consistency') + '?v=bo-sung', icon: tile(icon('flag')), title: NEEDS_VI.menu_needs, subtitle: NEEDS_VI.menu_needs_sub, dense: true }) : '', row('export', 'Tải về')]);
  const joinRow = signed && !S.isMember() ? calmRow({ href: hf('join'), icon: tile(icon('user')), title: acct.status === 'pending' ? 'Yêu cầu tham gia đang chờ duyệt' : 'Tham gia dòng họ', dense: true }) : '';
  const hub = hubTabs().length ? calmRow({ href: hf('members'), icon: tile(icon('user')), title: 'Thành viên & quản trị', subtitle: 'Thành viên, biểu quyết, hiệu đính, nhận quản lý', badge: canAdminHere() ? bdg(SUG.joinCount) : '', dense: true }) : '';
  const fam = grp('Dòng họ', [calmRow({ href: `#/${S.ALL_FAMS}/tree`, icon: tile(icon('search')), title: 'Tìm / lập dòng họ', dense: true }), hub, joinRow]);
  const data = grp('Dữ liệu', [row('gop-y', 'Góp ý', canAdminHere() ? bdg(SUG.sugCount) : ''), S.isMember() && !S.isAll() ? row('nguon-tai-lieu', 'Nguồn tài liệu', '', 'book') : '', S.isEditor() && !S.isAll() ? calmRow({ attrs: 'data-contact-import-fam', icon: tile(icon('user')), title: 'Nhập danh bạ', subtitle: 'vCard (.vcf) hoặc CSV, khớp với người trong họ', dense: true }) : '', S.isEditor() && !S.isAll() ? row('thung-rac', 'Thùng rác', '<span data-trash-badge></span>', 'trash') : '']);
  // Ứng dụng: settings and the build in use; the check asks the server now (same unsaved-changes guard as the notice)
  const verRow = calmRow({ attrs: 'id="chkupd"', icon: tile(icon('info')), title: 'Phiên bản', subtitle: buildLabel(BUILD), trailing: '<span class="mo-act">Kiểm tra cập nhật</span>', dense: true });
  const app = grp('Ứng dụng', [row('settings', 'Cài đặt'), verRow]);
  const act = activeAcc(); const ai = Math.max(0, (S.myAccounts().items || []).findIndex((x) => x.active));
  const who = S.editorName() || acct.name || acct.email || '';
  const roleLine = S.isAll() ? '' : (role === 'guest' ? 'Khách ở dòng họ này' : (ROLE_LBL[role] || ''));
  const nFam = act ? (act.memberships || []).length : 0;
  // Account block: last on the page, its own card, away from the rows.
  const acctBlock = signed
    ? `${card(`<span class="acct"><span class="av" style="background:${accCol(ai)}" aria-hidden="true">${esc((act?.initial) || who.trim().charAt(0).toUpperCase() || '?')}</span><span class="acct-tx"><b>${esc(act?.name || who)}</b>${(act?.email || acct.email) ? `<span class="sub">${esc(act?.email || acct.email)}</span>` : ''}<span class="sub">${esc([roleLine, nFam ? `${nFam} dòng họ` : ''].filter(Boolean).join(' · '))}</span></span><span class="acc-go" aria-hidden="true">›</span></span>`, { tag: 'button', cls: 'acct-card acct-open', attrs: `type="button" data-acct="sheet" aria-haspopup="dialog"` })}`
    : `${card(`<div class="acct"><div class="acct-tx"><b>Chưa đăng nhập</b><span class="sub">Đăng nhập để sửa và xem thông tin riêng tư.</span></div><button type="button" class="btn sm" id="login">Đăng nhập</button></div>`, { cls: 'acct-card' })}`;
  // Đăng xuất: its own red row, in a card of its own; opens the confirm (askSignOut)
  const out = signed ? section('', `<div class="mg-g">${calmRow({ attrs: 'id="logout"', icon: tile(icon('logout')), title: 'Đăng xuất', trailing: 'none', dense: true, danger: true })}</div>`) : '';
  // Quản lý tài khoản: the Account page of the active Google account (emails, sign-in methods, devices)
  const manage = signed && act?.kind === 'google' ? `<div class="mg-g acct-manage">${calmRow({ href: hf('tai-khoan'), icon: tile(icon('user')), title: 'Quản lý tài khoản', subtitle: 'Email, cách đăng nhập, thiết bị', dense: true })}</div>` : '';
  // Signed out: Đăng nhập is the first row (the account card at the bottom keeps its own button)
  const signInRow = signed ? '' : section('', `<div class="mg-g">${calmRow({ attrs: 'data-acct="in"', icon: tile(icon('user')), title: 'Đăng nhập', subtitle: 'Để sửa và xem thông tin riêng tư', dense: true })}</div>`);
  main.innerHTML = `<h1>Thêm</h1>${signInRow}${view}${fam}${data}${app}<section class="mg mg-who">${acctBlock}${manage}</section>${out}`;
}
