// Tùy chỉnh sách: the page the book's gear opens. It sets which sections the book prints, their order, the title and
// subtitle, and the device display settings (colour, font, size, layout, paper, language, terms, hide living, codes).
// Section changes are autosaved (bookprefs.js): a signed-in account on the server, a guest on this device. Display settings
// are kept on this device (the 'bookPrefs' key the book reads). Admins and editors can copy their preset to the family
// default; everyone can go back to it. Export and import use the book config file (§43).
import { SECTIONS, SECTION_GROUPS } from './bookplan.js';
import { cic, toast } from './ui.js';
import { tx, kinRegionPref, setKinRegion, LANGS } from './booktext.js';
import { loadPresetPage, createSaver, checkConfig, exportFile, exportName } from './bookprefs.js';
import { bindReorder } from './booksort.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clone = (x) => JSON.parse(JSON.stringify(x || {}));
const byId = new Map(SECTIONS.map((s) => [s.id, s]));
const ordOf = (st, id) => (typeof st.sections?.[id]?.order === 'number' ? st.sections[id].order : byId.get(id).order);
const onOf = (st, id) => (typeof st.sections?.[id]?.on === 'boolean' ? st.sections[id].on : byId.get(id).defaultOn);

// Device display settings: the same keys and defaults the book reads (book.js PREF).
const DISPLAY_DEF = { theme: 'classic', font: 'serif', size: 'm', layout: 'branch', hideLiving: false, showCodes: true, lang: 'vi', orient: 'land' };
const DISPLAY_OK = { theme: ['classic', 'calm', 'modern'], font: ['serif', 'sans'], size: ['s', 'm', 'l'], layout: ['branch', 'gen', 'summary'], lang: LANGS, orient: ['land', 'port'] };
function readDisplay() {
  const out = { ...DISPLAY_DEF };
  try {
    const raw = JSON.parse(localStorage.getItem('bookPrefs') || '{}');
    for (const k of Object.keys(DISPLAY_OK)) if (DISPLAY_OK[k].includes(raw[k])) out[k] = raw[k];
    out.hideLiving = raw.hideLiving === true; out.showCodes = raw.showCodes !== false;
  } catch {}
  return out;
}
function writeDisplay(patch) {
  const next = { ...readDisplay(), ...patch };
  try { localStorage.setItem('bookPrefs', JSON.stringify(next)); } catch { toast('Trình duyệt không cho lưu trên máy này.'); }
}

// The page. main: the app's main element; opts: { fam } (the family id or slug from the route).
export async function settingsPage(main, { fam }) {
  main.innerHTML = '<p class="sub bset-load" role="status">Đang tải…</p>';
  let data;
  try { data = await loadPresetPage(fam); }
  catch (e) { main.innerHTML = `<p class="sub" role="alert">Chưa mở được Tùy chỉnh sách: ${esc(e.message)}</p>`; return; }
  let state = clone(data.effective);
  let prev = null; // the state before the last import (undo)
  let stNow = { st: '', msg: '' }; // the last save status, kept across re-renders
  const saver = createSaver(fam, !!data.signed, (st, msg) => setStatus(st, msg));
  const persist = () => saver.set(clone(state));
  const L = (k) => tx(k, readDisplay().lang);

  function setStatus(st, msg = '') { stNow = { st, msg }; paintStatus(); }
  function paintStatus() {
    const el = main.querySelector('#bst'); if (!el) return;
    const { st, msg } = stNow;
    el.dataset.st = st;
    el.textContent = st === 'saving' ? 'Đang lưu…' : st === 'saved' ? 'Đã lưu' : st === 'error' ? 'Chưa lưu được' + (msg ? ': ' + msg : '') : '';
  }
  function groupRows(g) {
    return SECTIONS.filter((s) => s.group === g).sort((a, b) => ordOf(state, a.id) - ordOf(state, b.id) || 0);
  }
  function rowHtml(s) {
    const on = onOf(state, s.id);
    const opt = s.id === 'cover'
      ? `<label class="bset-opt"><input type="checkbox" id="bqr" ${state.qr === false ? '' : 'checked'}> Mã QR ở trang bìa</label>` : '';
    return `<div class="bset-row" data-id="${esc(s.id)}" data-group="${esc(s.group)}">
      <button type="button" class="btn gh bset-handle" aria-label="Sắp xếp: ${esc(s.title)}" title="Kéo để đổi thứ tự"><span aria-hidden="true">⠿</span></button>
      <div class="bset-main"><b class="bset-n">${esc(s.title)}</b>${opt}</div>
      <label class="bset-tgl"><input type="checkbox" role="switch" data-on="${esc(s.id)}" aria-label="In ${esc(s.title)}" ${on ? 'checked' : ''}><span class="bset-track" aria-hidden="true"></span></label>
    </div>`;
  }
  function displayHtml() {
    const d = readDisplay();
    const opt = (v, l, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
    const reg = kinRegionPref() === 'nam' ? 'nam' : 'chuan';
    return `<section class="bset-grp" aria-labelledby="bg-display"><h2 class="bset-gh" id="bg-display">Hiển thị trên máy này</h2>
      <p class="sub bset-note">Chỉ áp dụng trên thiết bị này, không lưu cho dòng họ. Sách mở lại khi đổi các mục này.</p>
      <div class="bset-fields">
        <label class="fld">${L('colour')}<select id="dpt">${opt('classic', L('themeClassic'), d.theme)}${opt('calm', L('themeCalm'), d.theme)}${opt('modern', L('themeModern'), d.theme)}</select></label>
        <label class="fld">${L('font')}<select id="dpf">${opt('serif', L('fontSerif'), d.font)}${opt('sans', L('fontSans'), d.font)}</select></label>
        <label class="fld">${L('size')}<select id="dps">${opt('s', L('sizeS'), d.size)}${opt('m', L('sizeM'), d.size)}${opt('l', L('sizeL'), d.size)}</select></label>
        <label class="fld">${L('layout')}<select id="dpl">${opt('gen', L('layoutGen'), d.layout)}${opt('branch', L('layoutBranch'), d.layout)}${opt('summary', L('layoutSummary'), d.layout)}</select></label>
        <label class="fld">${L('paper')}<select id="dpp">${opt('land', L('landscape'), d.orient)}${opt('port', L('portrait'), d.orient)}</select></label>
        <label class="fld">${L('language')}<select id="dplang">${opt('vi', L('langVi'), d.lang)}${opt('en', L('langEn'), d.lang)}</select></label>
        <label class="fld">${L('terms')}<select id="dpreg">${opt('chuan', L('termsStd'), reg)}${opt('nam', L('termsSouth'), reg)}</select></label>
      </div>
      <label class="bset-opt"><input type="checkbox" id="dphide" ${d.hideLiving ? 'checked' : ''}> ${L('hideLiving')}</label>
      <label class="bset-opt"><input type="checkbox" id="dpsid" ${d.showCodes ? 'checked' : ''}> ${L('showCodes')}</label>
    </section>`;
  }
  let focusId = null; // the row whose handle gets the focus after a re-render (keyboard and menu moves)
  let lastAnnounce = ''; // the aria-live text, kept across re-renders
  function render() {
    const groups = SECTION_GROUPS.map((g) => {
      const rows = groupRows(g);
      if (!rows.length) return '';
      return `<section class="bset-grp" aria-labelledby="bg-${esc(g)}"><h2 class="bset-gh" id="bg-${esc(g)}">${esc(g)}</h2>${rows.map((s) => rowHtml(s)).join('')}</section>`;
    }).join('');
    main.innerHTML = `<div class="bset">
      <h1>Tùy chỉnh sách</h1>
      <div class="bset-hd">
        <p class="sub bset-lead">Chọn mục in trong sách và thứ tự. Mọi thay đổi được lưu tự động.</p>
        <span class="bset-st sub" id="bst" role="status" aria-live="polite"></span>
        <div class="bset-menu">
          <button type="button" class="btn ter bset-more" id="bmore" aria-haspopup="menu" aria-expanded="false" aria-label="Thêm tùy chọn">${cic('more', 16)}</button>
          <div class="bset-pop" id="bpop" role="menu" hidden>
            <button type="button" role="menuitem" id="bexp">Xuất JSON</button>
            <button type="button" role="menuitem" id="bimp">Nhập JSON</button>
          </div>
        </div>
      </div>
      <div class="bset-fields">
        <label class="fld">Tiêu đề sách<input id="bt" type="text" maxlength="200" value="${esc(state.title ?? '')}" placeholder="HỌ DƯƠNG"></label>
        <label class="fld">Phụ đề<input id="bsub" type="text" maxlength="200" value="${esc(state.subtitle ?? '')}" placeholder="Để trống nếu không cần"></label>
      </div>
      ${groups}
      ${displayHtml()}
      <div class="bset-foot">
        ${data.canDefault ? '<button type="button" class="btn" id="bdef">Đặt làm mặc định cho dòng họ</button>' : ''}
        <button type="button" class="btn gh" id="bres">Về mặc định của dòng họ</button>
        ${data.canDefault ? '<p class="sub">Mặc định là cấu hình cho cả dòng họ. Trang sách của người khác đổi theo, trừ khi họ tự tùy chỉnh.</p>' : '<p class="sub">Tùy chỉnh của bạn chỉ áp dụng cho bạn.</p>'}
      </div>
      <p class="bset-sr" id="bannounce" aria-live="polite"></p>
      <div class="bset-undo" id="bundo" role="status" hidden></div>
      <input type="file" id="bfile" accept="application/json,.json" hidden>
    </div>`;
    bind();
    main.querySelector('#bannounce').textContent = lastAnnounce;
    if (focusId) { main.querySelector(`[data-id="${CSS.escape(focusId)}"] .bset-handle`)?.focus(); focusId = null; }
  }
  function bind() {
    const pop = main.querySelector('#bpop'); const more = main.querySelector('#bmore');
    const closePop = () => { pop.hidden = true; more.setAttribute('aria-expanded', 'false'); };
    more.onclick = (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; more.setAttribute('aria-expanded', String(!pop.hidden)); };
    document.addEventListener('click', closePop, { once: true, capture: false });
    main.querySelector('#bexp').onclick = () => { closePop(); exportNow(); };
    main.querySelector('#bimp').onclick = () => { closePop(); main.querySelector('#bfile').click(); };
    main.querySelector('#bfile').onchange = (e) => importFile(e.target.files?.[0]);
    main.querySelector('#bt').onchange = (e) => { state.title = e.target.value.trim() || null; persist(); };
    main.querySelector('#bsub').onchange = (e) => { state.subtitle = e.target.value.trim() || null; persist(); };
    const qr = main.querySelector('#bqr'); if (qr) qr.onchange = (e) => { state.qr = e.target.checked; persist(); };
    main.querySelectorAll('[data-on]').forEach((el) => { el.onchange = () => { const id = el.dataset.on; state.sections = { ...(state.sections || {}), [id]: { ...(state.sections?.[id] || {}), on: el.checked } }; persist(); }; });
    bindReorder(main.querySelector('.bset'), {
      name: (id) => byId.get(id)?.title || id,
      announce: (msg) => { lastAnnounce = msg; const el = main.querySelector('#bannounce'); if (el) el.textContent = msg; },
      onMove: (id, to) => { if (moveTo(id, to)) { focusId = id; render(); } },
    });
    // display settings: this device only (the book reads them when it opens)
    const d = (id, fn) => { const el = main.querySelector(id); if (el) el.onchange = (e) => fn(e.target); };
    d('#dpt', (el) => writeDisplay({ theme: el.value })); d('#dpf', (el) => writeDisplay({ font: el.value })); d('#dps', (el) => writeDisplay({ size: el.value }));
    d('#dpl', (el) => writeDisplay({ layout: el.value })); d('#dpp', (el) => writeDisplay({ orient: el.value })); d('#dplang', (el) => writeDisplay({ lang: el.value }));
    d('#dpreg', (el) => setKinRegion(el.value === 'nam' ? 'nam' : 'chuan'));
    d('#dphide', (el) => writeDisplay({ hideLiving: el.checked })); d('#dpsid', (el) => writeDisplay({ showCodes: el.checked }));
    const def = main.querySelector('#bdef'); if (def) def.onclick = setDefault;
    main.querySelector('#bres').onclick = resetToDefault;
    paintStatus();
  }
  // Reorder inside the row's group only: the group keeps the order numbers it had, so the other groups do not move.
  function moveTo(id, to) {
    const s = byId.get(id); const rows = groupRows(s.group); const from = rows.findIndex((r) => r.id === id);
    if (from < 0 || to === from || to < 0 || to >= rows.length) return false;
    const slots = rows.map((r) => ordOf(state, r.id));
    const order = rows.map((r) => r.id); order.splice(from, 1); order.splice(to, 0, id);
    state.sections = { ...(state.sections || {}) };
    order.forEach((rid, k) => { state.sections[rid] = { ...(state.sections[rid] || {}), order: slots[k] }; });
    persist(); return true;
  }
  async function exportNow() {
    const blob = new Blob([exportFile(state)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = exportName(data.slug || fam.slice(0, 8)); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  // Import: the file is read and checked by the server (the same parser as the family default). A bad file changes nothing.
  async function importFile(file) {
    if (!file) return;
    let body;
    try { body = JSON.parse(await file.text()); }
    catch { return reportBad('Tệp không đọc được. Cần tệp .json xuất từ Tùy chỉnh sách.'); }
    let out;
    try { out = await checkConfig(body); } catch (e) { return reportBad(e.message); }
    prev = clone(state);
    state = clone(out.config);
    persist(); render();
    const newer = (out.warnings || []).includes('newer_version');
    showUndo(newer ? 'Tệp từ phiên bản mới hơn: đã đọc các mục biết được.' : '');
  }
  function reportBad(msg) { toast(msg); setStatus('error', msg); }
  function showUndo(warn) {
    const box = main.querySelector('#bundo'); if (!box) return;
    box.hidden = false;
    box.innerHTML = `${warn ? `<p class="bset-warn" role="alert">${esc(warn)}</p>` : ''}<p><span>Đã nhập</span> · <button type="button" class="btn gh sm" id="bundo-go">Hoàn tác</button></p>`;
    box.querySelector('#bundo-go').onclick = () => { if (!prev) return; state = clone(prev); prev = null; persist(); render(); box.hidden = true; toast('Đã hoàn tác'); };
    clearTimeout(showUndo.t); showUndo.t = setTimeout(() => { box.hidden = true; }, 8000);
  }
  // Reset: this viewer's preset goes (the family default applies); the family default itself is not touched.
  function resetToDefault() {
    state = clone(data.family_default); saver.set({}); render();
  }
  // Admins and editors: the current preset becomes the family default (after a confirm). PATCH is the editor gate.
  async function setDefault() {
    if (!confirm('Đặt cấu hình này làm mặc định cho cả dòng họ? Người chưa tự tùy chỉnh sẽ thấy sách theo cấu hình này.')) return;
    const r = await fetch(`/api/families/${encodeURIComponent(fam)}/book-config`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(clone(state)) });
    if (!r.ok) return toast((await r.json().catch(() => ({}))).error || 'Chưa đặt được mặc định.');
    data.family_default = (await r.json()).config;
    toast('Đã đặt làm mặc định cho dòng họ.');
  }
  render();
}
