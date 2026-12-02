// Plain-HTML form controls: HTML strings with the same rds-* classes as the React components (@reika-ds/react).
// Every control submits and validates without JS (native inputs, labels, fieldset/legend, details/summary,
// datalist-free listbox hidden until enhanced). Behaviour that needs JS lives in forms-controller.js (enhanceForms).
// Styles: @reika-ds/styles (reika-ds.css or reika-ds.components.css). Text is escaped; markup from other helpers
// goes through raw(). Icons: names in html.js (Carbon paths).
import { attrs, content, cx, esc, has, icon, raw } from './html.js';

let seq = 0;
const uid = (prefix) => `${prefix}-${++seq}`;

/** Restarts the generated ids (for deterministic output in builds and tests). Pass ids yourself in pages you ship. */
export function resetFormIds() {
  seq = 0;
}

// Helper and error text under a control, with the aria-describedby value that links them.
function messages(id, o) {
  const helperId = `${id}-helper`;
  const errorId = `${id}-error`;
  const describedBy = [o.error ? errorId : null, has(o.helper) && !o.error ? helperId : null].filter(Boolean).join(' ') || undefined;
  let html = '';
  if (o.error) {
    html = `<p class="rds-field__error" id="${esc(errorId)}" role="alert">${icon('warning-filled', 'rds-field__error-icon')}<span>${content(o.error)}</span></p>`;
  } else if (has(o.helper)) {
    html = `<p class="rds-field__helper" id="${esc(helperId)}">${content(o.helper)}</p>`;
  }
  return { describedBy, html };
}

// Shared attributes for a control: id, name, disabled, required, invalid and the described-by link.
function controlAttrs(id, o, describedBy, extra = {}) {
  return {
    id,
    name: o.name,
    disabled: o.disabled,
    required: o.required,
    'aria-invalid': o.error ? 'true' : undefined,
    'aria-describedby': describedBy,
    ...extra,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Bare controls (no label): input, textarea, select, searchInput.
// ---------------------------------------------------------------------------------------------------------------
/** @param {{ id?: string, name?: string, type?: string, value?: string, placeholder?: string, autocomplete?: string,
 *   required?: boolean, disabled?: boolean, error?: string, helper?: string, inputmode?: string, pattern?: string,
 *   min?: string, max?: string, label?: string, attrs?: object }} o */
export function input(o = {}, describedBy) {
  const id = o.id ?? uid('rds-in');
  const desc = describedBy ?? messages(id, o).describedBy;
  return `<input${attrs({
    class: 'rds-field__input',
    type: o.type ?? 'text',
    value: o.value,
    placeholder: o.placeholder,
    autocomplete: o.autocomplete,
    inputmode: o.inputmode,
    pattern: o.pattern,
    min: o.min,
    max: o.max,
    ...controlAttrs(id, o, desc),
    ...(o.attrs || {}),
  })}>`;
}

export function textarea(o = {}, describedBy) {
  const id = o.id ?? uid('rds-ta');
  const desc = describedBy ?? messages(id, o).describedBy;
  return `<textarea${attrs({ class: 'rds-field__input rds-field__textarea', rows: o.rows ?? 4, placeholder: o.placeholder, ...controlAttrs(id, o, desc), ...(o.attrs || {}) })}>${esc(o.value)}</textarea>`;
}

/** @param {{ options: Array<{id: string, label: string, disabled?: boolean}>, value?: string, placeholder?: string }} o */
export function select(o = {}, describedBy) {
  const id = o.id ?? uid('rds-sel');
  const desc = describedBy ?? messages(id, o).describedBy;
  const head = o.placeholder !== undefined ? `<option value="" disabled${o.value ? '' : ' selected'}>${esc(o.placeholder)}</option>` : '';
  const items = (o.options || [])
    .map((opt) => `<option${attrs({ value: opt.id, selected: opt.id === o.value, disabled: opt.disabled })}>${esc(opt.label)}</option>`)
    .join('');
  return `<select${attrs({ class: 'rds-field__input rds-field__select', ...controlAttrs(id, o, desc), ...(o.attrs || {}) })}>${head}${items}</select>`;
}

/** Search field: a search input with a clear button (the button clears with JS; without JS the Enter key submits). */
export function searchInput(o = {}) {
  const id = o.id ?? uid('rds-search');
  return `<div class="rds-search-field" role="search">
  <label class="rds-field__label" for="${esc(id)}">${esc(o.label ?? 'Search')}</label>
  <div class="rds-search-field__row">${icon('search', 'rds-search-field__icon')}<input${attrs({
    class: 'rds-field__input rds-search-field__input',
    id,
    type: 'search',
    name: o.name,
    value: o.value,
    placeholder: o.placeholder,
    autocomplete: 'off',
    ...(o.attrs || {}),
  })}><button${attrs({ type: 'button', class: 'rds-search-field__clear', 'data-rds-clear': id, hidden: !o.value, 'aria-label': o.clearLabel ?? 'Clear search' })}>${icon('close')}</button></div>
</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Field: label + control + helper / error. kind: text | email | tel | number | date | textarea | select.
// inline: label on the left, control on the right from md. grid: wrap several with fieldGrid().
// ---------------------------------------------------------------------------------------------------------------
/** @param {{ kind?: string, label: string, id?: string, required?: boolean, optional?: boolean, optionalLabel?: string,
 *   helper?: string, error?: string, inline?: boolean, options?: object[] } & object} o */
export function field(o = {}) {
  const id = o.id ?? uid('rds-field');
  const m = messages(id, o);
  const req = o.required ? ' <span class="rds-field__required" aria-hidden="true">*</span>' : '';
  const opt = o.optional ? ` <span class="rds-field__optional">(${esc(o.optionalLabel ?? 'optional')})</span>` : '';
  const kind = o.kind ?? 'text';
  let control;
  if (kind === 'textarea') control = textarea({ ...o, id }, m.describedBy);
  else if (kind === 'select') control = select({ ...o, id }, m.describedBy);
  else control = input({ ...o, id, type: kind }, m.describedBy);
  return `<div class="${cx('rds-field', `rds-field--${kind}`, o.inline && 'rds-field--inline', o.error && 'rds-field--invalid')}">
  <label class="rds-field__label" for="${esc(id)}">${esc(o.label)}${raw(req).html}${raw(opt).html}</label>
  ${control}
  ${m.html}
</div>`;
}

/** Fields side by side: columns 2 or 3 from md, one column on phone. */
export function fieldGrid(items, o = {}) {
  const columns = o.columns === 3 ? 3 : 2;
  return `<div class="rds-field-grid rds-field-grid--${columns}">${content(items)}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Password: a password input with a show/hide button (44px target, aria-pressed). Without JS the button does nothing
// and the password stays hidden.
// ---------------------------------------------------------------------------------------------------------------
export function passwordInput(o = {}) {
  const id = o.id ?? uid('rds-pw');
  const m = messages(id, o);
  return `<div class="rds-password${o.error ? ' rds-password--invalid' : ''}">
  <label class="rds-password__label" for="${esc(id)}">${esc(o.label)}${o.required ? ' <span class="rds-field__required" aria-hidden="true">*</span>' : ''}</label>
  <div class="rds-password__control">
    <input${attrs({ class: 'rds-password__input', type: 'password', id, name: o.name, value: o.value, autocomplete: o.autocomplete ?? 'current-password', required: o.required, disabled: o.disabled, 'aria-invalid': o.error ? 'true' : undefined, 'aria-describedby': m.describedBy })}>
    <button${attrs({ type: 'button', class: 'rds-password__toggle', 'aria-label': 'Show password', 'aria-pressed': 'false', 'data-rds-password-toggle': true, disabled: o.disabled })}>${icon('view')}</button>
  </div>
  ${m.html.replace('rds-field__error', 'rds-password__error').replace('rds-field__helper', 'rds-password__helper')}
</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// One-time code: one box per digit (all named the same, so the form gets the digits in order) or one field.
// Without JS each box is typed separately; the controller adds paste, auto-advance and Backspace.
// ---------------------------------------------------------------------------------------------------------------
export function otpInput(o = {}) {
  const id = o.id ?? uid('rds-otp');
  const length = o.length ?? 6;
  const m = messages(id, o);
  const name = o.name ?? 'code';
  if (o.variant === 'single') {
    return `<div class="rds-otp rds-otp--single">
  <label class="rds-otp__label" for="${esc(id)}">${esc(o.label)}</label>
  <input${attrs({ class: 'rds-otp__single', id, name, type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: length, pattern: `[0-9]{${length}}`, required: o.required, disabled: o.disabled, 'aria-invalid': o.error ? 'true' : undefined, 'aria-describedby': m.describedBy })}>
  ${m.html.replace('rds-field__error', 'rds-otp__error').replace('rds-field__helper', 'rds-otp__helper')}
</div>`;
  }
  const boxes = Array.from({ length }, (_, i) =>
    `<input${attrs({ class: 'rds-otp__box', type: 'text', inputmode: 'numeric', name, autocomplete: i === 0 ? 'one-time-code' : 'off', maxlength: 1, 'aria-label': `Digit ${i + 1} of ${length}`, 'data-rds-otp-box': true, required: o.required, disabled: o.disabled, 'aria-invalid': o.error ? 'true' : undefined, 'aria-describedby': m.describedBy })}>`,
  ).join('');
  return `<div class="rds-otp" id="${esc(id)}" data-rds-otp>
  <span class="rds-otp__label" id="${esc(id)}-label">${esc(o.label)}</span>
  <div class="rds-otp__boxes" role="group" aria-labelledby="${esc(id)}-label">${boxes}</div>
  ${m.html.replace('rds-field__error', 'rds-otp__error').replace('rds-field__helper', 'rds-otp__helper')}
</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Number: a text input (right-aligned, tabular). Without JS the typed text is submitted as is; the controller
// reformats it on blur in the locale (data-locale, data-decimals). The server must parse the locale form.
// ---------------------------------------------------------------------------------------------------------------
export function numberInput(o = {}) {
  const id = o.id ?? uid('rds-num');
  const m = messages(id, o);
  const format = o.format ?? 'integer';
  const locale = o.locale ?? (format === 'vnd' ? 'vi-VN' : 'en-US');
  return `<div class="rds-number${o.error ? ' rds-number--invalid' : ''}">
  <label class="rds-number__label" for="${esc(id)}">${esc(o.label)}</label>
  <div class="rds-number__control">
    <input${attrs({ class: 'rds-number__input', type: 'text', id, name: o.name, value: o.value, inputmode: format === 'decimal' ? 'decimal' : 'numeric', autocomplete: 'off', required: o.required, disabled: o.disabled, 'data-rds-number': true, 'data-locale': locale, 'data-decimals': format === 'decimal' ? 'true' : 'false', 'aria-invalid': o.error ? 'true' : undefined, 'aria-describedby': m.describedBy })}>
    ${format === 'vnd' ? '<span class="rds-number__suffix" aria-hidden="true">₫</span>' : ''}
  </div>
  ${m.html.replace('rds-field__error', 'rds-number__error').replace('rds-field__helper', 'rds-number__helper')}
</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Date: dd/mm/yyyy text (pattern checked by the browser without JS) plus a native date picker. The picker has no
// name, so only the text is submitted; the controller copies the picked date into the text.
// ---------------------------------------------------------------------------------------------------------------
export function dateInput(o = {}) {
  const id = o.id ?? uid('rds-date');
  const m = messages(id, o);
  const pickerId = `${id}-picker`;
  return `<div class="rds-date${o.error ? ' rds-date--invalid' : ''}" data-rds-date>
  <label class="rds-date__label" for="${esc(id)}">${esc(o.label)}${o.required ? ' <span class="rds-field__required" aria-hidden="true">*</span>' : ''}</label>
  <div class="rds-date__control">
    <input${attrs({ class: 'rds-date__input', type: 'text', id, name: o.name, value: o.value, placeholder: 'dd/mm/yyyy', inputmode: 'numeric', pattern: '\\d{2}/\\d{2}/\\d{4}', autocomplete: 'off', required: o.required, disabled: o.disabled, 'aria-invalid': o.error ? 'true' : undefined, 'aria-describedby': m.describedBy })}>
    <label class="rds-date__picker"><span class="rds-date__picker-icon">${icon('calendar')}</span><input${attrs({ type: 'date', id: pickerId, 'aria-label': o.pickerLabel ?? 'Pick a date', min: o.min, max: o.max, disabled: o.disabled, 'data-rds-date-picker': true })}></label>
  </div>
  ${m.html.replace('rds-field__error', 'rds-date__error').replace('rds-field__helper', 'rds-date__helper')}
  ${o.extras ? `<div class="rds-date__slot">${content(o.extras)}</div>` : ''}
</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Choices: checkbox, radio, radioGroup, toggle. Native inputs, so they work without JS.
// ---------------------------------------------------------------------------------------------------------------
function optionRow(kind, o, cls) {
  const id = o.id ?? uid(`rds-${kind}`);
  const helperId = `${id}-helper`;
  const errorId = `${id}-error`;
  const describedBy = [has(o.helper) ? helperId : null, o.error ? errorId : null].filter(Boolean).join(' ') || undefined;
  const text = `<span class="${cls}__text"><span class="${cls}__label">${content(o.label)}</span>${has(o.helper) ? `<span class="${cls}__helper" id="${esc(helperId)}">${content(o.helper)}</span>` : ''}</span>`;
  return { id, describedBy, text, errorId };
}

/** @param {{ label: any, name?: string, value?: string, checked?: boolean, helper?: string, error?: string, disabled?: boolean, required?: boolean, variant?: 'plain'|'selectable' }} o */
export function checkbox(o = {}) {
  const r = optionRow('check', o, 'rds-check');
  const input = `<input${attrs({ class: 'rds-check__input', type: 'checkbox', id: r.id, name: o.name, value: o.value, checked: o.checked, required: o.required, disabled: o.disabled, 'aria-describedby': r.describedBy, 'aria-invalid': o.error ? 'true' : undefined })}>`;
  return `<div class="${cx('rds-check', o.variant === 'selectable' && 'rds-check--selectable', o.error && 'rds-check--invalid')}">
  <label class="rds-check__row">${input}${r.text}</label>
  ${o.error ? `<p class="rds-check__error" id="${esc(r.errorId)}" role="alert">${content(o.error)}</p>` : ''}
</div>`;
}

export function radio(o = {}) {
  const r = optionRow('radio', o, 'rds-radio');
  const input = `<input${attrs({ class: 'rds-radio__input', type: 'radio', id: r.id, name: o.name, value: o.value, checked: o.checked, disabled: o.disabled, 'aria-describedby': r.describedBy })}>`;
  return `<div class="${cx('rds-radio', o.variant === 'selectable' && 'rds-radio--selectable')}"><label class="rds-radio__row">${input}${r.text}</label></div>`;
}

/** @param {{ legend: string, items: object[], error?: string, name: string, value?: string }} o items: radio options */
export function radioGroup(o = {}) {
  const errorId = `${uid('rds-rg')}-error`;
  const rows = (o.items || []).map((item) => radio({ ...item, name: o.name, checked: item.value === o.value, disabled: item.disabled || o.disabled })).join('');
  return `<fieldset class="rds-radio-group"${o.error ? ` aria-describedby="${esc(errorId)}"` : ''}>
  <legend class="rds-radio-group__legend">${esc(o.legend)}</legend>
  ${rows}
  ${o.error ? `<p class="rds-radio-group__error" id="${esc(errorId)}" role="alert">${content(o.error)}</p>` : ''}
</fieldset>`;
}

/** Switch: a checkbox with role=switch inside a label. The label text is the accessible name. */
export function toggle(o = {}) {
  const id = o.id ?? uid('rds-toggle');
  return `<label class="rds-toggle" for="${esc(id)}">
  <span class="rds-toggle__label">${content(o.label)}</span>
  <input${attrs({ class: 'rds-toggle__input', type: 'checkbox', role: 'switch', id, name: o.name, value: o.value ?? 'on', checked: o.checked, disabled: o.disabled, 'aria-describedby': has(o.helper) ? `${id}-helper` : undefined })}>
  <span class="rds-toggle__track" aria-hidden="true"></span>
  <span class="rds-toggle__state" aria-hidden="true">${esc(o.checked ? o.labelOn ?? 'On' : o.labelOff ?? 'Off')}</span>
</label>${has(o.helper) ? `<p class="rds-toggle__helper" id="${esc(id)}-helper">${content(o.helper)}</p>` : ''}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Segmented: 2 to 5 options as one row (role=radiogroup). The radios are visually hidden; the label is the button.
// Arrow keys work natively (radios in one name group).
// ---------------------------------------------------------------------------------------------------------------
export function segmented(o = {}) {
  const options = o.options || [];
  if (options.length < 2 || options.length > 5) throw new Error('rds: segmented needs 2 to 5 options');
  const name = o.name ?? uid('rds-seg');
  const items = options
    .map((opt) => `<label class="rds-segmented__option"><input${attrs({ class: 'rds-segmented__input', type: 'radio', name, value: opt.id, checked: opt.id === o.value, disabled: o.disabled || opt.disabled })}><span>${esc(opt.label)}</span></label>`)
    .join('');
  return `<div class="rds-segmented" role="radiogroup" aria-label="${esc(o.label)}">${items}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Combobox: a text input and a listbox. The listbox is hidden until enhanceForms() opens it; without JS the input is
// a plain text field (the typed text is submitted). options: [{ id, label, disabled? }].
// ---------------------------------------------------------------------------------------------------------------
export function combobox(o = {}) {
  const id = o.id ?? uid('rds-combo');
  const m = messages(id, o);
  const options = (o.options || [])
    .map((opt, i) => `<li${attrs({ role: 'option', id: `${id}-option-${i}`, class: 'rds-combobox__option', 'data-value': opt.id, 'aria-selected': 'false', 'aria-disabled': opt.disabled ? 'true' : undefined })}>${esc(opt.label)}</li>`)
    .join('');
  return `<div class="rds-combobox${o.error ? ' rds-combobox--invalid' : ''}" data-rds-combobox>
  <label class="rds-combobox__label" for="${esc(id)}">${esc(o.label)}${o.required ? ' <span class="rds-field__required" aria-hidden="true">*</span>' : ''}</label>
  <div class="rds-combobox__control">
    <input${attrs({ class: 'rds-combobox__input', type: 'text', role: 'combobox', id, name: o.name, value: o.value, placeholder: o.placeholder, autocomplete: 'off', required: o.required, disabled: o.disabled, 'aria-autocomplete': 'list', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-controls': `${id}-list`, 'aria-invalid': o.error ? 'true' : undefined, 'aria-describedby': m.describedBy })}>
    <div class="rds-combobox__popup" hidden><ul${attrs({ class: 'rds-combobox__list', id: `${id}-list`, role: 'listbox', 'aria-label': o.label })}>${options}</ul></div>
  </div>
  ${m.html.replace('rds-field__error', 'rds-combobox__error').replace('rds-field__helper', 'rds-combobox__helper')}
</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// File upload: the browse button is a label around the native file input, so choosing files works without JS.
// multiple: false (single mode): a new choice replaces the file. The file list, the remove buttons and the
// progress and result line (role=status, fileUploadController) need enhanceForms(); without JS the native input
// shows the selection, and choosing again replaces it (single mode) or the selection (multiple mode).
// ---------------------------------------------------------------------------------------------------------------
export function fileUpload(o = {}) {
  const id = o.id ?? uid('rds-file');
  // The helper sits in the drop zone (with its own id); messages() gives the error line below the list.
  const m = messages(id, { ...o, helper: undefined });
  const helperId = `${id}-helper`;
  const describedBy = [has(o.helper) && !o.error ? helperId : null, o.error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return `<div class="rds-file-upload" data-rds-file-upload>
  <span class="rds-file-upload__label" id="${esc(id)}-label">${esc(o.label)}</span>
  <div class="rds-file-upload__zone">
    <span class="rds-file-upload__hint">${esc(o.dropHint ?? 'Drop files here or')}</span>
    <label class="rds-file-upload__browse">${esc(o.choose ?? 'Choose files')}<input${attrs({ class: 'rds-file-upload__input', type: 'file', id, name: o.name, accept: o.accept, multiple: o.multiple === false ? undefined : true, required: o.required, disabled: o.disabled, 'aria-describedby': describedBy, 'data-rds-file-input': true })}></label>
    ${has(o.helper) ? `<p class="rds-file-upload__helper" id="${esc(helperId)}">${content(o.helper)}</p>` : ''}
  </div>
  <ul class="rds-file-upload__list" aria-label="${esc(o.label)}" data-rds-file-list></ul>
  <p class="rds-file-upload__status rds-sr-only" role="status" aria-live="polite" data-rds-file-status></p>
  ${m.html.replace('rds-field__error', 'rds-file-upload__item-error').replace('rds-field__helper', 'rds-file-upload__helper')}
</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Copy field: read-only value, copy button and a polite status line. Copy needs enhanceForms(); without JS the value
// can still be selected and copied by hand.
// ---------------------------------------------------------------------------------------------------------------
export function copyField(o = {}) {
  const id = o.id ?? uid('rds-copy');
  const m = messages(id, o);
  return `<div class="rds-copy-field" data-rds-copy-field>
  <label class="rds-copy-field__label" for="${esc(id)}">${esc(o.label)}</label>
  <div class="rds-copy-field__row">
    <input${attrs({ class: 'rds-copy-field__value', type: 'text', id, value: o.value, readonly: true, 'aria-describedby': m.describedBy })}>
    <button${attrs({ type: 'button', class: 'rds-copy-field__button', 'data-rds-copy': true, 'data-copied': o.copiedLabel ?? 'Copied', 'data-failed': o.failedLabel ?? 'Copy failed' })}>${esc(o.copyLabel ?? 'Copy')}</button>
  </div>
  <p class="rds-copy-field__status" role="status" aria-live="polite" data-rds-copy-status></p>
  ${m.html.replace('rds-field__helper', 'rds-copy-field__helper')}
</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// FormSection: a collapsible block with <details>; the summary line shows only while closed. Works without JS.
// ---------------------------------------------------------------------------------------------------------------
export function formSection(o = {}) {
  return `<details class="rds-form-section"${o.open ? ' open' : ''}>
  <summary class="rds-form-section__toggle"><span class="rds-form-section__title">${content(o.title)}</span>${icon('chevron-down', 'rds-form-section__chevron')}${has(o.summary) ? `<span class="rds-form-section__summary">${content(o.summary)}</span>` : ''}</summary>
  <div class="rds-form-section__body">${content(o.children)}</div>
</details>`;
}

/** Sticky bottom bar: secondary first in the DOM; primary sits on the right from md and on top on phone. */
export function formActions(o = {}) {
  return `<div class="rds-form-actions" role="group" aria-label="${esc(o.label ?? 'Form actions')}">${content(o.secondary)}${content(o.primary)}</div>`;
}
