// personItem: the one person row for giapha (conv §36, "few components": variants and options, not copies).
// A calmRow (ui.js) with the person's surname tile, sex mark and rank+name, so every list shows a person the same way.
// Pages pass only what they show: sub (html, escaped by the caller), badge (html), attrs, href, action.
// One link (or one button for pickers) per row; the optional trailing action is a sibling, never nested.
// Variants: row (default: tile, chevron; dense for the compact picker list; tile:false for pickers that show no tile);
// card (phone search card, Tìm: no tile, flag = warn edge, foot = html under the sub line, action = icon button);
// compact (an option of a suggestion list or a picker, role=option: the name and one line of text; on = highlighted,
// sep = divider above (the last option of a list), tag 'div' for a list whose options are not buttons).
import { calmRow, surnameTile, sexMark, sexClass, CI, neutralTile } from './ui.js';
import { esc, years, spousesOf } from './model.js';
import { nameOf, displayName, isPrivatePerson, redactHtml, LOCK_PATH } from './hidden.js';

// A hidden person has no sex for the viewer: no gender mark, colour or class (the server sends none; this is the guard).
const sexOf = (p) => (isPrivatePerson(p) ? '' : p?.sex || '');

// The avatar of a person, by what the record says: a hidden person (private) a neutral lock; a visible record with no name
// a neutral person outline; otherwise the surname tile. Never a letter from the label or from punctuation.
const LOCK_SVG = `<path d="${LOCK_PATH}"/>`;
export const personTile = (p) => (isPrivatePerson(p) ? neutralTile(LOCK_SVG) : p?.name ? surnameTile(p.name) : neutralTile(CI.user));

// A missing record (an unknown id) reads as an empty person, never a crash.
const titleOf = (p0, sep = ' ') => { const p = p0 || {}; return p.rank && !isPrivatePerson(p) ? `${p.rank}${sep}${displayName(p)}` : displayName(p); };
// The title as html: a hidden person's name is a redacted bar (no text in the page), any other name is escaped text.
export const titleHtml = (p, sep = ' ') => (isPrivatePerson(p) ? redactHtml('name') : esc(titleOf(p, sep)));

export function personItem(p, opts = {}) {
  if (opts.variant === 'card') return personCard(p, opts);
  if (opts.variant === 'compact') return personOption(p, opts);
  if (opts.variant === 'tree') return personTree(p, opts);
  const { href = '', attrs = '', sub = '', badge = '', tile = true, dense = false, trailing, action = '' } = opts;
  return calmRow({
    href, attrs, dense, action,
    tile: tile ? personTile(p) : '',
    title: titleOf(p), titleHtml: titleHtml(p), sex: sexOf(p), badge,
    subtitle: sub,
    trailing: trailing ?? (href ? 'chevron' : 'none'),
  });
}

// One card: a link (name, sex mark, badge, sub, foot) and one trailing action as a sibling, never inside the link.
function personCard(p, { href = '', sub = '', badge = '', foot = '', flag = false, action = '' }) {
  return `<div class="pi-card${flag ? ' flag' : ''}"><a class="grow" href="${esc(href)}"><b>${titleHtml(p)}${sexMark(sexOf(p))}</b>${badge}<span class="sub">${sub}</span>${foot}</a>${action}</div>`;
}

// One option: the name line and a text line. attrs: role and data-* for the page's handler (no sex mark, no tile).
function personOption(p, { attrs = '', sub = '', on = false, sep = false, tag = 'button' }) {
  const cls = `pi-opt${on ? ' on' : ''}${sep ? ' sep' : ''}`;
  const inner = `<b>${titleHtml(p)}</b><span>${sub}</span>`;
  return tag === 'div' ? `<div class="${cls}" ${attrs}>${inner}</div>` : `<button type="button" class="${cls}" ${attrs}>${inner}</button>`;
}

// Cây row: a div with the indent (--d). The link covers the name line and the sub line; action (the toggle) is a sibling.
// A row without href is the highlighted person of a list (the same card, not a link).
function personTree(p, { depth = 0, href = '', sub = '', badge = '', hit = false, on = false, attrs = '', action = '' }) {
  const inner = `<b>${titleHtml(p, ' · ')}${sexMark(sexOf(p))}</b>${badge}<span class="sub">${sub}</span>`;
  const body = href ? `<a href="${esc(href)}" class="tnm">${inner}</a>` : `<div class="tnm" aria-current="true">${inner}</div>`;
  return `<div class="tn ${sexClass(sexOf(p))}${hit ? ' hit' : ''}${on ? ' sel' : ''}" ${attrs} style="--d:${depth}">${body}${action}</div>`;
}

// The spouse row under a card (Cây list and Tổ tiên): "Vợ <name>" for a man's wife, "Chồng <name>" for a woman's husband,
// indented with its card. n: the number of the spouse when the person has more than one (multi). id: the spouse's person id
// (a link to href) or none (a plain row). sex '' (a private person) gives no colour.
export function spouseRow({ name, note = '', n = 1, multi = false, id = '', href = '', hit = false, sex = '', depth = 0 }) {
  const lab = sex === 'f' ? 'Chồng' : 'Vợ';
  const cls = `tsp${hit ? ' hit' : ''}${sex === 'f' ? ' m' : ''}`;
  const inner = `<span class="tsl">${lab}${multi ? ' ' + n : ''}</span><b>${esc(name)}</b>${note ? `<span class="sub">${esc(note)}</span>` : ''}`;
  return id ? `<a href="${esc(href)}" class="${cls}" style="--d:${depth}">${inner}</a>` : `<div class="${cls}" style="--d:${depth}">${inner}</div>`;
}
// The spouses of a person as spouseRow input: the marriages on record (M.inlaws, each with its own link) or else the spouse
// text of the person's data. A private spouse shows the privacy label (nameOf), never the name.
export function spouseList(M, p) {
  const inl = M.inlaws(p.id);
  const list = inl.length ? inl.map((q) => ({ n: q.data.spouse_n, name: nameOf(q.data), note: years(q.data), id: q.id })) : spousesOf(p.data);
  return { list, multi: spousesOf(p.data).length > 1 };
}
