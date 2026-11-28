// The date field (Thời gian) of the forms: the date text, the calendar it was typed in (Loại lịch) and the hint of its
// solar date. One component for every form that takes a date: dateFieldHtml draws it, wireDateField keeps the hint
// current, readDateField reads it. The rules are in calendars.js (toSolar, textSolar, altCalPref) and events.js.
// Dương lịch (the default) keeps the Lịch phụ hint of the device setting; another calendar shows its solar date; "text"
// (Lịch cũ) is kept as typed, with an optional estimated solar year.
import { esc } from './model.js';
import { CAL_VI } from './calendars-vi.js';
import { FORMS_VI } from './forms-vi.js';
import { parseEventDate, parseIso, eventAutoLunar } from './events.js';
import { toSolar, readCalDate, altCalPref, inCalendar, calendarLabel } from './calendars.js';

export const DATE_CAL_OPTS = [['', CAL_VI.opt_duong], ['vn-lunar', CAL_VI.opt_vn], ['cn-lunar', CAL_VI.opt_cn], ['japanese', CAL_VI.opt_jp],
  ['hebrew', CAL_VI.opt_he], ['islamic-umalqura', CAL_VI.opt_is], ['text', CAL_VI.opt_text]];

// The hint under the field: the solar date of a converted Thời gian ("≈ 21/1/1985 dương lịch"), the error when it cannot
// be converted, or for Dương lịch the Lịch phụ hint. Display only: nothing is stored from it.
export function dateHint(text, cal) {
  if (cal === 'text') return CAL_VI.hint_text;
  if (cal) {
    const r = toSolar(text, cal);
    if (r.error) return r.error;
    if (!r.from) return '';
    const shown = r.kind === 'exact' ? (([y, m, d]) => `${+d}/${+m}/${y}`)(r.from.split('-')) : r.from;
    return CAL_VI.hint_solar.replace('{v}', shown);
  }
  const pref = altCalPref();
  if (pref === 'none') return '';
  if (!pref) { const a = eventAutoLunar(text); return a ? FORMS_VI.lunar_hint.replace('{v}', a) : ''; }
  const p = parseEventDate(text);
  if (p.kind !== 'exact' || !p.from) return '';
  const iso = parseIso(p.from);
  const r = iso && iso.d !== null && iso.m !== null ? inCalendar(iso.d, iso.m, iso.y, pref) : null;
  return r ? `≈ ${calendarLabel(r)}` : '';
}

// The year of Lịch cũ, drawn only while that calendar is chosen (no hidden controls in the page): a link button that opens
// one 4-digit input, or the input itself when a year is already given. name: the input name (the person form), or ''.
const yearLabelHtml = (year, name) => `<label class="fld" data-df-year-lbl>${esc(CAL_VI.year_label)}<input data-f="date_year"${name ? ` name="${esc(name)}"` : ''} inputmode="numeric" maxlength="4" value="${esc(year)}" autocomplete="off"></label>`;
const yearBlockHtml = (year, name) => `<div data-df-year>${year ? yearLabelHtml(year, name) : `<button type="button" class="btn ter sm" data-df-year-btn>${esc(CAL_VI.year_add)}</button>`}</div>`;
// The year's input name: the calendar's name with _year in place of _cal (the person form); '' for the event form.
const yearNameOf = (root) => { const cn = root.querySelector('[data-f="date_cal"]')?.getAttribute('name') || ''; return cn.endsWith('_cal') ? cn.replace(/_cal$/, '_year') : ''; };
// The "+ Năm dương lịch ước tính" button opens the input in its place.
function bindYearBtn(root) {
  const b = root.querySelector('[data-df-year-btn]'); if (!b) return;
  b.addEventListener('click', () => { const blk = b.closest('[data-df-year]'); blk.innerHTML = yearLabelHtml('', yearNameOf(root)); blk.querySelector('input')?.focus(); });
}

// The field: label (Thời gian), optional help HTML (already escaped by the caller), the calendar select and the text.
// For "text" an optional estimated year: a link button that shows one 4-digit input (open when year is given).
// names (optional, the person form): the input names of the text, the calendar and the year, so the form reads them with its
// other fields. Without names the field is read from its data-f attributes (readDateField).
export function dateFieldHtml({ id, label, text = '', cal = '', help = '', year = '', names = null }) {
  const c = cal || ''; const h = dateHint(text, c);
  const nm = (k) => (names && names[k] ? ` name="${esc(names[k])}"` : '');
  return `<div class="fld evx-dt"><span class="evx-dt-h"><label for="${esc(id)}">${esc(label)}</label>${help}</span>
    <div class="evx-dt-row"><select data-f="date_cal"${nm('cal')} aria-label="${esc(CAL_VI.type_label)}">${DATE_CAL_OPTS.map(([k, t]) => `<option value="${k}" ${k === c ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><input id="${esc(id)}" data-f="date_text"${nm('text')} value="${esc(text)}" autocomplete="off" placeholder="vd 1981, 3/1981, 1980–1981"></div>
    <p class="sub evx-lunar" data-lunar-hint${h ? '' : ' hidden'}>${esc(h)}</p>${c === 'text' ? yearBlockHtml(year, names && names.year ? names.year : '') : ''}</div>`;
}

// Draws the year block while Lịch cũ is chosen and removes it otherwise.
function showYearBlock(root, c) {
  const cur = root.querySelector('[data-df-year]');
  if (c !== 'text') { cur?.remove(); return; }
  if (cur) return;
  root.querySelector('[data-lunar-hint]').insertAdjacentHTML('afterend', yearBlockHtml('', yearNameOf(root)));
  bindYearBtn(root);
}
// The hint follows the text and the calendar; the year block follows the calendar.
export function paintDateField(root) {
  const dt = root.querySelector('[data-f="date_text"]'); const hint = root.querySelector('[data-lunar-hint]'); const cal = root.querySelector('[data-f="date_cal"]');
  if (!dt || !hint) return;
  const c = cal ? cal.value : '';
  const t = dateHint(dt.value, c); hint.hidden = !t; hint.textContent = t;
  showYearBlock(root, c);
}

// Keeps the hint and the year block current while the date or the calendar changes.
export function wireDateField(root) {
  const dt = root.querySelector('[data-f="date_text"]'); const cal = root.querySelector('[data-f="date_cal"]');
  if (!dt) return;
  dt.addEventListener('input', () => paintDateField(root));
  cal?.addEventListener('change', () => paintDateField(root));
  bindYearBtn(root);
}

// Reads the field: { date_text, date_cal, date_kind, date_from, date_to } (date_cal null for Dương lịch), or { error }.
// "text" keeps the date as typed; its estimated year (if any) becomes an 'about' date. The rules: calendars.js readCalDate.
export function readDateField(root) {
  return readCalDate({
    text: root.querySelector('[data-f="date_text"]')?.value,
    cal: root.querySelector('[data-f="date_cal"]')?.value,
    year: root.querySelector('[data-f="date_year"]')?.value,
  });
}
