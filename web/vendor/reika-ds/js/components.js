// REIKA DS web helpers: plain-JS functions that return HTML strings for apps without React (server-rendered pages,
// build-free PWAs). One component per pattern; variants and show options instead of copies (conv §36).
// Every text option is escaped; pass markup built by another helper with raw(). Styles: web.css (tokens only).
import { attrs, content, cx, esc, has, icon, isRaw, raw, safeHref } from './html.js';

// ---------------------------------------------------------------------------------------------------------------
// iconButton: 44px square icon button with an accessible name. Used alone, in toolbars and as a row action.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ label: string, icon: string, tone?: 'default'|'primary'|'danger', pressed?: boolean,
 *   expanded?: boolean, controls?: string, haspopup?: 'menu'|'dialog', attrs?: object, cls?: string }} o
 */
export function iconButton(o) {
  if (!o || !o.label) throw new Error('rds: iconButton needs a label (accessible name)');
  const a = {
    type: 'button',
    class: cx('rds-ibtn', { [`rds-ibtn--${o.tone}`]: o.tone && o.tone !== 'default' }, o.cls),
    'aria-label': o.label,
    title: o.label,
    'aria-pressed': o.pressed === undefined ? undefined : String(Boolean(o.pressed)),
    'aria-haspopup': o.haspopup,
    'aria-expanded': o.haspopup ? String(Boolean(o.expanded)) : undefined,
    'aria-controls': o.controls,
    ...(o.attrs || {}),
  };
  return `<button${attrs(a)}>${icon(o.icon)}</button>`;
}

// ---------------------------------------------------------------------------------------------------------------
// tag: short label. Tones carry meaning with a border and a dot, never colour alone (text stays primary).
// ---------------------------------------------------------------------------------------------------------------
const TONES = ['gray', 'info', 'success', 'warning', 'error', 'accent', 'caution'];
// Kind names (ok, warn, err, grey) map to the same tones as the React StatusTag.
const TONE_ALIAS = { ok: 'success', warn: 'warning', err: 'error', grey: 'gray' };
/** Removable tag: the × button has an accessible name (remove.label) and posts/clicks as the caller's markup says. */
function removeButton(r) {
  if (!r || !r.label) throw new Error('rds: tag remove needs a label (accessible name of the × button)');
  return `<button${attrs({ type: 'button', class: 'rds-tag__remove', 'aria-label': r.label, title: r.label, ...(r.attrs || {}) })}>${icon('close', 'rds-tag__remove-icon')}</button>`;
}

/**
 * @param {string|object} text
 * @param {{ tone?: string, size?: 'sm'|'md', as?: 'span'|'button', pressed?: boolean, attrs?: object,
 *   person?: { name: string, src?: string }, remove?: { label: string, attrs?: object } }} [o]
 *   tone: gray|info|success|warning|error|accent|caution (or kind names ok|warn|err|grey). person: a chip with an avatar lead.
 *   remove: adds the × button (aria-label = remove.label). Its attrs go on the button (e.g. data-rds-remove).
 */
export function tag(text, o = {}) {
  const named = TONE_ALIAS[o.tone] || o.tone;
  const tone = TONES.includes(named) ? named : 'gray';
  const size = o.size === 'sm' ? 'sm' : 'md';
  const cls = cx('rds-tag', `rds-tag--${tone}`, `rds-tag--${size}`);
  if (o.person) {
    const lead = avatar(o.person.name, { size: 'sm', src: o.person.src });
    const removeBtn = o.remove ? removeButton(o.remove) : '';
    return `<span${attrs({ class: cx(cls, 'rds-tag--person'), ...(o.attrs || {}) })}>${lead}${content(text)}${removeBtn}</span>`;
  }
  if (o.remove) {
    return `<span${attrs({ class: cx(cls, 'rds-tag--removable'), ...(o.attrs || {}) })}>${content(text)}${removeButton(o.remove)}</span>`;
  }
  if (o.as === 'button') {
    const a = { type: 'button', class: cx(cls, 'rds-tag--button'), 'aria-pressed': o.pressed === undefined ? undefined : String(Boolean(o.pressed)), ...(o.attrs || {}) };
    return `<button${attrs(a)}>${content(text)}</button>`;
  }
  return `<span${attrs({ class: cls, ...(o.attrs || {}) })}>${content(text)}</span>`;
}

// ---------------------------------------------------------------------------------------------------------------
// listItem: one item in a list. Variants: row | card | compact | tree | table-row | ghost.
// One link per item (the whole item) plus at most one trailing action; never nested interactive elements.
// ---------------------------------------------------------------------------------------------------------------
const VARIANTS = ['row', 'card', 'compact', 'tree', 'table-row', 'ghost'];
/** Attributes for an element that also has a class: an object goes through attrs(); a string is raw, caller-trusted markup. */
function tagAttrs(base, extra) {
  if (typeof extra === 'string') return `${attrs(base)} ${extra.trim()}`.trimEnd();
  return attrs({ ...base, ...(extra || {}) });
}

/**
 * @param {{ title: string|object, href?: string, meta?: any, leading?: object, badges?: any, trailing?: any,
 *   action?: object|null, variant?: string, depth?: number, muted?: boolean, current?: boolean,
 *   show?: { leading?: boolean, meta?: boolean, badges?: boolean, trailing?: boolean, chevron?: boolean },
 *   cells?: any[], attrs?: object|string, linkAttrs?: object, chevron?: boolean, density?: 'dense',
 *   tone?: 'danger' }} o
 *  action: an iconButton() options object (rendered as a sibling of the link) or raw() markup.
 *  attrs: an object (escaped) or a string (raw markup, trusted by the caller, e.g. 'data-rvx aria-expanded="false"').
 *  chevron: true shows the chevron even without href (a row that opens a sheet or menu).
 *  density: 'dense' tightens the padding. tone: 'danger' colours the title. variant 'ghost': accent text, no divider.
 */
export function listItem(o) {
  const variant = VARIANTS.includes(o.variant) ? o.variant : 'row';
  const show = { leading: true, meta: true, badges: true, trailing: true, chevron: undefined, ...(o.show || {}) };
  const action = o.action ? (isRaw(o.action) ? content(o.action) : iconButton({ ...o.action, cls: cx('rds-item__action', o.action.cls) })) : '';
  const chevron = o.chevron === true
    ? show.chevron !== false
    : show.chevron === undefined ? Boolean(o.href) && !action : show.chevron && Boolean(o.href);
  const depth = Math.max(0, Math.min(12, Number(o.depth) || 0));
  const cls = cx('rds-item', `rds-item--${variant}`, {
    'rds-item--muted': o.muted,
    'rds-item--action': action,
    'rds-item--dense': o.density === 'dense',
    'rds-item--danger': o.tone === 'danger',
    'rds-item--tile': o.leadingTile,
    'rds-item--select': o.select,
    'rds-item--disclosure': o.disclosure,
    [`rds-item--d${depth}`]: variant === 'tree',
  });
  // select: a native checkbox before the row (never inside the link). Checked state is the checkbox's own.
  const check = o.select
    ? `<input${attrs({ type: 'checkbox', class: 'rds-item__check', id: o.select.id, name: o.select.name, value: o.select.value, checked: Boolean(o.select.checked), disabled: Boolean(o.select.disabled), 'aria-label': o.select.label })}>`
    : '';

  if (variant === 'table-row') {
    const cells = (o.cells || []).map((c) => `<td class="rds-item__cell">${content(c)}</td>`).join('');
    const title = o.href ? `<a${attrs({ class: 'rds-item__hit', href: safeHref(o.href), ...(o.linkAttrs || {}) })}>${content(o.title)}</a>` : content(o.title);
    return `<tr${tagAttrs({ class: cls }, o.attrs)}><th scope="row" class="rds-item__cell rds-item__cell--title">${title}</th>${cells}${action ? `<td class="rds-item__cell rds-item__cell--action">${action}</td>` : ''}</tr>`;
  }

  const body = [
    show.leading && has(o.leading) ? `<span class="rds-item__leading">${content(o.leading)}</span>` : '',
    `<span class="rds-item__main"><span class="rds-item__title">${content(o.title)}${show.badges && has(o.badges) ? ` <span class="rds-item__badges">${content(o.badges)}</span>` : ''}</span>`,
    show.meta && has(o.meta) ? `<span class="rds-item__meta">${content(o.meta)}</span>` : '',
    '</span>',
    show.trailing && has(o.trailing) ? `<span class="rds-item__trailing">${content(o.trailing)}</span>` : '',
    chevron ? icon('chevron-right', 'rds-item__chevron') : '',
  ].join('');
  // disclosure: a native details/summary row; the summary is the row, the disclosure text opens below it.
  if (o.disclosure) {
    return `<li${tagAttrs({ class: cls }, o.attrs)}>${check}<details class="rds-item__disc"><summary class="rds-item__hit rds-item__hit--static">${body}</summary><div class="rds-item__more">${content(o.disclosure)}</div></details>${action}</li>`;
  }
  // as: 'button' is an action row (form or summary, e.g. Sign out): a real button, same visuals, keyboard and focus.
  const hit = o.as === 'button'
    ? `<button${attrs({ type: 'button', class: 'rds-item__hit rds-item__hit--button', ...(o.linkAttrs || {}) })}>${body}</button>`
    : o.href
      ? `<a${attrs({ class: 'rds-item__hit', href: safeHref(o.href), 'aria-current': o.current ? 'page' : undefined, ...(o.linkAttrs || {}) })}>${body}</a>`
      : `<div class="rds-item__hit rds-item__hit--static">${body}</div>`;
  return `<li${tagAttrs({ class: cls }, o.attrs)}>${check}${hit}${action}</li>`;
}

/**
 * itemGroup: a group header with an expand toggle (native details, works without JS) over a list of items.
 * @param {{ title: string, count?: number|string, items: string, expanded?: boolean }} o  items: raw markup (a list() or listItem() string, trusted)
 */
export function itemGroup(o) {
  const count = has(o.count) ? ` <span class="rds-item__count">${esc(o.count)}</span>` : '';
  return `<li class="rds-item-group"><details class="rds-item-group__fold"${o.expanded === false ? '' : ' open'}><summary class="rds-item-group__summary"><span class="rds-item__title">${esc(o.title)}${count}</span>${icon('chevron-down', 'rds-item__caret')}</summary><ul class="rds-item-group__items">${o.items || ''}</ul></details></li>`;
}

/** List wrapper for listItem(): <ul> for row/card/compact/tree, <table> for table-row (with optional head). */
export function list(items, o = {}) {
  const variant = VARIANTS.includes(o.variant) ? o.variant : 'row';
  const html = items.map((i) => (typeof i === 'string' ? i : listItem({ variant, ...i }))).join('');
  if (variant === 'table-row') {
    const head = o.head ? `<thead><tr>${o.head.map((h) => `<th scope="col" class="rds-item__cell">${esc(h)}</th>`).join('')}</tr></thead>` : '';
    return `<table${attrs({ class: 'rds-list rds-list--table-row', 'aria-label': o.label })}>${head}<tbody>${html}</tbody></table>`;
  }
  return `<ul${attrs({ class: cx('rds-list', `rds-list--${variant}`), 'aria-label': o.label })}>${html}</ul>`;
}

// ---------------------------------------------------------------------------------------------------------------
// section: titled block. Variants: card (layer background + border) | plain. Optional count, toolbar slot,
// fold (native <details>, so it works without JS) and footer.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ title?: string, body: any, count?: number|string, toolbar?: object, footer?: any,
 *   variant?: 'card'|'plain', level?: 2|3|4, fold?: { open?: boolean }, id?: string, attrs?: object,
 *   untitled?: boolean, label?: string }} o
 *   untitled: no heading; label (optional) names the region for screen readers.
 */
export function section(o) {
  const level = [2, 3, 4].includes(o.level) ? o.level : 2;
  const variant = o.variant === 'plain' ? 'plain' : 'card';
  // untitled: no heading (the body stands alone, same box and padding). Use for a block the page already labels.
  if (o.untitled) {
    return `<section${attrs({ class: cx('rds-section', `rds-section--${variant}`, 'rds-section--untitled'), id: o.id, 'aria-label': o.label, ...(o.attrs || {}) })}>${has(o.toolbar) ? `<div class="rds-section__toolbar">${content(o.toolbar)}</div>` : ''}<div class="rds-section__body">${content(o.body)}</div>${has(o.footer) ? `<div class="rds-section__footer">${content(o.footer)}</div>` : ''}</section>`;
  }
  const count = has(o.count) ? ` <span class="rds-section__count">${esc(o.count)}</span>` : '';
  const head = `<h${level} class="rds-section__title">${esc(o.title)}${count}</h${level}>`;
  const inner = `${has(o.toolbar) ? `<div class="rds-section__toolbar">${content(o.toolbar)}</div>` : ''}<div class="rds-section__body">${content(o.body)}</div>${has(o.footer) ? `<div class="rds-section__footer">${content(o.footer)}</div>` : ''}`;
  const cls = cx('rds-section', `rds-section--${variant}`, { 'rds-section--fold': o.fold });
  const a = { class: cls, id: o.id, ...(o.attrs || {}) };
  if (o.fold) {
    return `<section${attrs(a)}><details class="rds-section__fold"${o.fold.open ? ' open' : ''}><summary class="rds-section__summary">${head}${icon('chevron-down', 'rds-section__caret')}</summary>${inner}</details></section>`;
  }
  return `<section${attrs(a)}><header class="rds-section__head">${head}</header>${inner}</section>`;
}

// ---------------------------------------------------------------------------------------------------------------
// toolbar: search field plus icon buttons on one line; the search takes the free space.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ search?: { label: string, placeholder?: string, value?: string, name?: string, id?: string },
 *   actions?: Array<object>, sticky?: boolean, count?: string, attrs?: object,
 *   id?: string, filters?: any, filterCount?: number, filterSheetId?: string, chips?: Array<{ label: string, href: string }>,
 *   clear?: { href: string }, labels?: { filter?: string, clear?: string, active?: string, done?: string } }} o
 *  actions: iconButton() option objects or raw() markup.
 *  filters: the inline filter controls (raw markup, each control with its own label). Below 42rem (toolbarController
 *    adds rds-tbar--phone) they move into a sheet behind a Filter button with filterCount as a badge.
 *    filterSheetId: id of that sheet (default '<toolbar id>-filters', or 'rds-tbar-filters' when the toolbar has no id).
 *  chips: active filters, one link each (href removes it); clear: the Clear filters link (shown with chips).
 *  Links work without JS; the sheet needs sheetController and the phone move needs toolbarController.
 */
export function toolbar(o = {}) {
  const s = o.search;
  const L = { filter: 'Filter', clear: 'Clear filters', active: 'Active filters', done: 'Done', ...(o.labels || {}) };
  const search = s
    ? `<label class="rds-tbar__search">${icon('search', 'rds-tbar__search-icon')}<span class="rds-vh">${esc(s.label)}</span><input${attrs({ type: 'search', class: 'rds-tbar__input', name: s.name, id: s.id, value: s.value, placeholder: s.placeholder, autocomplete: 'off' })}></label>`
    : '';
  const hasFilters = has(o.filters);
  const sheetId = o.filterSheetId || (o.attrs && o.attrs.id ? `${o.attrs.id}-filters` : 'rds-tbar-filters');
  const count = o.filterCount > 0 ? `<span class="rds-tbar__badge">${esc(o.filterCount)}</span>` : '';
  const filterBtn = hasFilters
    ? `<button${attrs({ type: 'button', class: 'rds-btn rds-btn--outline rds-tbar__filter', 'data-rds-open': sheetId, 'aria-haspopup': 'dialog' })}>${icon('filter')}<span>${esc(L.filter)}</span>${count}</button>`
    : '';
  const actions = (o.actions || []).map((a) => (isRaw(a) ? content(a) : iconButton(a))).join('');
  const countText = has(o.count) ? `<p class="rds-tbar__count">${esc(o.count)}</p>` : '';
  const chips = (o.chips || []).map((c) => `<a${attrs({ class: 'rds-chip', href: safeHref(c.href) })}>${esc(c.label)}</a>`).join('');
  const chipRow = (o.chips || []).length
    ? `<div class="rds-tbar__chips" role="group" aria-label="${esc(L.active)}">${chips}${o.clear ? `<a${attrs({ class: 'rds-btn rds-btn--ghost rds-tbar__clear', href: safeHref(o.clear.href) })}>${esc(L.clear)}</a>` : ''}</div>`
    : '';
  const filterHome = hasFilters ? `<div class="rds-tbar__home"><div class="rds-tbar__filters">${content(o.filters)}</div></div>` : '';
  const sheetPart = hasFilters
    ? sheet({ id: sheetId, title: L.filter, body: raw(`<div class="rds-tbar__sheet-body"></div>`), actions: raw(button(L.done, { attrs: { 'data-rds-close': true } })), class: 'rds-tbar__sheet' })
    : '';
  return `<div${attrs({ class: cx('rds-tbar', { 'rds-tbar--sticky': o.sticky }), id: o.id, role: 'search', 'data-rds-toolbar': true, ...(o.attrs || {}) })}><div class="rds-tbar__row">${search}${filterBtn}${actions ? `<div class="rds-tbar__actions">${actions}</div>` : ''}</div>${filterHome}${chipRow}${countText}${sheetPart}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// menu: pop-up menu markup. The trigger is any iconButton with haspopup:'menu' and controls:<menu id>.
// Behaviour (toggle, Escape, outside click, placement) is in menu-controller.js.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ id: string, label?: string, items: Array<{ label: string, value?: string, href?: string,
 *   tone?: 'default'|'danger', disabled?: boolean, attrs?: object, divider?: boolean,
 *   type?: 'radio'|'checkbox', checked?: boolean }> }} o
 *   attrs: escaped attributes on the row (e.g. data-act). divider: a separator line before the row.
 *   type radio / checkbox: role menuitemradio / menuitemcheckbox with aria-checked and a check mark (checked = state).
 */
export function menu(o) {
  if (!o.id) throw new Error('rds: menu needs an id (the trigger points at it with aria-controls)');
  const head = has(o.label) ? `<p class="rds-menu__label" aria-hidden="true">${esc(o.label)}</p>` : '';
  return `<div${attrs({ class: 'rds-menu', id: o.id, role: 'menu', 'aria-label': o.label, hidden: true })}>${head}${menuItems(o.items)}</div>`;
}

/** Menu rows for menu() and openMenu(): label escaped, attrs escaped, tone danger, divider = separator before the row.
 *  type 'radio' | 'checkbox': role menuitemradio / menuitemcheckbox, aria-checked from checked, and a check mark (kept in
 *  place when unchecked so the labels line up). */
export function menuItems(items) {
  return items
    .map((it) => {
      const sep = it.divider ? '<div class="rds-menu__sep" role="separator"></div>' : '';
      const kind = it.type === 'radio' || it.type === 'checkbox' ? it.type : null;
      const cls = cx('rds-menu__item', { 'rds-menu__item--danger': it.tone === 'danger', 'rds-menu__item--checkable': kind });
      const role = kind ? `menuitem${kind}` : 'menuitem';
      const checkState = kind ? { 'aria-checked': it.checked ? 'true' : 'false' } : {};
      const check = kind ? icon('checkmark', 'rds-menu__check') : '';
      const extra = it.attrs || {};
      if (it.href) return `${sep}<a${attrs({ class: cls, role, href: safeHref(it.href), tabindex: '-1', ...checkState, ...extra })}>${check}${esc(it.label)}</a>`;
      return `${sep}<button${attrs({ type: 'button', class: cls, role, 'data-value': it.value, disabled: Boolean(it.disabled), tabindex: '-1', ...checkState, ...extra })}>${check}${esc(it.label)}</button>`;
    })
    .join('');
}

// ---------------------------------------------------------------------------------------------------------------
// sheet / confirm: native <dialog> as a bottom sheet; full width on phones, capped and centred when wide (fluid).
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ id: string, title: string, body: any, actions?: any, closeLabel?: string, attrs?: object, class?: string,
 *   placement?: 'panel'|'bottom', size?: 'sm', halves?: boolean, submit?: boolean }} o
 *   class: extra classes added to the dialog (the rds-sheet-d class always stays).
 *   placement 'panel': a right-hand panel from md (42rem) up, full screen below. Default: the bottom sheet.
 *   size 'sm': the narrow width. halves: the footer's buttons share the row equally (two-button footer).
 *   submit: adds the error slot (.rds-sheet-d__error, role alert) above the footer; sheetController fills it when a
 *   data-rds-submit handler throws. The footer (actions) stays pinned; only the body scrolls.
 *   Without these options the markup is the same as before 0.5.
 */
export function sheet(o) {
  if (!o.id) throw new Error('rds: sheet needs an id');
  const titleId = `${o.id}-title`;
  const cls = cx('rds-sheet-d', {
    'rds-sheet-d--panel': o.placement === 'panel',
    'rds-sheet-d--sm': o.size === 'sm',
  }, o.class);
  const err = o.submit ? `<p class="rds-sheet-d__error" role="alert" hidden></p>` : '';
  const footCls = cx('rds-sheet-d__actions', { 'rds-sheet-d__actions--halves': o.halves });
  return `<dialog${attrs({ class: cls, id: o.id, 'aria-labelledby': titleId, ...(o.attrs || {}) })}><div class="rds-sheet-d__panel"><header class="rds-sheet-d__head"><h2 class="rds-sheet-d__title" id="${esc(titleId)}">${esc(o.title)}</h2>${iconButton({ label: o.closeLabel || 'Close', icon: 'close', attrs: { 'data-rds-close': true } })}</header><div class="rds-sheet-d__body">${content(o.body)}</div>${err}${has(o.actions) ? `<footer class="${footCls}">${content(o.actions)}</footer>` : ''}</div></dialog>`;
}

/**
 * Confirm dialog markup: a sheet with a message, an optional note callout, an optional type-to-confirm input,
 * an optional reason textarea, an error slot (hidden) and two buttons (cancel, confirm).
 * danger:true marks a destructive action (alertdialog, red confirm button). Behaviour (showing, gating, pending
 * state, closing, focus) is in openConfirm() (confirm.js); this function only renders markup.
 * @param {{ id: string, title: string, message?: any, note?: any, danger?: boolean, role?: 'dialog'|'alertdialog',
 *   initialFocus?: 'cancel'|'confirm'|'heading', confirmLabel?: string, cancelLabel?: string, errorText?: string,
 *   typeToConfirm?: { value: string, label?: string }, reason?: { label?: string, min?: number, max?: number },
 *   noteTone?: 'info'|'danger' }} o
 *   note: text or raw() markup, shown as a callout with role=note. Text options are escaped unless raw().
 *   noteTone: 'info' (default) or 'danger' (error colour on the note's left border and text, like an inline error).
 *   typeToConfirm.value is compared with the typed text after trim, NFC and lower-casing.
 *   reason.min (default 3) and reason.max (default 500) bound the trimmed length of the reason.
 */
export function confirm(o) {
  if (!o || !o.id) throw new Error('rds: confirm needs an id');
  const role = o.role === 'dialog' || o.role === 'alertdialog' ? o.role : o.danger ? 'alertdialog' : 'dialog';
  const typeId = `${o.id}-type`;
  const reasonId = `${o.id}-reason`;
  const reasonMin = o.reason ? (o.reason.min ?? 3) : 0;
  const gated = Boolean(o.typeToConfirm) || reasonMin > 0; // OK starts disabled; the page script enables it
  const note = has(o.note) ? `<div${attrs({ class: cx('rds-confirm__note', { 'rds-confirm__note--danger': o.noteTone === 'danger' }), role: 'note' })}>${content(o.note)}</div>` : '';
  const typeField = o.typeToConfirm
    ? `<div class="rds-confirm__field"><label class="rds-confirm__label" for="${esc(typeId)}">${esc(o.typeToConfirm.label || 'Type to confirm')}</label><input${attrs({ type: 'text', class: 'rds-confirm__input rds-field__input', id: typeId, autocomplete: 'off', spellcheck: 'false', 'data-rds-type': true })}></div>`
    : '';
  const reasonField = o.reason
    ? `<div class="rds-confirm__field"><label class="rds-confirm__label" for="${esc(reasonId)}">${esc(o.reason.label || 'Reason')}</label><textarea${attrs({ class: 'rds-confirm__textarea rds-field__input', id: reasonId, rows: 3, maxlength: o.reason.max ?? 500, 'data-rds-reason': true })}></textarea></div>`
    : '';
  const body = `<p class="rds-sheet-d__text">${content(o.message)}</p>${note}${typeField}${reasonField}<p class="rds-confirm__error" role="alert" hidden></p>`;
  const ok = `<button${attrs({ type: 'button', class: cx('rds-btn', o.danger ? 'rds-btn--danger' : 'rds-btn--primary'), 'data-rds-confirm': true, 'data-danger': o.danger ? true : undefined, disabled: gated ? true : undefined })}>${esc(o.confirmLabel || 'OK')}</button>`;
  const cancel = `<button${attrs({ type: 'button', class: 'rds-btn rds-btn--ghost', 'data-rds-close': true })}>${esc(o.cancelLabel || 'Cancel')}</button>`;
  const dialogAttrs = { role, 'data-initial-focus': o.initialFocus };
  return sheet({ id: o.id, title: o.title, closeLabel: o.cancelLabel, body: raw(body), actions: raw(cancel + ok), attrs: dialogAttrs });
}

// ---------------------------------------------------------------------------------------------------------------
// infoTip: ⓘ toggletip for "why / what does this mean" help (conv §36: no hover-only help). Tap or click opens a
// small popover; a second tap, Escape or a tap outside closes it and Escape returns focus to the trigger.
// Behaviour is in menu-controller.js (data-rds-toggletip). Put one-line helper text on the page; use this for detail.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {string|object} text  popover content (escaped; pass raw() for markup)
 * @param {{ id: string, label: string, attrs?: object }} o  id: popover id; label: accessible name of the ⓘ button
 */
export function infoTip(text, o = {}) {
  if (!o.id) throw new Error('rds: infoTip needs an id (the trigger points at the popover with aria-controls)');
  if (!o.label) throw new Error('rds: infoTip needs a label (the accessible name of the ⓘ button)');
  const btn = `<button${attrs({ type: 'button', class: 'rds-tip__btn', 'aria-label': o.label, title: o.label, 'aria-expanded': 'false', 'aria-controls': o.id, 'data-rds-toggletip': true })}>${icon('information', 'rds-tip__icon')}</button>`;
  const pop = `<span${attrs({ class: 'rds-tip__pop', id: o.id, hidden: true })}>${content(text)}</span>`;
  return `<span${attrs({ class: 'rds-tip', ...(o.attrs || {}) })}>${btn}${pop}</span>`;
}

// ---------------------------------------------------------------------------------------------------------------
// timelineItem: one entry on a timeline. Variants: card (personal/family event) | band (a span, e.g. a reign)
// | quiet (context row, e.g. a historical event). The date column shows the year and an optional age line.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ date: string, sub?: string, title: any, kind?: any, body?: any, tag?: any, href?: string,
 *   variant?: 'card'|'band'|'quiet', external?: boolean, attrs?: object }} o
 */
export function timelineItem(o) {
  const variant = ['card', 'band', 'quiet', 'dot'].includes(o.variant) ? o.variant : 'card';
  // redacted: a private entry. The title and body are replaced by a bar; the date stays so the order makes sense.
  if (o.redacted) {
    const red = `<span class="rds-tl__redacted" role="img" aria-label="${esc(o.redactedLabel || 'Private entry, not shown')}"></span>`;
    const date0 = `<div class="rds-tl__date"><span class="rds-tl__year">${esc(o.date)}</span>${has(o.sub) ? `<span class="rds-tl__sub">${esc(o.sub)}</span>` : ''}</div>`;
    return `<li${attrs({ class: cx('rds-tl', `rds-tl--${variant}`, 'rds-tl--redacted'), ...(o.attrs || {}) })}>${date0}<div class="rds-tl__rail" aria-hidden="true"><span class="rds-tl__dot"></span></div><div class="rds-tl__box">${red}</div></li>`;
  }
  const date = `<div class="rds-tl__date"><span class="rds-tl__year">${esc(o.date)}</span>${has(o.sub) ? `<span class="rds-tl__sub">${esc(o.sub)}</span>` : ''}</div>`;
  const rail = `<div class="rds-tl__rail" aria-hidden="true"><span class="rds-tl__dot"></span></div>`;
  const inner = `${has(o.kind) ? `<span class="rds-tl__kind">${content(o.kind)}</span>` : ''}<span class="rds-tl__title">${has(o.tag) ? `${content(o.tag)} ` : ''}${content(o.title)}</span>${has(o.body) ? `<span class="rds-tl__body">${content(o.body)}</span>` : ''}`;
  const linkA = o.href ? { class: 'rds-tl__box', href: safeHref(o.href), ...(o.external ? { target: '_blank', rel: 'noopener' } : {}) } : null;
  const box = linkA ? `<a${attrs(linkA)}>${inner}</a>` : `<div class="rds-tl__box">${inner}</div>`;
  return `<li${attrs({ class: cx('rds-tl', `rds-tl--${variant}`), ...(o.attrs || {}) })}>${date}${rail}${box}</li>`;
}

/** Timeline wrapper: an ordered list of timelineItem() markup or option objects. */
export function timeline(items, o = {}) {
  const html = items.map((i) => (typeof i === 'string' ? i : timelineItem(i))).join('');
  return `<ol${attrs({ class: 'rds-timeline', 'aria-label': o.label })}>${html}</ol>`;
}

// ---------------------------------------------------------------------------------------------------------------
// emptyState: what to show when a list or page has nothing. Optional action (raw button/link markup).
// ---------------------------------------------------------------------------------------------------------------
/** @param {{ title: string, text?: string, action?: object, variant?: 'block'|'inline' }} o */
export function emptyState(o) {
  const variant = o.variant === 'inline' ? 'inline' : 'block';
  return `<div class="rds-empty rds-empty--${variant}" role="status"><p class="rds-empty__title">${esc(o.title)}</p>${has(o.text) ? `<p class="rds-empty__text">${esc(o.text)}</p>` : ''}${has(o.action) ? `<div class="rds-empty__action">${content(o.action)}</div>` : ''}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// button: one button for every web app; markup and classes match <Button> in @reika-ds/react (styles: _button.scss,
// mirrored in web.css). kind: primary | secondary | tertiary | ghost | danger | danger-ghost | danger-solid.
// Legacy variant names still work: primary, ghost, danger (solid), outline (tertiary).
// ---------------------------------------------------------------------------------------------------------------
const KINDS = ['primary', 'secondary', 'tertiary', 'ghost', 'danger', 'danger-tertiary', 'danger-ghost', 'danger-solid'];
const LEGACY_KIND = { primary: 'primary', ghost: 'ghost', danger: 'danger', outline: 'tertiary' };
const SIZES = ['sm', 'md', 'lg'];

/**
 * @param {string|object} label  visible label (escaped); for iconOnly pass the accessible name here
 * @param {{ kind?: string, variant?: string, size?: 'sm'|'md'|'lg', wide?: boolean, iconOnly?: boolean, icon?: string,
 *   count?: number, loading?: boolean, brand?: boolean, idp?: boolean, logo?: any, href?: string, type?: string,
 *   attrs?: object }} [o]
 *   icon: an icon name from iconNames (trailing; replaced by a spinner while loading).
 *   logo: raw() markup for an idp button (20px slot). loading: sets aria-busy="true" and blocks clicks via the class.
 */
export function button(label, o = {}) {
  const picked = KINDS.includes(o.kind) ? o.kind : LEGACY_KIND[o.variant] || 'primary';
  const kind = picked === 'danger-solid' ? 'danger' : picked; // alias (HUB)
  const size = SIZES.includes(o.size) ? o.size : 'md';
  const cls = cx('rds-btn', `rds-btn--${kind}`, `rds-btn--${size}`, {
    'rds-btn--wide': o.wide && !o.idp,
    'rds-btn--icon': o.iconOnly,
    'rds-btn--brand': o.brand,
    'rds-btn--idp': o.idp,
  });
  const spinner = '<span class="rds-btn__spinner" aria-hidden="true"></span>';
  const trailing = o.loading ? spinner : o.icon ? `<span class="rds-btn__icon" aria-hidden="true">${icon(o.icon)}</span>` : '';
  const body = o.iconOnly
    ? (o.loading ? spinner : o.icon ? icon(o.icon) : '')
    : `${o.idp ? `<span class="rds-btn__logo" aria-hidden="true">${content(o.logo)}</span>` : ''}<span class="rds-btn__label">${content(label)}</span>${trailing}`;
  const n = Number(o.count);
  const showCount = o.iconOnly && n > 0;
  const common = {
    class: cls,
    'aria-label': o.iconOnly ? (typeof label === 'string' ? label : undefined) : undefined,
    title: o.iconOnly && typeof label === 'string' ? label : undefined,
    'aria-busy': o.loading ? 'true' : undefined,
    ...(o.attrs || {}),
  };
  const btn = o.href
    ? `<a${attrs({ ...common, href: safeHref(o.href) })}>${body}</a>`
    : `<button${attrs({ ...common, type: o.type || 'button' })}>${body}</button>`;
  if (!showCount) return btn;
  // The count is the shared badge (rds-badge, the same markup as badge()), pinned to the button's top-right corner.
  const shown = n > 99 ? '99+' : String(n);
  return `<span class="rds-badge-anchor">${btn}<span class="rds-badge rds-badge--danger" role="status" aria-label="${esc(shown)}"><span aria-hidden="true">${esc(shown)}</span></span></span>`;
}

// ---------------------------------------------------------------------------------------------------------------
// notice: inline notification. kind info|success (role status) or warning|error (role alert). Optional action
// (label + attrs for the page script, e.g. data-rds-action) and close button (data-rds-notice-close: the page hides it).
// wide: full-width, no 46rem cap. Icon shape and colour carry the kind; the title says it in words.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ kind?: 'info'|'success'|'warning'|'error', title: string, text?: any, wide?: boolean,
 *   action?: { label: string, attrs?: object }, closeLabel?: string, attrs?: object }} o
 */
export function notice(o) {
  const kind = ['info', 'success', 'warning', 'error'].includes(o.kind) ? o.kind : 'info';
  const role = kind === 'warning' || kind === 'error' ? 'alert' : 'status';
  const cls = cx('rds-notice', `rds-notice--${kind}`, { 'rds-notice--wide': o.wide });
  const close = o.closeLabel
    ? `<button${attrs({ type: 'button', class: 'rds-notice__close', 'aria-label': o.closeLabel, title: o.closeLabel, 'data-rds-notice-close': true })}><span aria-hidden="true">×</span></button>`
    : '';
  const action = o.action ? `<button${attrs({ type: 'button', class: 'rds-notice__action', ...(o.action.attrs || {}) })}>${esc(o.action.label)}</button>` : '';
  return `<div${attrs({ class: cls, role, ...(o.attrs || {}) })}><div class="rds-notice__body"><p class="rds-notice__title">${esc(o.title)}</p>${has(o.text) ? `<p class="rds-notice__text">${content(o.text)}</p>` : ''}${action}</div>${close}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// dataTable: a plain HTML table for apps without React. No JS needed: sortable headers are links (sortHref), paging
// is links (prevHref, nextHref), a row link is one anchor stretched over the row, row actions use the menu() pattern.
// Phone (below md, container query): each row becomes a card; every cell carries data-label (the header text).
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ id: string, label: string, caption?: string, columns: Array<{ key: string, header: string, numeric?: boolean,
 *   sort?: 'asc'|'desc'|null, sortHref?: string, hidden?: boolean, truncate?: boolean }>,
 *   rows?: Array<{ id: string, href?: string, cells: Record<string, any>, actions?: any, menu?: Array<{label: string, value?: string, href?: string, tone?: 'default'|'danger'}> }>,
 *   sticky?: boolean, empty?: { title: string, text?: string }, loading?: string, error?: string,
 *   pagination?: { page: number, pageSize: number, total: number, pageBase?: 0|1, range?: string, prevHref?: string, nextHref?: string, prevLabel?: string, nextLabel?: string },
 *   rowMenuLabel?: string }} o
 *  cells: content per column key (escaped text, raw() markup, for example a Toggle or a Tag, or { text, title?, href? }:
 *  text is escaped, title sets the title attribute, href makes the text a link). truncate column: one line, ellipsis,
 *  and the title attribute (the cell's title, or its text) so the full value is still reachable. row.href makes the row a link
 *  (put the link on the first column only; the row is stretched over it). menu: a row's ⋯ items (menuItems rules).
 *  pageBase: 0 or 1, the first page number used by page (display is page + 1 - pageBase).
 */
export function dataTable(o) {
  if (!o || !o.id) throw new Error('rds: dataTable needs an id (menus are named from it)');
  if (!o.label) throw new Error('rds: dataTable needs a label (the table name for screen readers)');
  const cols = (o.columns || []).filter((c) => !c.hidden);
  const hasActions = (o.rows || []).some((r) => r.actions || (r.menu && r.menu.length));
  const hasPager = Boolean(o.pagination);
  if (o.loading) {
    return `<div${attrs({ class: 'rds-dt rds-dt--loading', role: 'status', 'aria-busy': 'true' })}><p class="rds-dt__state">${esc(o.loading)}</p></div>`;
  }
  if (o.error) {
    return `<div${attrs({ class: 'rds-dt rds-dt--error', role: 'alert' })}><p class="rds-dt__state">${esc(o.error)}</p></div>`;
  }
  if (!o.rows || o.rows.length === 0) {
    return `<div${attrs({ class: cx('rds-dt', 'rds-dt--empty') })}>${emptyState({ title: o.empty?.title ?? 'No results', text: o.empty?.text, variant: 'inline' })}</div>`;
  }
  const head = cols
    .map((c) => {
      const dir = c.sort === 'asc' || c.sort === 'desc' ? c.sort : null;
      const aria = dir ? (dir === 'asc' ? 'ascending' : 'descending') : c.sortHref ? 'none' : undefined;
      const inner = c.sortHref
        ? `<a class="rds-dt__sort" href="${esc(safeHref(c.sortHref))}">${esc(c.header)}<span class="rds-dt__sort-mark" aria-hidden="true">${dir ? (dir === 'asc' ? '▲' : '▼') : '↕'}</span></a>`
        : esc(c.header);
      return `<th${attrs({ scope: 'col', class: cx('rds-dt__th', { 'rds-dt__numeric': c.numeric }), 'aria-sort': aria })}>${inner}</th>`;
    })
    .join('');
  const body = o.rows
    .map((r) => {
      const cells = cols
        .map((c, i) => {
          const value = r.cells?.[c.key];
          const cell = cellParts(value);
          let inner = i === 0 && r.href ? `<a class="rds-dt__rowlink" href="${esc(safeHref(r.href))}">${cell.inner}</a>` : cell.inner;
          if (cell.href && !(i === 0 && r.href)) inner = `<a class="rds-dt__cell-link" href="${esc(safeHref(cell.href))}">${cell.inner}</a>`;
          if (c.truncate) {
            const title = cell.title ?? (typeof value === 'string' || typeof value === 'number' ? String(value) : cell.text);
            inner = `<span class="rds-dt__ellipsis"${attrs({ title: title || undefined })}>${inner}</span>`;
          }
          return `<td${attrs({ class: cx('rds-dt__td', { 'rds-dt__numeric': c.numeric, 'rds-tabular': c.numeric, 'rds-dt__td--truncate': c.truncate }), 'data-label': c.header, title: cell.title })}>${inner}</td>`;
        })
        .join('');
      let act = '';
      if (hasActions) {
        const menuId = r.menu && r.menu.length ? `${o.id}-m-${r.id}` : null;
        const trigger = menuId ? iconButton({ label: o.rowMenuLabel || 'Row actions', icon: 'overflow-menu-vertical', haspopup: 'menu', controls: menuId, cls: 'rds-dt__more' }) : '';
        const menuHtml = menuId ? menu({ id: menuId, label: o.rowMenuLabel || 'Row actions', items: r.menu }) : '';
        act = `<td class="rds-dt__td rds-dt__actions" data-label="">${content(r.actions)}${trigger}${menuHtml}</td>`;
      }
      return `<tr${attrs({ class: cx('rds-dt__row', { 'rds-dt__row--link': r.href }) })}>${cells}${act}</tr>`;
    })
    .join('');
  const pager = hasPager ? dtPager(o.pagination) : '';
  return `<div${attrs({ class: cx('rds-dt', { 'rds-dt--sticky': o.sticky }) })}>`
    + `<div class="rds-dt__scroll"><table${attrs({ class: 'rds-dt__table', 'aria-label': o.label })}>`
    + (o.caption ? `<caption class="rds-dt__caption">${esc(o.caption)}</caption>` : '')
    + `<thead><tr>${head}${hasActions ? '<th scope="col" class="rds-dt__th rds-dt__actions-head"><span class="rds-vh">' + esc(o.rowMenuLabel || 'Row actions') + '</span></th>' : ''}</tr></thead>`
    + `<tbody>${body}</tbody></table></div>${pager}</div>`;
}

/** A cell value: plain content, or { text, title?, href? } (text escaped; title and href are attributes). */
function cellParts(value) {
  if (value && typeof value === 'object' && !Array.isArray(value) && !isRaw(value) && 'text' in value) {
    const text = value.text == null ? '' : String(value.text);
    return { inner: esc(text), text, title: has(value.title) ? String(value.title) : undefined, href: has(value.href) ? value.href : undefined };
  }
  return { inner: content(value), text: '', title: undefined, href: undefined };
}

/** Pager for dataTable(): a range line and prev/next links (no JS). Hidden links are omitted at the ends. */
function dtPager(p) {
  const base = p.pageBase === 0 ? 0 : 1;
  const first = p.page * p.pageSize + 1;
  const last = Math.min(p.total, (p.page + 1) * p.pageSize);
  const range = p.range ?? `${first}-${last} / ${p.total}`;
  const prev = p.prevHref && p.page > base ? `<a class="rds-btn rds-btn--ghost" href="${esc(safeHref(p.prevHref))}">${esc(p.prevLabel || 'Previous page')}</a>` : '';
  const next = p.nextHref && last < p.total ? `<a class="rds-btn rds-btn--ghost" href="${esc(safeHref(p.nextHref))}">${esc(p.nextLabel || 'Next page')}</a>` : '';
  return `<nav class="rds-dt__pager" aria-label="${esc(p.label || 'Pages')}"><p class="rds-dt__range">${esc(range)}</p><div class="rds-dt__pager-actions">${prev}${next}</div></nav>`;
}

// ---------------------------------------------------------------------------------------------------------------
// avatar: a person (circle) or a crest tile (square). Photo when src is set (alt = name), else initials on a token
// background with role img and the name as its label. Same box size either way (CSS).
// ---------------------------------------------------------------------------------------------------------------
/** @param {string} name  @param {{ size?: 'sm'|'md'|'lg', shape?: 'circle'|'crest', src?: string, initials?: string }} [o] */
export function avatar(name, o = {}) {
  const size = ['sm', 'md', 'lg'].includes(o.size) ? o.size : 'md';
  const shape = o.shape === 'crest' ? 'crest' : 'circle';
  const cls = cx('rds-avatar', `rds-avatar--${size}`, `rds-avatar--${shape}`);
  if (o.src) return `<img${attrs({ class: cls, src: safeHref(o.src), alt: name, loading: 'lazy' })}>`;
  // Colour: one of six fixed classes (rds-avatar--c1..c6), picked by a hash of the name, so a person keeps their colour.
  const colour = `rds-avatar--c${(nameHash(name) % 6) + 1}`;
  const clsColour = cx(cls, colour);
  const initials = o.initials ?? initialsOf(name);
  return `<span${attrs({ class: clsColour, role: 'img', 'aria-label': name })}><span aria-hidden="true">${esc(initials)}</span></span>`;
}

/** A stable non-negative hash of a name (31-multiplier, unsigned 32-bit). */
export function nameHash(name) {
  let h = 0;
  for (const ch of String(name ?? '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}

/** Initials from a name: first and last word, upper case (one word: its first two letters). Same rule as React initialsOf. */
function initialsOf(name) {
  const parts = String(name).split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
  return `${Array.from(parts[0])[0]}${Array.from(parts[parts.length - 1])[0]}`.toUpperCase();
}

// ---------------------------------------------------------------------------------------------------------------
// badge: count bubble. Inline, or pinned to the corner of its child (an icon button) through rds-badge-anchor.
// ---------------------------------------------------------------------------------------------------------------
/** @param {number} count @param {{ max?: number, label?: string, tone?: 'default'|'danger', children?: any }} [o] */
export function badge(count, o = {}) {
  const n = Number(count) || 0;
  if (n <= 0) return content(o.children);
  const max = Number.isFinite(o.max) ? o.max : 99;
  const shown = n > max ? `${max}+` : String(n);
  const bubble = `<span${attrs({ class: cx('rds-badge', { 'rds-badge--danger': o.tone === 'danger' }), role: 'status', 'aria-label': o.label ?? shown })}><span aria-hidden="true">${esc(shown)}</span></span>`;
  if (!has(o.children)) return bubble;
  return `<span class="rds-badge-anchor">${content(o.children)}${bubble}</span>`;
}

// ---------------------------------------------------------------------------------------------------------------
// skeleton + inlineLoading: placeholders and a spinner line. Loading state is announced by the parent (role status).
// ---------------------------------------------------------------------------------------------------------------
/** @param {{ variant?: 'lines'|'block', lines?: number, height?: 'sm'|'md'|'lg' }} [o] */
export function skeleton(o = {}) {
  if (o.variant === 'block') {
    const h = ['sm', 'md', 'lg'].includes(o.height) ? o.height : 'md';
    return `<div${attrs({ class: cx('rds-skeleton', 'rds-skeleton--block', `rds-skeleton--${h}`), 'aria-hidden': 'true' })}></div>`;
  }
  const n = Math.max(1, Math.min(12, Number(o.lines) || 3));
  const lines = Array.from({ length: n }, (_, i) => `<span class="rds-skeleton__line${i === n - 1 ? ' rds-skeleton__line--short' : ''}"></span>`).join('');
  return `<div${attrs({ class: 'rds-skeleton rds-skeleton--lines', 'aria-hidden': 'true' })}>${lines}</div>`;
}

/** @param {string} text @param {{ status?: 'active'|'finished'|'error' }} [o] */
export function inlineLoading(text, o = {}) {
  const status = ['active', 'finished', 'error'].includes(o.status) ? o.status : 'active';
  return `<div${attrs({ class: 'rds-inline-loading', role: 'status', 'aria-live': 'polite', 'data-status': status })}><span class="rds-inline-loading__spin" aria-hidden="true"></span><span>${esc(text)}</span></div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// meter + segmentBar: native <progress> and an SVG bar (no inline style: the CSP style-src 'self' drops style="" attributes).
// The count and percent text is always visible (showCount: false hides it).
// ---------------------------------------------------------------------------------------------------------------
/** Percent 0..100 of value in max (same rule as React meterPercent). */
export function meterPercent(value, max = 100) {
  if (!Number.isFinite(value) || !(max > 0)) return 0;
  return Math.min(100, Math.max(0, Math.round((value / max) * 100)));
}

/** @param {{ value: number, max?: number, label: string, showCount?: boolean }} o */
export function meter(o) {
  if (!o || !o.label) throw new Error('rds: meter needs a label');
  const max = o.max ?? 100;
  const pct = meterPercent(o.value, max);
  const count = o.showCount === false ? '' : `<p class="rds-progress__count">${esc(`${o.value} / ${max} (${pct}%)`)}</p>`;
  // value is the percent (0 to 100) so the native bar and the text agree; the fallback text is for old browsers.
  return `<div class="rds-progress rds-progress--meter"><p class="rds-progress__label">${esc(o.label)}</p>`
    + `<progress${attrs({ class: 'rds-progress__bar', value: pct, max: 100, 'aria-label': o.label })}>${pct}%</progress>`
    + `${count}</div>`;
}

/** @param {{ label: string, legend?: boolean, segments: Array<{ label: string, value: number, tone: 'yes'|'pending'|'no' }> }} o */
export function segmentBar(o) {
  if (!o || !o.label) throw new Error('rds: segmentBar needs a label');
  const segs = o.segments || [];
  const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0);
  const pct = segs.map((x) => (total > 0 ? (Math.max(0, x.value) / total) * 100 : 0));
  // One SVG: each segment is a rect whose x and width are presentation attributes (allowed under the CSP).
  let offset = 0;
  const rects = segs.map((x, i) => {
    const w = Math.round(pct[i] * 1000) / 1000;
    const rect = `<rect class="rds-segbar__rect rds-segbar__fill--${esc(x.tone)}" x="${offset}" y="0" width="${w}" height="100"></rect>`;
    offset = Math.round((offset + w) * 1000) / 1000;
    return rect;
  }).join('');
  const bar = `<svg class="rds-segbar__svg" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true">${rects}</svg>`;
  const legend = o.legend === false ? '' : `<ul class="rds-segbar__legend">${segs.map((x, i) => `<li class="rds-segbar__item"><span class="rds-segbar__swatch rds-segbar__tone--${esc(x.tone)}" aria-hidden="true"></span><span>${esc(`${x.label}: ${x.value} (${Math.round(pct[i])}%)`)}</span></li>`).join('')}</ul>`;
  return `<div${attrs({ class: 'rds-progress rds-progress--segments', role: 'group', 'aria-label': o.label })}><div class="rds-segbar" aria-hidden="true">${bar}</div>${legend}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// stat (KPI variant too), moneyStat (VND, source, as-of), statGrid and statGroup (three figures, never summed).
// ---------------------------------------------------------------------------------------------------------------
const VND = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const TREND = { up: '▲', down: '▼', flat: '▬' };

/**
 * @param {{ label: string, value: any, sub?: any, tone?: 'neutral'|'success'|'error', variant?: 'default'|'kpi',
 *   trend?: { dir: 'up'|'down'|'flat', text: string } }} o
 */
export function stat(o) {
  const tone = ['success', 'error'].includes(o.tone) ? o.tone : 'neutral';
  const variant = o.variant === 'kpi' ? 'kpi' : 'default';
  const trend = o.trend ? `<span class="rds-stat__trend rds-stat__trend--${esc(o.trend.dir)}"><span aria-hidden="true">${TREND[o.trend.dir] || ''}</span> ${esc(o.trend.text)}</span>` : '';
  return `<div${attrs({ class: cx('rds-stat', { 'rds-stat--kpi': variant === 'kpi' }) })}><span class="rds-stat__label">${esc(o.label)}</span><span class="rds-stat__figure"><span class="rds-stat__value rds-stat__value--${variant === 'kpi' ? 'kpi' : 'md'} rds-stat__value--${tone}">${content(o.value)}</span></span>${has(o.sub) ? `<span class="rds-stat__sub">${content(o.sub)}</span>` : ''}${trend}</div>`;
}

/** @param {{ label: string, amount: number, source?: any, asOf?: string }} o  asOf: pre-formatted time text, shown as "as of <time>". */
export function moneyStat(o) {
  const asOf = has(o.asOf) ? `<span class="rds-stat__asof">as of <time>${esc(o.asOf)}</time></span>` : '';
  return `<div class="rds-stat rds-stat--money"><span class="rds-stat__label">${esc(o.label)}</span><span class="rds-stat__figure"><span class="rds-stat__value rds-stat__value--md rds-tabular">${esc(VND.format(o.amount))}</span></span>${has(o.source) ? `<span class="rds-stat__sub">${content(o.source)}</span>` : ''}${asOf}</div>`;
}

/** @param {string[]} items  stat()/moneyStat() markup; the grid is fluid (1 column on phone, then as many as fit). */
export function statGrid(items, o = {}) {
  const cols = [2, 3, 4].includes(o.cols) ? o.cols : 3;
  // style is set here, not through attrs(): the value is a number from the allow-list above (no user text).
  return `<div class="rds-stat-grid"><div${attrs({ class: `rds-stat-grid__inner rds-stat-grid--cols-${cols}`, role: o.label ? 'group' : undefined, 'aria-label': o.label })}>${(items || []).map((i) => `<div class="rds-stat-grid__cell">${i}</div>`).join('')}</div></div>`;
}

/** @param {string[]} items up to three figures; never summed. @param {{ label: string, note?: string }} o */
export function statGroup(items, o) {
  if (!o || !o.label) throw new Error('rds: statGroup needs a label');
  const note = o.note === undefined ? 'Figures are not added together.' : o.note;
  return `<div class="rds-stat-group" role="group" aria-label="${esc(o.label)}"><div class="rds-stat-group__items">${items.slice(0, 3).map((i) => `<div class="rds-stat-group__item">${i}</div>`).join('')}</div>${note ? `<p class="rds-stat-group__note">${esc(note)}</p>` : ''}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// cardGrid: cards in a grid of cols columns (1, 2, 3 or 4); 1 column under 42rem and 2 under 66rem (container queries).
// Each item is card markup (for example section() with variant card, or raw() markup). A clickable card is an <a>.
// ---------------------------------------------------------------------------------------------------------------
/** @param {string[]} items  @param {{ cols?: 1|2|3|4, label?: string }} [o] */
export function cardGrid(items, o = {}) {
  const cols = [1, 2, 3, 4].includes(o.cols) ? o.cols : 3;
  // Outer box is the container (fluid width); the inner grid takes 1 column under 42rem, 2 under 66rem, then cols.
  const mdCols = Math.min(cols, 2);
  return `<div class="rds-card-grid"><div${attrs({ class: `rds-card-grid__inner rds-card-grid--cols-${cols} rds-card-grid--md-${mdCols}`, role: o.label ? 'list' : undefined, 'aria-label': o.label })}>${(items || []).map((i) => `<div class="rds-card-grid__cell" role="listitem">${content(i)}</div>`).join('')}</div></div>`;
}

/**
 * clickableCard: a card that is one link (the whole card is the target); title and meta inside it.
 * @param {{ href: string, title: string, meta?: any, body?: any, tone?: 'default'|'danger' }} o
 */
export function clickableCard(o) {
  const cls = cx('rds-card', 'rds-card--clickable', { 'rds-card--danger': o.tone === 'danger' });
  return `<a${attrs({ class: cls, href: safeHref(o.href) })}><span class="rds-card__title">${esc(o.title)}</span>${has(o.meta) ? `<span class="rds-card__meta">${content(o.meta)}</span>` : ''}${has(o.body) ? `<span class="rds-card__body">${content(o.body)}</span>` : ''}${icon('chevron-right', 'rds-card__chevron')}</a>`;
}

// ---------------------------------------------------------------------------------------------------------------
// codeSnippet: monospace block (selectable without JS) and a copy button (data-rds-copy; the page script copies).
// ---------------------------------------------------------------------------------------------------------------
/** @param {string} code @param {{ label?: string, copyLabel?: string }} [o] */
export function codeSnippet(code, o = {}) {
  const btn = `<button${attrs({ type: 'button', class: 'rds-code__copy rds-btn rds-btn--ghost', 'data-rds-copy': true, 'aria-label': o.copyLabel || 'Copy code' })}>${esc(o.copyLabel || 'Copy code')}</button>`;
  return `<div class="rds-code"><pre${attrs({ class: 'rds-code__pre', tabindex: '0', 'aria-label': o.label || 'Code' })}><code>${esc(code)}</code></pre>${btn}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// logView: monospace rows (time, level tag with text, message), scrolling inside its own box.
// ---------------------------------------------------------------------------------------------------------------
const LOG_LEVELS = ['info', 'warn', 'error', 'debug'];
/** @param {Array<{ time: string, level: 'info'|'warn'|'error'|'debug', message: any }>} rows @param {{ label: string, empty?: string }} o */
export function logView(rows, o) {
  if (!o || !o.label) throw new Error('rds: logView needs a label');
  const body = (rows || []).length === 0
    ? `<p class="rds-log__empty">${esc(o.empty || 'No entries')}</p>`
    : `<ol class="rds-log__rows">${rows.map((r) => {
        const level = LOG_LEVELS.includes(r.level) ? r.level : 'info';
        return `<li class="rds-log__row"><span class="rds-log__time">${esc(r.time)}</span><span class="rds-tag rds-tag--gray rds-tag--sm rds-log__level">${esc(level.toUpperCase())}</span><span class="rds-log__msg">${content(r.message)}</span></li>`;
      }).join('')}</ol>`;
  return `<div${attrs({ class: 'rds-log', role: 'log', 'aria-label': o.label, tabindex: '0' })}>${body}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Charts (plain SVG). Paint from --rk-chart-1..5 through fill/stroke classes. Each chart carries an accessible
// data table in a closed details element, and a legend with swatches. Values are numbers; labels are escaped.
// ---------------------------------------------------------------------------------------------------------------
const CHART_W = 100;
const CHART_H = 60;

function chartPoints(values, min, span, h, step) {
  return values.map((v, j) => `${(j * step).toFixed(2)},${(h - ((v - min) / span) * h).toFixed(2)}`).join(' ');
}

function chartTable(head, rows, label) {
  const th = head.map((h) => `<th scope="col">${esc(h)}</th>`).join('');
  const tb = rows.map((cells) => `<tr>${cells.map((c, j) => `<td${attrs({ class: j > 0 ? "rds-chart__num" : undefined })}>${esc(c)}</td>`).join('')}</tr>`).join('');
  return `<details class="rds-chart__table"><summary>${esc(label)}</summary><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></details>`;
}

function chartLegend(names) {
  return `<ul class="rds-chart__legend">${names.map((n, i) => `<li class="rds-chart__legend-item"><span class="rds-chart__swatch rds-chart__fill${(i % 5) + 1}" aria-hidden="true"></span>${esc(n)}</li>`).join('')}</ul>`;
}

/** Sparkline: a small line, no axes. @param {number[]} values @param {{ label: string }} o */
export function sparkline(values, o) {
  if (!o || !o.label) throw new Error('rds: sparkline needs a label');
  const v = values || [];
  if (v.length === 0) return `<svg class="rds-spark" viewBox="0 0 ${CHART_W} 24" role="img" aria-label="${esc(o.label)}"></svg>`;
  const min = Math.min(...v);
  const span = Math.max(...v) - min || 1;
  const step = v.length > 1 ? CHART_W / (v.length - 1) : 0;
  return `<svg class="rds-spark" viewBox="0 0 ${CHART_W} 24" role="img" aria-label="${esc(o.label)}"><polyline class="rds-chart__stroke1 rds-spark__line" points="${chartPoints(v, min, span, 24, step)}"></polyline></svg>`;
}

/** @param {{ label: string, data: Array<{ label: string, value: number }> }} o */
export function barChart(o) {
  if (!o || !o.label) throw new Error('rds: barChart needs a label');
  const data = o.data || [];
  const max = Math.max(1, ...data.map((d) => d.value));
  const band = data.length ? CHART_W / data.length : CHART_W;
  const bars = data.map((d, i) => {
    const bh = (Math.max(0, d.value) / max) * (CHART_H - 2);
    return `<rect class="rds-chart__fill1" x="${(i * band + band * 0.2).toFixed(2)}" y="${(CHART_H - bh).toFixed(2)}" width="${(band * 0.6).toFixed(2)}" height="${bh.toFixed(2)}"></rect>`;
  }).join('');
  const axis = `<ul class="rds-chart__axis" aria-hidden="true">${data.map((d) => `<li>${esc(d.label)}</li>`).join('')}</ul>`;
  return `<figure class="rds-chart"><svg class="rds-chart__svg" viewBox="0 0 ${CHART_W} ${CHART_H}" role="img" aria-label="${esc(o.label)}" preserveAspectRatio="none">${bars}</svg>${axis}${chartTable(['Category', 'Value'], data.map((d) => [d.label, String(d.value)]), 'Data table')}</figure>`;
}

/** @param {{ label: string, xLabels: string[], series: Array<{ name: string, values: number[] }> }} o */
export function lineChart(o) {
  if (!o || !o.label) throw new Error('rds: lineChart needs a label');
  const series = (o.series || []).slice(0, 5);
  const all = series.flatMap((s) => s.values);
  const min = Math.min(0, ...all);
  const span = Math.max(1, ...all) - min || 1;
  const step = (o.xLabels || []).length > 1 ? CHART_W / (o.xLabels.length - 1) : 0;
  const lines = series.map((s, i) => `<polyline class="rds-chart__stroke${i + 1} rds-chart__line" points="${chartPoints(s.values, min, span, 50, step)}"></polyline>`).join('');
  const rows = (o.xLabels || []).map((x, j) => [x, ...series.map((s) => String(s.values[j] ?? 0))]);
  const axis = `<ul class="rds-chart__axis" aria-hidden="true">${(o.xLabels || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return `<figure class="rds-chart"><svg class="rds-chart__svg" viewBox="0 0 ${CHART_W} 50" role="img" aria-label="${esc(o.label)}" preserveAspectRatio="none">${lines}</svg>${axis}${chartLegend(series.map((s) => s.name))}${chartTable(['Category', ...series.map((s) => s.name)], rows, 'Data table')}</figure>`;
}

/** @param {{ label: string, data: Array<{ label: string, value: number }>, center?: any }} o */
export function donutChart(o) {
  if (!o || !o.label) throw new Error('rds: donutChart needs a label');
  const data = o.data || [];
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  let offset = 25;
  const slices = data.map((d, i) => {
    const frac = total > 0 ? (Math.max(0, d.value) / total) * 100 : 0;
    const el = `<circle class="rds-chart__slice rds-chart__stroke${(i % 5) + 1}" cx="21" cy="21" r="15.9155" fill="none" stroke-dasharray="${frac.toFixed(2)} ${(100 - frac).toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>`;
    offset -= frac;
    return el;
  }).join('');
  const center = has(o.center) ? `<div class="rds-chart__center">${content(o.center)}</div>` : '';
  return `<figure class="rds-chart rds-chart--donut"><div class="rds-chart__donut"><svg class="rds-chart__svg" viewBox="0 0 42 42" role="img" aria-label="${esc(o.label)}">${slices}</svg>${center}</div>${chartLegend(data.map((d) => `${d.label}: ${d.value}`))}${chartTable(['Category', 'Value'], data.map((d) => [d.label, String(d.value)]), 'Data table')}</figure>`;
}

// ---------------------------------------------------------------------------------------------------------------
// tooltip: a short label on hover or keyboard focus of one trigger (a single element, raw markup). The trigger gets
// aria-describedby. The bubble shows with CSS (:hover, :focus-within), so it works without JS; Escape hides it
// through tooltipController (menu-controller.js), which sets data-rds-dismissed until the pointer or focus moves.
// Use it for a hint on an icon button. Anything needed to act goes in the visible label, not the tooltip.
// ---------------------------------------------------------------------------------------------------------------
/** @param {string} text  @param {{ id: string, child: string }} o  child: one element's raw markup, e.g. iconButton() output */
export function tooltip(text, o = {}) {
  if (!o.id) throw new Error('rds: tooltip needs an id (the trigger points at it with aria-describedby)');
  const child = String(o.child ?? '');
  if (!/^<[a-z][\w-]*[\s>]/i.test(child)) throw new Error('rds: tooltip child must be one element (raw markup)');
  const described = child.replace(/^<([a-z][\w-]*)/i, `<$1 aria-describedby="${esc(o.id)}"`);
  return `<span class="rds-tipwrap" data-rds-tooltip>${described}<span class="rds-tooltip" role="tooltip" id="${esc(o.id)}">${esc(text)}</span></span>`;
}

// ---------------------------------------------------------------------------------------------------------------
// popover: a text button that opens a panel of any content (filters, a summary, a short form), anchored to it.
// It reuses the toggletip behaviour of menuController: a second tap, Escape or a tap outside closes it, Escape
// returns focus to the trigger, and the panel flips above the trigger when there is no room below.
// ---------------------------------------------------------------------------------------------------------------
/** @param {{ id: string, label: string, body: any, attrs?: object }} o  label: the button text; body: panel content */
export function popover(o = {}) {
  if (!o.id) throw new Error('rds: popover needs an id (the trigger points at the panel with aria-controls)');
  if (!o.label) throw new Error('rds: popover needs a label (the trigger text)');
  const btn = `<button${attrs({ type: 'button', class: 'rds-btn rds-btn--outline rds-popover__trigger', 'aria-expanded': 'false', 'aria-controls': o.id, 'data-rds-toggletip': true, ...(o.attrs || {}) })}>${esc(o.label)}</button>`;
  return `<span class="rds-popover">${btn}<span class="rds-popover__panel" id="${esc(o.id)}" hidden>${content(o.body)}</span></span>`;
}

// ---------------------------------------------------------------------------------------------------------------
// pageHeader / recordHeader: the title block of a page. Back link ("← Listings"), h1 + action in one title row
// (wraps on phone), subtitle and meta. recordHeader adds the tags slot and an external link (opens a new tab).
// ---------------------------------------------------------------------------------------------------------------
function backLink(back) {
  if (!back) return '';
  return `<a${attrs({ class: 'rds-page-header__back', href: safeHref(back.href) })}>${icon('arrow-left')}<span>${esc(back.label)}</span></a>`;
}

/**
 * @param {{ title: string, back?: { label: string, href: string }, subtitle?: any, meta?: any, actions?: any, level?: 1|2 }} o
 */
export function pageHeader(o = {}) {
  const level = o.level === 2 ? 2 : 1;
  const tagName = `h${level}`;
  const sub = has(o.subtitle) ? `<p class="rds-page-header__subtitle">${content(o.subtitle)}</p>` : '';
  const meta = has(o.meta) ? `<p class="rds-page-header__meta">${content(o.meta)}</p>` : '';
  const actions = has(o.actions) ? `<div class="rds-page-header__actions">${content(o.actions)}</div>` : '';
  return `<header class="rds-page-header">${backLink(o.back)}<div class="rds-page-header__title-row"><${tagName} class="rds-page-header__title rds-page-header__title--${level}">${esc(o.title)}</${tagName}>${actions}</div>${sub}${meta}</header>`;
}

/**
 * @param {{ title: string, back?: { label: string, href: string }, tags?: any, external?: { label: string, href: string },
 *   actions?: any, labels?: { newTab?: string } }} o
 */
export function recordHeader(o = {}) {
  const newTab = (o.labels && o.labels.newTab) || 'opens in a new tab';
  const tags = has(o.tags) ? `<div class="rds-record-header__tags">${content(o.tags)}</div>` : '';
  const ext = o.external
    ? `<a${attrs({ class: 'rds-link rds-record-header__ext', href: safeHref(o.external.href), target: '_blank', rel: 'noopener noreferrer' })}>${esc(o.external.label)}${icon('launch')}<span class="rds-vh"> (${esc(newTab)})</span></a>`
    : '';
  const actions = has(o.actions) ? `<div class="rds-record-header__actions">${content(o.actions)}</div>` : '';
  return `<header class="rds-record-header">${backLink(o.back)}<div class="rds-record-header__row"><div class="rds-record-header__main"><div class="rds-record-header__title-row"><h1 class="rds-record-header__title">${esc(o.title)}</h1>${ext}</div>${tags}</div>${actions}</div></header>`;
}

// ---------------------------------------------------------------------------------------------------------------
// skipLink: the first focusable element of a page; hidden until it has focus.
// ---------------------------------------------------------------------------------------------------------------
/** @param {{ href?: string, label?: string }} [o]  default: #main, "Skip to content" */
export function skipLink(o = {}) {
  return `<a${attrs({ class: 'rds-skip-link', href: safeHref(o.href || '#main') })}>${esc(o.label || 'Skip to content')}</a>`;
}

// ---------------------------------------------------------------------------------------------------------------
// publicFrame / authCard: a signed-out page. A g100 top bar with the wordmark slot, a centred card at the content
// width and an optional footer line. Plain-HTML classes rk-public-*; tokens only.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ brand?: any, barEnd?: any, body?: any, footer?: any, skipLabel?: string, mainId?: string }} o
 *   brand: the wordmark (e.g. raw('<img ...>') with reika-logo-dark.png on the dark bar). body: usually authCard().
 *   Primary actions inside it use the brand modifier: button(label, { brand: true }) (rds-btn--brand).
 */
export function publicFrame(o = {}) {
  const id = o.mainId || 'main';
  const barEnd = has(o.barEnd) ? `<div class="rk-public-bar__end">${content(o.barEnd)}</div>` : '';
  const bar = `<header class="rk-public-bar cds--g100"><div class="rk-public-bar__brand">${content(o.brand)}</div>${barEnd}</header>`;
  const footer = has(o.footer) ? `<footer class="rk-public-footer">${content(o.footer)}</footer>` : '';
  return `<div class="rk-public">${skipLink({ href: `#${id}`, label: o.skipLabel })}${bar}<main${attrs({ id, class: 'rk-public-main' })}>${content(o.body)}</main>${footer}</div>`;
}

/** @param {{ logo?: any, title: string, body?: any, footer?: any }} o  logo: the card's logo slot (raw markup). */
export function authCard(o = {}) {
  const logo = has(o.logo) ? `<div class="rk-public-card__logo cds--g100">${content(o.logo)}</div>` : '';
  const body = has(o.body) ? `<div class="rk-public-card__body">${content(o.body)}</div>` : '';
  const foot = has(o.footer) ? `<div class="rk-public-card__foot">${content(o.footer)}</div>` : '';
  return `<section class="rk-public-card">${logo}<h1 class="rk-public-card__title">${esc(o.title)}</h1>${body}${foot}</section>`;
}

// ---------------------------------------------------------------------------------------------------------------
// themeChoice: light, system or dark as three 44px segments (radio inputs, so the choice works without JS and the
// arrow keys work natively). themeController (controls.js) applies it: data-theme on <html>, the Carbon theme class.
// ---------------------------------------------------------------------------------------------------------------
export const THEME_MODES = ['system', 'light', 'dark'];

/** @param {{ name?: string, value?: string, labels?: { legend?: string, system?: string, light?: string, dark?: string } }} o */
export function themeChoice(o = {}) {
  const L = { legend: 'Theme', system: 'System', light: 'Light', dark: 'Dark', ...(o.labels || {}) };
  const name = o.name || 'rds-theme';
  const value = THEME_MODES.includes(o.value) ? o.value : 'system';
  const options = THEME_MODES.map((mode) => {
    const id = `${name}-${mode}`;
    return `<span class="rds-theme-choice__option"><input${attrs({ type: 'radio', class: 'rds-theme-choice__input', name, id, value: mode, checked: mode === value, 'data-rds-theme': true })}><label class="rds-theme-choice__label" for="${esc(id)}">${esc(L[mode])}</label></span>`;
  }).join('');
  return `<fieldset class="rds-theme-choice"><legend class="rds-theme-choice__legend">${esc(L.legend)}</legend><div class="rds-theme-choice__row">${options}</div></fieldset>`;
}

// Language select: vi, en, Chinese (Simplified), Japanese, Korean. Each option carries its lang, so the CJK names use
// the CJK fallback of --rk-font-sans.
export const LANGUAGES = [
  { value: 'vi', label: 'Tiếng Việt', lang: 'vi' },
  { value: 'en', label: 'English', lang: 'en' },
  { value: 'zh-Hans', label: '简体中文', lang: 'zh-Hans' },
  { value: 'ja', label: '日本語', lang: 'ja' },
  { value: 'ko', label: '한국어', lang: 'ko' },
];

/** @param {{ id?: string, name?: string, value?: string, label?: string }} o */
export function languageSelect(o = {}) {
  const id = o.id || 'rds-lang';
  const opts = LANGUAGES.map((l) => `<option${attrs({ value: l.value, lang: l.lang, selected: l.value === o.value })}>${esc(l.label)}</option>`).join('');
  return `<div class="rds-lang"><label class="rds-lang__label" for="${esc(id)}">${esc(o.label || 'Language')}</label><select${attrs({ id, name: o.name || 'lang', class: 'rds-lang__select' })}>${opts}</select></div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// stateBlock: one block for success, error, expired, redirecting and empty. Error and expired are role alert;
// the others are role status. redirecting is aria-busy with a spinner. action: raw link or button markup.
// ---------------------------------------------------------------------------------------------------------------
export const STATE_KINDS = ['success', 'error', 'expired', 'redirecting', 'empty'];
const STATE_ICON = { success: 'checkmark-filled', error: 'error-filled', expired: 'time', redirecting: 'renew', empty: 'information' };

/** @param {{ kind: string, title: string, message?: any, action?: any }} o */
export function stateBlock(o = {}) {
  const kind = STATE_KINDS.includes(o.kind) ? o.kind : 'empty';
  if (!o.title) throw new Error('rds: stateBlock needs a title');
  const role = kind === 'error' || kind === 'expired' ? 'alert' : 'status';
  const glyph = kind === 'redirecting' ? '<span class="rds-state__spinner" aria-hidden="true"></span>' : icon(STATE_ICON[kind], 'rds-state__icon');
  const msg = has(o.message) ? `<p class="rds-state__message">${content(o.message)}</p>` : '';
  const action = has(o.action) ? `<div class="rds-state__actions">${content(o.action)}</div>` : '';
  return `<div${attrs({ class: `rds-state rds-state--${kind}`, role, 'data-kind': kind, 'aria-busy': kind === 'redirecting' ? 'true' : undefined })}>${glyph}<p class="rds-state__title">${esc(o.title)}</p>${msg}${action}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// lockedState: the user may not use this part of the app (for example "needs finance role"). Says which role
// is needed; the action (raw markup, e.g. a link to request access) is optional.
// ---------------------------------------------------------------------------------------------------------------
/** @param {{ title: string, role?: string, message?: any, action?: any }} o */
export function lockedState(o = {}) {
  const role = has(o.role) ? `<p class="rds-locked__role">${esc(o.role)}</p>` : '';
  const msg = has(o.message) ? `<p class="rds-locked__message">${content(o.message)}</p>` : '';
  const action = has(o.action) ? `<div class="rds-locked__actions">${content(o.action)}</div>` : '';
  return `<div class="rds-locked" role="note">${icon('locked', 'rds-locked__icon')}<p class="rds-locked__title">${esc(o.title)}</p>${role}${msg}${action}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// syncIndicator: what the data layer is doing, in one line (role status). Input: the structural sync state
// { status, lastSyncAt, queued, error }, the same shape as @reika-ds/data createSync(). Priority: offline, error,
// syncing, queued (count), synced (time), idle. labels: override any text; {time} and {count} are filled in.
// ---------------------------------------------------------------------------------------------------------------
export const SYNC_LABELS = {
  synced: 'Synced at {time}',
  queued: '{count} waiting to sync',
  offline: 'Offline',
  error: 'Sync failed',
  syncing: 'Syncing',
  idle: 'Not synced yet',
};

/** Local time as HH:mm (24 hours): the default for {time}. */
export function clock24(d) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** @returns {{ kind: 'offline'|'error'|'syncing'|'queued'|'synced'|'idle', text: string }} */
export function syncText(state = {}, labels = {}, formatTime) {
  const L = { ...SYNC_LABELS, ...labels };
  const queued = Number(state.queued) || 0;
  const fmt = formatTime || clock24;
  const last = state.lastSyncAt === null || state.lastSyncAt === undefined || state.lastSyncAt === '' ? null : new Date(state.lastSyncAt);
  const at = last && !Number.isNaN(last.getTime()) ? fmt(last) : '';
  if (state.status === 'offline') return { kind: 'offline', text: queued ? `${L.offline} · ${L.queued.replace('{count}', String(queued))}` : L.offline };
  if (state.error) return { kind: 'error', text: L.error };
  if (state.status === 'syncing') return { kind: 'syncing', text: L.syncing };
  if (queued > 0) return { kind: 'queued', text: L.queued.replace('{count}', String(queued)) };
  if (at) return { kind: 'synced', text: L.synced.replace('{time}', at) };
  return { kind: 'idle', text: L.idle };
}

/** @param {{ status?: string, lastSyncAt?: any, queued?: number, error?: any }} state  @param {{ labels?: object, formatTime?: (d: Date) => string }} [o] */
export function syncIndicator(state = {}, o = {}) {
  const { kind, text } = syncText(state, o.labels, o.formatTime);
  return `<p class="rds-sync rds-sync--${kind}" role="status" aria-live="polite" data-kind="${kind}"><span class="rds-sync__dot" aria-hidden="true"></span><span class="rds-sync__text">${esc(text)}</span></p>`;
}

/** Outbox banner: the changes waiting to be sent. Renders nothing at count 0. action: raw retry button markup. */
export function outboxBanner(o = {}) {
  const n = Number(o.count) || 0;
  if (n <= 0) return '';
  const text = ((o.labels && o.labels.text) || '{count} changes waiting to send').replace('{count}', String(n));
  const action = has(o.action) ? `<div class="rds-outbox__action">${content(o.action)}</div>` : '';
  return `<div class="rds-outbox" role="status"><p class="rds-outbox__text">${esc(text)}</p>${action}</div>`;
}

/**
 * MaskedValue: "•••• 123" (the last `keep` characters). canReveal adds a 44px show/hide button; the full value is
 * written into the markup only then, so a value the user may not see is never in the page.
 * @param {string} value  @param {{ keep?: number, canReveal?: boolean, labels?: { show?: string, hide?: string } }} [o]
 */
export function maskedValue(value, o = {}) {
  const v = String(value ?? '');
  const keep = o.keep ?? 3;
  const masked = v ? `••••${v.slice(-keep)}` : '—';
  const L = { show: 'Show', hide: 'Hide', ...(o.labels || {}) };
  if (!o.canReveal) return `<span class="rds-masked"><span class="rds-masked__mask">${esc(masked)}</span></span>`;
  return `<span class="rds-masked"><span class="rds-masked__mask">${esc(masked)}</span><span class="rds-masked__full" hidden>${esc(v)}</span><button${attrs({ type: 'button', class: 'rds-ibtn rds-masked__btn', 'aria-pressed': 'false', 'aria-label': L.show, title: L.show, 'data-rds-reveal': true, 'data-label-show': L.show, 'data-label-hide': L.hide })}>${icon('view')}</button></span>`;
}
