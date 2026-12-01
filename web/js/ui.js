// Shared UI components for giapha (list toolbar, filter sheet, tag chips, icon map).
// Plain ES module, no build step. Imported by app.js.
import { esc } from './model.js';
import { SURNAME_HAN } from './surnames-vi.js';
import * as S from './store.js';
import { famCrest } from './emblem.js';
import { iconButton as dsIconButton, emptyState as dsEmptyState, button as dsButton } from '../vendor/reika-ds/js/components.js';
import { openConfirm, openMenu as openDsMenu } from '../vendor/reika-ds/js/index.js';
import { raw } from '../vendor/reika-ds/js/html.js';
import { discSummary, discPart, discCount } from './disc-rules.js';

export const CI = {"star": `<path fill-rule="evenodd" d="M16.00 3.80L19.29 12.47L28.55 12.92L21.33 18.73L23.76 27.68L16.00 22.60L8.24 27.68L10.67 18.73L3.45 12.92L12.71 12.47ZM16.00 7.40L18.41 13.68L25.13 14.03L19.90 18.27L21.64 24.77L16.00 21.10L10.36 24.77L12.10 18.27L6.87 14.03L13.59 13.68Z"/>`, "starOn": `<path d="M16.00 3.80L19.29 12.47L28.55 12.92L21.33 18.73L23.76 27.68L16.00 22.60L8.24 27.68L10.67 18.73L3.45 12.92L12.71 12.47Z"/>`, "check": `<path d="M13 24 4 15 5.414 13.586 13 21.171 26.586 7.586 28 9 13 24z"/>`, "plus": `<path d="M17 15V8h-2v7H8v2h7v7h2v-7h7v-2h-7z"/>`, "filter": `<path d="M18,28H14a2,2,0,0,1-2-2V18.41L4.59,11A2,2,0,0,1,4,9.59V6A2,2,0,0,1,6,4H26a2,2,0,0,1,2,2V9.59A2,2,0,0,1,27.41,11L20,18.41V26A2,2,0,0,1,18,28ZM6,6V9.59l8,8V26h4V17.59l8-8V6Z"/>`, "sun": `<path d="M15 2H17V7H15z"/><path d="M21.668 6.854H26.625999999999998V8.854H21.668z" transform="rotate(-45 24.147 7.853)"/><path d="M25 15H30V17H25z"/><path d="M23.147 21.668H25.147V26.625999999999998H23.147z" transform="rotate(-45 24.147 24.146)"/><path d="M15 25H17V30H15z"/><path d="M5.375 23.147H10.333V25.147H5.375z" transform="rotate(-45 7.853 24.146)"/><path d="M2 15H7V17H2z"/><path d="M6.854 5.375H8.854V10.333H6.854z" transform="rotate(-45 7.854 7.853)"/><path d="M16,12a4,4,0,1,1-4,4,4.0045,4.0045,0,0,1,4-4m0-2a6,6,0,1,0,6,6,6,6,0,0,0-6-6Z"/>`, "moon": `<path d="M13.5025,5.4136A15.0755,15.0755,0,0,0,25.096,23.6082a11.1134,11.1134,0,0,1-7.9749,3.3893c-.1385,0-.2782.0051-.4178,0A11.0944,11.0944,0,0,1,13.5025,5.4136M14.98,3a1.0024,1.0024,0,0,0-.1746.0156A13.0959,13.0959,0,0,0,16.63,28.9973c.1641.006.3282,0,.4909,0a13.0724,13.0724,0,0,0,10.702-5.5556,1.0094,1.0094,0,0,0-.7833-1.5644A13.08,13.08,0,0,1,15.8892,4.38,1.0149,1.0149,0,0,0,14.98,3Z"/>`, "gear": `<path fill-rule="evenodd" d="M26.01 13.18 L29.42 14.52 L29.42 17.48 L26.01 18.82 L25.07 21.08 L26.54 24.44 L24.44 26.54 L21.08 25.07 L18.82 26.01 L17.48 29.42 L14.52 29.42 L13.18 26.01 L10.92 25.07 L7.56 26.54 L5.46 24.44 L6.93 21.08 L5.99 18.82 L2.58 17.48 L2.58 14.52 L5.99 13.18 L6.93 10.92 L5.46 7.56 L7.56 5.46 L10.92 6.93 L13.18 5.99 L14.52 2.58 L17.48 2.58 L18.82 5.99 L21.08 6.93 L24.44 5.46 L26.54 7.56 L25.07 10.92 Z M11.80 16.00 a4.20 4.20 0 1 0 8.40 0 a4.20 4.20 0 1 0 -8.40 0 Z"/>`, "more": `<circle cx="8" cy="16" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="24" cy="16" r="2"/>`, "switcher": "<path d=\"M14 4H18V8H14z\"/><path d=\"M4 4H8V8H4z\"/><path d=\"M24 4H28V8H24z\"/><path d=\"M14 14H18V18H14z\"/><path d=\"M4 14H8V18H4z\"/><path d=\"M24 14H28V18H24z\"/><path d=\"M14 24H18V28H14z\"/><path d=\"M4 24H8V28H4z\"/><path d=\"M24 24H28V28H24z\"/>", "tree": "<path d=\"M30,20V12H22v3H17V7a2,2,0,0,0-2-2H10V2H2v8h8V7h5V25a2,2,0,0,0,2,2h5v3h8V22H22v3H17V17h5v3ZM8,8H4V4H8ZM24,24h4v4H24Zm0-10h4v4H24Z\"/>", "search": "<path d=\"M29,27.5859l-7.5521-7.5521a11.0177,11.0177,0,1,0-1.4141,1.4141L27.5859,29ZM4,13a9,9,0,1,1,9,9A9.01,9.01,0,0,1,4,13Z\"/>", "book": "<path d=\"M19 10H26V12H19z\"/><path d=\"M19 15H26V17H19z\"/><path d=\"M19 20H26V22H19z\"/><path d=\"M6 10H13V12H6z\"/><path d=\"M6 15H13V17H6z\"/><path d=\"M6 20H13V22H6z\"/><path d=\"M28,5H4A2.002,2.002,0,0,0,2,7V25a2.002,2.002,0,0,0,2,2H28a2.002,2.002,0,0,0,2-2V7A2.002,2.002,0,0,0,28,5ZM4,7H15V25H4ZM17,25V7H28V25Z\"/>", "map": "<path d=\"M16,24l-6.09-8.6A8.14,8.14,0,0,1,16,2a8.08,8.08,0,0,1,8,8.13,8.2,8.2,0,0,1-1.8,5.13ZM16,4a6.07,6.07,0,0,0-6,6.13,6.19,6.19,0,0,0,1.49,4L16,20.52,20.63,14A6.24,6.24,0,0,0,22,10.13,6.07,6.07,0,0,0,16,4Z\"/><circle cx=\"16\" cy=\"9\" r=\"2\"/><path d=\"M28,12H26v2h2V28H4V14H6V12H4a2,2,0,0,0-2,2V28a2,2,0,0,0,2,2H28a2,2,0,0,0,2-2V14A2,2,0,0,0,28,12Z\"/>", "gio": "<path d=\"M26,4h-4V2h-2v2h-8V2h-2v2H6C4.9,4,4,4.9,4,6v20c0,1.1,0.9,2,2,2h20c1.1,0,2-0.9,2-2V6C28,4.9,27.1,4,26,4z M26,26H6V12h20 V26z M26,10H6V6h4v2h2V6h8v2h2V6h4V10z\"/>", "chart": "<path d=\"M4,2H2V28a2,2,0,0,0,2,2H30V28H4V25H26V17H4V13H18V5H4ZM24,19v4H4V19ZM16,7v4H4V7Z\"/>", "flag": "<path d=\"M6,30H4V2H28l-5.8,9L28,20H6ZM6,18H24.33L19.8,11l4.53-7H6Z\"/>", "dl": "<path d=\"M26,24v4H6V24H4v4H4a2,2,0,0,0,2,2H26a2,2,0,0,0,2-2h0V24Z\"/><path d=\"M26 14 24.59 12.59 17 20.17 17 2 15 2 15 20.17 7.41 12.59 6 14 16 24 26 14z\"/>", "chevL": "<path d=\"M10 16 20 6 21.4 7.4 12.8 16 21.4 24.6 20 26z\"/>", "chevR": "<path d=\"M22 16 12 26 10.6 24.6 19.2 16 10.6 7.4 12 6z\"/>", "close": "<path d=\"M17.4141 16 24 9.4141 22.5859 8 16 14.5859 9.4143 8 8 9.4141 14.5859 16 8 22.5859 9.4143 24 16 17.4141 22.5859 24 24 22.5859 17.4141 16z\"/>", "user": "<path d=\"M16,4a5,5,0,1,1-5,5,5,5,0,0,1,5-5m0-2a7,7,0,1,0,7,7A7,7,0,0,0,16,2Z\"/><path d=\"M26,30H24V25a5,5,0,0,0-5-5H13a5,5,0,0,0-5,5v5H6V25a7,7,0,0,1,7-7h6a7,7,0,0,1,7,7Z\"/>", "pencil": "<path d=\"M2 26H30V28H2z\"/><path d=\"M25.4,9c0.8-0.8,0.8-2,0-2.8c0,0,0,0,0,0l-3.6-3.6c-0.8-0.8-2-0.8-2.8,0c0,0,0,0,0,0l-15,15V24h6.4L25.4,9z M20.4,4L24,7.6 l-3,3L17.4,7L20.4,4z M6,22v-3.6l10-10l3.6,3.6l-10,10H6z\"/>", "share": `<path d="M23,20a5,5,0,0,0-3.89,1.89L11.8,17.32a4.46,4.46,0,0,0,0-2.64l7.31-4.57A5,5,0,1,0,18,7a4.79,4.79,0,0,0,.2,1.32l-7.31,4.57a5,5,0,1,0,0,6.22l7.31,4.57A4.79,4.79,0,0,0,18,25a5,5,0,1,0,5-5ZM23,4a3,3,0,1,1-3,3A3,3,0,0,1,23,4ZM7,19a3,3,0,1,1,3-3A3,3,0,0,1,7,19Zm16,9a3,3,0,1,1,3-3A3,3,0,0,1,23,28Z"/>`, "sheet": "<path d=\"M8 18H12V20H8z\"/><path d=\"M14 18H18V20H14z\"/><path d=\"M8 14H12V16H8z\"/><path d=\"M14 22H18V24H14z\"/><path d=\"M20 14H24V16H20z\"/><path d=\"M20 22H24V24H20z\"/><path d=\"M27,3H5A2.0025,2.0025,0,0,0,3,5V27a2.0025,2.0025,0,0,0,2,2H27a2.0025,2.0025,0,0,0,2-2V5A2.0025,2.0025,0,0,0,27,3Zm0,2,0,4H5V5ZM5,27V11H27l0,16Z\"/>"};
// Layout breakpoints (match app.css): side menu and desktop tree from 672 / 1024 px. Markup is rendered for the
// layout in use, never rendered and hidden.
// The one layout switch: <html data-layout> = phone | tablet | desk | wide, set by the script in index.html from the
// breakpoints there (672, 1024, 1056 px) and re-set on change, which fires the 'layoutchange' event. CSS reads the same
// attribute (app.css :where(html[data-layout=...])). Every width test in the app goes through here.
const LAYOUTS = ['phone', 'tablet', 'desk', 'wide'];
export const layoutAtLeast = (name) => LAYOUTS.indexOf(document.documentElement.dataset.layout || 'phone') >= LAYOUTS.indexOf(name);
export const isWide = () => layoutAtLeast('tablet');
export const isDesk = () => layoutAtLeast('desk');
// Short family name: "Họ Dương" -> "Dương".
export const famShort = (name) => String(name).replace(/^Họ\s+/, '');
// Family chip for rows in "Tất cả": a 20px crest (familyCrest sm) + the short name. fam: the family record, for its emblem.
export const famChip = (name, han = '', fam = null) => tag(esc(famShort(name)), { kind: 'family', lead: fam ? familyCrest(fam, 'sm') : surnameTileOf(famShort(name), { size: 'sm', han }) });
// Empty state for a list or search with no rows: one markup for all of them.
// action: a ghostLink() (DS raw markup), shown under the text.
export const emptyState = (msg, action = null) => dsEmptyState({ text: msg, action: action || undefined });
// A ghost text button or link (the DS button): the next step under an empty state.
export const ghostLink = (label, href) => raw(dsButton(label, { variant: 'ghost', href }));
// The redaction lock: a local glyph, not in the DS icon set (so it is not a CI key; DS_ICON has no lock).
export const lockSvg = (s = 16) => `<svg class="cic" width="${s}" height="${s}" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M26,12V10A10,10,0,0,0,6,10v2H2V30H30V12ZM10,10a6,6,0,0,1,12,0v2H10ZM28,28H4V14H28Z"/></svg>`;
export const cic = (n, s = 16) => { if (!CI[n]) console.warn('giapha: no icon for key', n); return `<svg class="cic" width="${s}" height="${s}" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">${CI[n] || ''}</svg>`; };

// Current list page registers how a chip / "Xóa" button clears its filter: (key) => void, '*' = all.
let untag = null;
export const setUntag = (fn) => { untag = fn; };

// The one list toolbar: search · Bộ lọc · "+" (add) · extra (any other html, after them). quick: inline filters, desktop only (phones get the same fields in the filter
// sheet). add: the page's own "+" (addBtn), placed after the filter button on the same row; '' where nothing can be added.
// filter: false drops the Bộ lọc button (a page with no filter sheet, e.g. Tìm họ on Cây).
export const toolbar = ({ id, ph, val = '', active = 0, quick = '', add = '', extra = '', filter = true }) => `<div class="lbar"><div class="srch"><input id="${id}" type="search" placeholder="${ph}" value="${esc(val || '')}" aria-label="${ph}" autocomplete="off"></div>${quick && isWide() ? `<div class="lq">${quick}</div>` : ''}${filter ? `<button type="button" class="fbtn" data-fp aria-label="Bộ lọc${active ? ' (' + active + ' đang bật)' : ''}" title="Bộ lọc">${cic('filter', 20)}${active ? `<span class="fbadge">${active}</span>` : ''}</button>` : ''}${add}${extra}</div>`;
// The toolbar's "+": one icon button (DS add icon); attrs carry the page's data-* hook, label is read aloud and shown on hover.
export const addBtn = (attrs, label) => `<button type="button" class="fbtn" ${attrs} aria-label="${esc(label)}" title="${esc(label)}">${cic('plus', 20)}</button>`;
// Tag: the one label-like element (.tag). kind 'tag' (default): a status or category label; tone gray | blue | green | purple | yellow | red, none = plain; sm = 18 px.
// kind 'chip': a filter toggle, a button with aria-pressed (on = selected), or a link with aria-current when href is given.
// kind 'remove': a removable filter; attrs carry its data-untag key. kind 'person': an editor's person chip; x = true adds its × (data-pchip-x).
// kind 'family': a crest (lead html) + the short family name (.tag-n). attrs: extra attributes on the element.
export const tag = (label, { kind = 'tag', tone = '', sm = false, on = false, href = '', attrs = '', lead = '', x = false } = {}) => {
  if (kind === 'chip') { // REIKA DS Toolbar quick filter: a Carbon tag (md, 24 px), gray when off, blue when on, no icon
    const cls = `tag chip ${on ? 'blue on' : 'gray'}`;
    return href
      ? `<a class="${cls}" href="${href}" aria-current="${on ? 'true' : 'false'}" ${attrs}>${label}</a>`
      : `<button type="button" class="${cls}" aria-pressed="${on}" ${attrs}>${label}</button>`;
  }
  if (kind === 'remove') return `<button type="button" class="tag remove" ${attrs} aria-label="Bỏ lọc ${label.replace(/"/g, '&quot;')}">${label} <span aria-hidden="true">×</span></button>`;
  if (kind === 'person') return `<span class="tag person"${attrs ? ' ' + attrs : ''}>${label}${x ? '<button type="button" class="tag-x" data-pchip-x aria-label="Bỏ người này">×</button>' : ''}</span>`;
  if (kind === 'family') return `<span class="tag family">${lead}<span class="tag-n">${label}</span></span>`;
  return `<span class="tag${tone ? ' ' + tone : ''}${sm ? ' sm' : ''}">${label}</span>`;
};
// Card: the one bordered panel (.cd, app.css). Untitled containers (lists, forms, sticky hosts, button or article
// wrappers) go through card(); a titled block goes through section(title, body, { variant: 'card' }).
export const card = (body, { tag = 'div', cls = '', attrs = '' } = {}) => `<${tag} class="cd${cls ? ' ' + cls : ''}"${attrs ? ' ' + attrs : ''}>${body}</${tag}>`;
// Section: one labelled block of a page. variant 'card': a .cd panel whose heading (level: 2 or 3, default 3) sits in a
// .relhead row with extra html after it; no heading element when title is empty. cls adds hooks (relsec, consec, pl-sec).
// 'group' (Thêm, account and members lists: .mg, optional heading .mg-h, a grid of rows).
export const section = (title, body, { variant = 'group', id = '', label = '', cls = '', extra = '', level = 3, attrs = '', hcls = '' } = {}) => {
  if (variant === 'card') { const h = `h${level === 2 ? 2 : 3}`; return `<section class="cd${cls ? ' ' + cls : ''}"${label ? ` aria-label="${esc(label)}"` : ''}${attrs ? ' ' + attrs : ''}>${title || extra ? `<div class="relhead">${title ? `<${h}${hcls ? ` class="${hcls}"` : ''}>${title}</${h}>` : ''}${extra}</div>` : ''}${body}</section>`; }
  return `<section class="mg">${title ? `<h2 class="mg-h">${title}</h2>` : ''}${body}</section>`;
};
export const ltags = (tags) => tags.length ? `<div class="ltags">${tags.map(([k, l]) => tag(esc(l), { kind: 'remove', attrs: `data-untag="${k}"` })).join('')}${tags.length > 1 ? '<button type="button" class="btn gh sm" data-untag="*">Xóa lọc</button>' : ''}</div>` : '';
// Shared sheet shell (bottom sheet on phones, centred modal from 672 px: listui.css dialog.fpanel). The body scrolls;
// actions (optional) stay in a sticky footer at the bottom. Closes on its close button, Esc and (data-fpx) actions.
export const fsheet = (title, body, actions = '') => `<dialog class="fpanel" aria-labelledby="fp-h"><div class="fp-hd"><h2 id="fp-h">${esc(title)}</h2><button type="button" class="csw-x" data-fpx aria-label="Đóng">${cic('close', 20)}</button></div><div class="fp-body">${body}</div>${actions ? `<div class="fp-foot">${actions}</div>` : ''}</dialog>`;
// Filter sheet: the body scrolls; the footer stays at the bottom (Xóa tất cả, then the sheet's own actions, e.g. Áp dụng).
export const fpanel = (inner, actions = '') => fsheet('Bộ lọc', inner, `<button type="button" class="btn ter fp-reset" data-untag="*">Xóa tất cả</button>${actions}`);
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-fp]')) { document.querySelector('dialog.fpanel')?.showModal(); return; }
  if (e.target.closest('[data-fpx]')) { e.target.closest('dialog')?.close(); return; }
  const u = e.target.closest('[data-untag]'); if (u && untag) { e.target.closest('dialog')?.close(); untag(u.dataset.untag); }
});

// Shared line for guests (no Google account): where their data lives, and how to sync it.
// googleOn: a Google sign-in link exists; otherwise the sign-in dialog opens (data-acct="in").
export const deviceNote = (googleOn) => {
  const act = googleOn ? '<a href="/api/auth/google">Đăng nhập để đồng bộ.</a>' : '<button type="button" class="linkbtn" data-acct="in">Đăng nhập để đồng bộ.</button>';
  return `<p class="devnote sub" role="note">Dữ liệu chỉ lưu trên thiết bị này. ${act}</p>`;
};
// Short message at the bottom of the screen; one at a time, gone after a few seconds.
let toastEl = null, toastT = null;
// act (optional): { label, onClick } adds one action button beside the text (it stays longer, 8 s).
export function toast(msg, act = null) {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.append(toastEl); }
  toastEl.textContent = msg; toastEl.hidden = false; toastEl.classList.toggle('undo', !!act);
  if (act) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'undo-b'; b.textContent = act.label;
    b.addEventListener('click', () => { toastEl.hidden = true; act.onClick(); }); toastEl.append(b);
  }
  clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, act ? 8000 : 4200);
}

// Timestamps from the server are UTC: always show Vietnam time (no seconds).
const VN = { timeZone: 'Asia/Ho_Chi_Minh' };
export const fmtTime = (ts) => new Date(ts).toLocaleString('vi-VN', { ...VN, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
export const fmtDate = (ts) => new Date(ts).toLocaleDateString('vi-VN', { ...VN, day: '2-digit', month: '2-digit', year: 'numeric' });

// Field-diff list (review and my contributions): rows with hairline dividers, no bullets.
export const fieldDiff = (rowsHtml) => `<div class="fdiff">${rowsHtml}</div>`;
export const frow = (inner, cls = '') => `<div class="frow${cls ? ' ' + cls : ''}">${inner}</div>`;

// Carbon-style accordion item: a full-width header button (title, one-line summary, chevron) over a panel.
// Shared by the person form. The summary text is set by the caller (escaped); the title is escaped here.
export function accItem({ id, title, sum = '', open = false, body = '' }) {
  return `<section class="acc${open ? ' open' : ''}" data-acc="${id}"><h3 class="acc-h"><button type="button" class="acc-btn" data-acc-btn="${id}" aria-expanded="${open}" aria-controls="acc-p-${id}">`
    + `<span class="acc-t">${esc(title)}</span><span class="acc-s" data-acc-sum="${id}">${sum}</span>`
    + `<svg class="acc-chev" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button></h3>`
    + `<div class="acc-p" id="acc-p-${id}" ${open ? '' : 'hidden'}>${body}</div></section>`;
}
// Open or close one accordion item by id (used on load and when an error sits in a closed section).
export function accToggle(id, open) {
  const b = document.querySelector(`[data-acc-btn="${id}"]`); if (!b) return;
  const p = document.getElementById(b.getAttribute('aria-controls'));
  b.setAttribute('aria-expanded', String(open)); if (p) p.hidden = !open;
  b.closest('.acc')?.classList.toggle('open', open);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-acc-btn]'); if (!b) return;
  accToggle(b.dataset.accBtn, b.getAttribute('aria-expanded') !== 'true');
});

// Shared confirm dialog (title, message, optional note, cancel + action), built on the DS openConfirm (vendor confirm.js).
// Esc and a backdrop tap cancel. wait: true keeps the dialog open while onOk's promise runs (OK shows the pending state)
// and closes when it resolves; a rejection shows its message in the error slot. Without wait, onOk runs after the dialog
// has closed. warn is shown as a note under the message. The dialog keeps the id cfm.
export const CFM_CANCEL = 'Huỷ';
// One confirm dialog at a time: opening another one closes the open one (its onCancel runs).
export function closeConfirms() { document.querySelectorAll('dialog#cfm[open], dialog#dcf[open]').forEach((x) => x.close()); }
export function confirmModal({ title, body = '', warn = '', ok = 'OK', danger = false, onOk, wait = false }) {
  closeConfirms();
  openConfirm({
    id: 'cfm', title, message: body, note: warn, confirmLabel: ok, cancelLabel: CFM_CANCEL, danger,
    onConfirm: wait ? () => onOk?.() : undefined,
  }).then((r) => { if (r.ok && !wait) onOk?.(); });
}

// Sheet: the one form dialog (title, fields, actions). onSubmit(form, dialog) closes it when it resolves, unless it returns
// KEEP (the sheet changed its own content). A throw shows in .err inside the sheet. after() runs once the sheet has closed.
export const KEEP = Symbol('keep-open');
export function closeSheets() { document.querySelectorAll('dialog.dlg').forEach((d) => { d.close(); d.remove(); }); }
// cls adds a class to the dialog (the relation, link and variant sheets keep their own look).
export function sheet(html, onSubmit, { after, cls = '' } = {}) {
  closeSheets(); const d = document.createElement('dialog'); d.className = cls ? `dlg ${cls}` : 'dlg'; d.innerHTML = `<form method="dialog" class="form-stack">${html}</form>`;
  document.body.append(d); d.showModal();
  d.querySelector('form').onsubmit = async (e) => { e.preventDefault(); try { if ((await onSubmit(new FormData(e.target), d)) === KEEP) return; d.close(); d.remove(); after?.(); } catch (err) { const m = d.querySelector('.err') || d.querySelector('form').appendChild(Object.assign(document.createElement('p'), { className: 'err' })); m.textContent = err.message; m.hidden = false; } };
  d.querySelector('[data-cancel]')?.addEventListener('click', () => { d.close(); d.remove(); });
  return d;
}

// ---------- calm row: one list row for people and relations (mockup quanhe-390) ----------
// The owner crest: ONE component for every surname or family square (a colored tile with a Hán character).
// Colour comes from the surname (fixed for Dương, Trần, Lê; else a stable pick from the palette). Sizes: sm 20 px (chips),
// md 40 px (rows, cards), lg 64 px (book seal, form preview). Glyph: the Hán name when known, else the surname's first letter.
const SURNAME_FIXED = { 'Dương': 'var(--c-tile-1)', 'Trần': 'var(--c-tile-2)', 'Lê': 'var(--c-tile-3)' }; // web/tokens.css
const SURNAME_PALETTE = [1, 2, 3, 4, 5, 6].map((i) => `var(--c-tile-${i})`);
export function surnameOf(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (w.length >= 3 && SURNAME_HAN[w[0] + ' ' + w[1]]) return w[0] + ' ' + w[1];
  return w[0] || '';
}
// Sex cue: a small shape (square nam, circle nữ) in the sex colour, with its name for screen readers and on hover.
// Unknown sex: nothing (the row stays neutral).
export const SEX_LABEL = { m: 'Nam', f: 'Nữ' };
export const sexMark = (sex) => (SEX_LABEL[sex] ? `<span class="sx ${sex}" role="img" aria-label="${SEX_LABEL[sex]}" title="${SEX_LABEL[sex]}"></span>` : '');
export const sexClass = (sex) => (SEX_LABEL[sex] ? sex : 'u');
// A person's tile. A name with no Vietnamese surname key (a reference tree with no surname, e.g. "Thiên hoàng Jimmu" in the
// Japan imperial line) shows the family's own crest (its emblem, else its han: 菊), not the first letter of the name.
// Normal surnames are unchanged: the fallback needs the surname and the family's name both missing from SURNAME_HAN.
export const noSurnameKey = (s, famName) => !!s && !SURNAME_HAN[s] && !SURNAME_HAN[famShort(famName)];
export function surnameTile(name) {
  const s = surnameOf(name); const fam = S.familyMeta(S.curFamily());
  if (fam && noSurnameKey(s, fam.name) && (fam.han || fam.has_emblem)) return familyCrest(fam, 'md');
  return surnameTileOf(s);
}
// The same crest for a surname already cut out of a name (clan.js: a family's surname, e.g. "Âu Dương"). han: the family's own Hán name, if set.
export function surnameTileOf(s, { size = 'md', han = '' } = {}) {
  let bg = SURNAME_FIXED[s];
  if (!bg) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; bg = SURNAME_PALETTE[h % SURNAME_PALETTE.length]; }
  const ch = han || SURNAME_HAN[s] || (s ? s[0].toUpperCase() : '?');
  return `<span class="crest-sq crest-${size}" aria-hidden="true" style="background:${bg}"><span class="crest-ch" lang="zh-Hant">${esc(ch)}</span></span>`;
}
// A family's crest (f: family record with id, name, han, has_emblem, emblem_v): its emblem image when it has one, else the
// colored tile of its clan surname ("Họ Dương" -> Dương). size as in surnameTileOf.
export function familyCrest(f, size = 'md') {
  if (f?.has_emblem) return `<span class="crest-sq crest-${size} crest-img" aria-hidden="true">${famCrest(f)}</span>`;
  return surnameTileOf(famShort(String(f?.name || '')).trim(), { size, han: f?.han || '' });
}
export const CHEV_SVG = '<svg class="calm-c" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
// "Xem thêm" at the end of a list: one full-width tertiary button (48 px). Native <details>: it opens the hidden part in
// place with no script, assistive tech announces expanded / collapsed, and the open button reads "Thu gọn".
// Used by lists that fold their tail (Xem thêm N). label: plain text; body: HTML.
const CHEV_DOWN = '<svg class="ic more-chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
// disc (Thêm chi tiết, forms): the same fold with a summary line that, while closed, lists the hidden fields that hold a
// value ("Âm lịch 15/8 · 2 ảnh · 1 nguồn"); see discRefresh. open: start open (a hidden field has a value or an error).
export const moreFold = (label, body, open = false, { disc = false } = {}) => `<details class="more-fold${disc ? ' disc' : ''}"${open ? ' open' : ''}${disc ? ' data-disc' : ''}><summary class="btn ter more-sum"><span class="more-closed">${esc(label)}${disc ? '<span class="disc-sum" data-disc-sum></span>' : ''}</span><span class="more-open">Thu gọn</span>${CHEV_DOWN}</summary><div class="more-body">${body}</div></details>`;
// Thêm chi tiết: a part is a field wrapper with data-disc-part="<label>" (its input's value shown as "<label> <value>"),
// or with data-disc-count="<row selector>" and data-disc-unit="<unit>" (the rows inside: "2 ảnh"). Only the text of the
// summary is written, and only when it changes (the observer in discWire sees the form's own changes, not this one).
export function discRefresh(root) {
  root.querySelectorAll('[data-disc]').forEach((d) => {
    const sum = d.querySelector(':scope > summary [data-disc-sum]'); if (!sum) return;
    const parts = [...d.querySelectorAll('[data-disc-part],[data-disc-count]')].filter((el) => el.closest('[data-disc]') === d).map((el) => {
      if (el.dataset.discCount) return discCount(el.querySelectorAll(el.dataset.discCount).length, el.dataset.discUnit);
      const f = el.matches('input,textarea,select') ? el : el.querySelector('input,textarea,select');
      return discPart(el.dataset.discPart, f ? f.value : '');
    });
    const text = discSummary(parts); const next = text ? ` · ${text}` : '';
    if (sum.textContent !== next) sum.textContent = next;
  });
}
// Keeps the summary current while the form changes (typing, a photo added, a source removed). Native details open and
// close with no script; this only refreshes the text. Call once per rendered form.
export function discWire(root) {
  if (!root.querySelector('[data-disc]')) return;
  const again = () => discRefresh(root);
  discRefresh(root);
  root.addEventListener('input', again); root.addEventListener('change', again);
  new MutationObserver(again).observe(root, { childList: true, subtree: true });
}
// A field with a validation error (aria-invalid="true") must not stay hidden: its fold opens.
export function discOpenErr(root) {
  root.querySelectorAll('[data-disc]').forEach((d) => { if (d.querySelector('[aria-invalid="true"]')) d.open = true; });
}
// The ghost row: a fold drawn as a person row (the same height and indent), a dashed tile with up to 3 overlapping mini
// crests of the folded people, the closed text in muted type, and a chevron that turns when open (the text then reads
// "Thu gọn"). Native details: the hidden part (body, HTML) opens in place. Shared by every fold of people.
//   closed: text when shut. tiles: the surnames of the folded people (up to 3 are drawn). open: start open.
// openLabel: the closed row's text when open (default "Thu gọn"), e.g. "Ẩn 2 đời giữa" for "Hiện 2 đời giữa".
// lead: an icon (html) in place of the emblem tiles, for a plain toggle row.
export const ghostRow = ({ closed, openLabel = 'Thu gọn', tiles = [], lead = '', body = '', open = false }) => `<details class="ghost"${open ? ' open' : ''}><summary class="calm ghost-row">${tiles.length ? `<span class="ghost-tile" aria-hidden="true">${tiles.slice(0, 3).map((s) => surnameTileOf(s, { size: 'sm' })).join('')}</span>` : lead ? `<span class="ghost-lead" aria-hidden="true">${lead}</span>` : ''}<span class="calm-t"><b class="calm-n ghost-n"><span class="gh-closed">${esc(closed)}</span><span class="gh-open">${esc(openLabel)}</span></b></span><svg class="calm-c gh-chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></summary>${body ? `<div class="ghost-body">${body}</div>` : ''}</details>`;
// The one list row (people, relations, menus, settings, pickers). A link when href is set, else a button (attrs: data-* or id).
//   icon: svg HTML (the caller's icon()), or tile: surnameTile HTML. title: plain text. subtitle: HTML the caller has escaped.
//   trailing: 'chevron' (default), 'none', or HTML the caller built. badge: HTML (a count) placed after the title.
//   dense: menu rows (10 px padding, no 56 px minimum). danger: red text. ghost: the add row (accent text, no divider).
// action: optional HTML of ONE trailing button (calmAct) placed next to the row as a sibling, never inside it; then no chevron.
export const calmRow = ({ href = '', attrs = '', icon = '', tile = '', title, subtitle = '', badge = '', trailing = 'chevron', dense = false, danger = false, ghost = false, action = '', sex = '' }) => {
  if (action && trailing === 'chevron') trailing = 'none';
  const cls = `calm${dense ? ' dense' : ''}${danger ? ' danger' : ''}${ghost ? ' ghost' : ''}`;
  const inner = `${icon || tile}<span class="calm-t"><b class="calm-n">${esc(title)}${sexMark(sex)}${badge}</b>${subtitle ? `<span class="calm-s">${subtitle}</span>` : ''}</span>${trailing === 'chevron' ? CHEV_SVG : trailing === 'none' ? '' : trailing}`;
  const row = href ? `<a class="${cls}" href="${esc(href)}" ${attrs}>${inner}</a>` : `<button class="${cls}" type="button" ${attrs}>${inner}</button>`;
  return action ? `<div class="calm-row">${row}${action}</div>` : row;
};
// The one icon-only button (conv §36): an icon from CI, with aria-label and title (the desktop label) from label. attrs: data-*.
// Local CI key -> REIKA DS ICONS name (icon-map.md). Keys not here keep the local svg in an rds-ibtn button.
const DS_ICON = { plus: 'add', filter: 'filter', close: 'close', search: 'search', share: 'share', pencil: 'edit', more: 'overflow-menu-horizontal', chevR: 'chevron-right',
  star: 'star', starOn: 'star-filled', check: 'checkmark', sun: 'sun', moon: 'moon', gear: 'settings', switcher: 'switcher', tree: 'tree-view-alt', book: 'book', map: 'map', gio: 'calendar', chart: 'chart-bar', flag: 'flag', dl: 'download', chevL: 'chevron-left', user: 'user', sheet: 'document' };
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// attrs: the caller's data-* string; the DS helper takes an object and escapes values again, so decode them first.
const attrObj = (s) => Object.fromEntries([...String(s).matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], unesc(m[2])]));
export const iconButton = ({ icon, label, attrs = '', size = 16 }) => (DS_ICON[icon]
  ? dsIconButton({ label, icon: DS_ICON[icon], attrs: attrObj(attrs) })
  : `<button type="button" class="rds-ibtn" aria-label="${esc(label)}" title="${esc(label)}" ${attrs}>${cic(icon, size)}</button>`);
// The trailing icon button of a calmRow (44 px, DS icon-button look). attrs carries data-* for the delegated handler; cls adds a size hook (cs-act: 48 px).
export const calmAct = ({ icon, label, attrs = '', cls = '' }) => `<button type="button" class="calm-act${cls ? ' ' + cls : ''}" aria-label="${esc(label)}" title="${esc(label)}" ${attrs}>${icon}</button>`;
// The app's anchored more-menu (the three-dot button), on the DS openMenu (web/vendor/reika-ds menu-controller.js).
// popMenu(anchor, items, note, { title }): items are [label, fn, danger?, attrs?]. label is plain text (the DS escapes
// it), fn runs on pick, attrs is an object of data-* attributes, danger marks a red row with a divider above it (not
// on the first row). note is html shown under the list (the tree legend). The DS does the rest: a second tap on the
// same trigger closes it (toggle), Escape and a tap outside close it, Escape and a pick return focus to the trigger,
// the first item gets focus, and the trigger gets aria-expanded and aria-controls.
let activeMenu = null; // the DS handle { el, close } of the open menu
const menuItem = ([label, fn, danger = false, attrs = {}], i) => ({
  label, onSelect: () => fn(), attrs, tone: danger ? 'danger' : undefined, divider: Boolean(danger) && i > 0,
});
export function closeMenu({ focus = false } = {}) {
  const cur = activeMenu; activeMenu = null;
  if (cur) cur.close({ focus });
}
export function popMenu(anchor, items, note = '', { title = '' } = {}) {
  const h = openDsMenu(anchor, { title, items: items.map(menuItem) });
  activeMenu = h;
  if (!h) return null; // this tap closed the open menu
  if (note) h.el.insertAdjacentHTML('beforeend', `<div class="rds-menu__label">${note}</div>`);
  anchor.setAttribute('aria-haspopup', 'menu');
  return h.el;
}
// Sticky toolbars (.lbar / .stk / .ptabs): data-stuck while pinned under the header stack (the top bar, plus the P1c
// stripe while shown), for the divider only. One IntersectionObserver per stick line (the stack, or the stack + tab bar:
// a toolbar under .ptabs sticks at --sticky-top); new toolbars are picked up as pages render. The lines move with the
// stack, so every observer is rebuilt on 'stack-change' (app.js syncPnote).
if (typeof window !== 'undefined' && typeof IntersectionObserver === 'function' && typeof MutationObserver === 'function') {
  const SEL = '.lbar,.stk,.ptabs';
  const stackPx = () => { const p = document.getElementById('pnote'); const last = p && !p.hidden ? p : document.querySelector('.cbar'); return last ? last.getBoundingClientRect().bottom : 0; };
  const ios = new Map(); // stick line (px) -> IntersectionObserver
  const lineOf = (el) => { const t = parseFloat(getComputedStyle(el).top); return Math.ceil(Number.isFinite(t) && t > 0 ? t : stackPx()); };
  const observerFor = (line) => {
    if (!ios.has(line)) ios.set(line, new IntersectionObserver((es) => {
      for (const e of es) e.target.toggleAttribute('data-stuck', e.intersectionRatio < 1 && e.boundingClientRect.top <= e.rootBounds.top + 1);
    }, { rootMargin: `-${line + 1}px 0px 0px 0px`, threshold: [1] }));
    return ios.get(line);
  };
  const watch = (el) => observerFor(lineOf(el)).observe(el);
  window.addEventListener('stack-change', () => { if (!ios.size) return; for (const io of ios.values()) io.disconnect(); ios.clear(); for (const el of document.querySelectorAll('[data-stk]')) watch(el); });
  const scan = (root) => { if (!root?.querySelectorAll) return; const list = root.matches?.(SEL) ? [root, ...root.querySelectorAll(SEL)] : root.querySelectorAll(SEL); for (const el of list) if (!el.dataset.stk) { el.dataset.stk = '1'; watch(el); } };
  const start = () => { scan(document); new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n); }).observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
}
