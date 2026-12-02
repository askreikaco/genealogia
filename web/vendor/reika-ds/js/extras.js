// Extras: pictograms, kanban board, rating (bars, score, segmented input), redacted text and thumbnail grid.
// Plain HTML with no JS needed: the move menu is a <details>, rating is radio buttons, thumbnails link to the image.
// Styles: web.css (rds-pictogram, rds-kanban, rds-rating-*, rds-score, rds-redacted, rds-thumb-grid).
import { attrs, content, esc, has, safeHref } from './html.js';

// ---------------------------------------------------------------------------------------------------------------
// pictogram: 64px illustration. Same shapes as the React components (Pictogram.tsx). Decorative unless label is set.
// ---------------------------------------------------------------------------------------------------------------
const PICTOGRAMS = {
  passkey: '<circle class="rds-pictogram__fg" cx="24" cy="32" r="10"/><circle class="rds-pictogram__hole" cx="24" cy="32" r="4"/><rect class="rds-pictogram__fg" x="32" y="29" width="22" height="6"/><rect class="rds-pictogram__fg" x="45" y="35" width="4" height="7"/><rect class="rds-pictogram__fg" x="52" y="35" width="4" height="5"/>',
  authenticator: '<rect class="rds-pictogram__fg" x="20" y="8" width="24" height="48"/><rect class="rds-pictogram__hole" x="24" y="14" width="16" height="36"/><rect class="rds-pictogram__fg" x="26" y="22" width="12" height="4"/><rect class="rds-pictogram__fg" x="26" y="30" width="12" height="4"/><rect class="rds-pictogram__fg" x="26" y="38" width="7" height="4"/>',
  'email-code': '<rect class="rds-pictogram__fg" x="8" y="18" width="48" height="30"/><path class="rds-pictogram__line" d="M8 18 32 35 56 18"/><rect class="rds-pictogram__fg" x="20" y="8" width="24" height="10"/><rect class="rds-pictogram__hole" x="23" y="11" width="18" height="4"/>',
};

/** @param {'passkey'|'authenticator'|'email-code'} name @param {{ label?: string, cls?: string }} [o] */
export function pictogram(name, o = {}) {
  if (!PICTOGRAMS[name]) throw new Error(`rds: unknown pictogram "${name}"`);
  const labelled = Boolean(o.label);
  const cls = ['rds-pictogram', o.cls].filter(Boolean).join(' ');
  return `<svg${attrs({ class: cls, viewBox: '0 0 64 64', role: labelled ? 'img' : undefined, 'aria-label': o.label, 'aria-hidden': labelled ? undefined : 'true', focusable: 'false' })}><rect class="rds-pictogram__bg" x="2" y="2" width="60" height="60"/>${PICTOGRAMS[name]}</svg>`;
}

// ---------------------------------------------------------------------------------------------------------------
// kanban: columns with header and count, cards, and a Move to menu per card (a <details>, keyboard native).
// moveHref(card, fromColumnId, toColumnId) returns the link (for example a form POST route); default '#'.
// ---------------------------------------------------------------------------------------------------------------
/**
 * @param {{ label?: string, columns: Array<{ id: string, title: any, cards: Array<{ id: string, title: any, meta?: any }> }>,
 *   moveHref?: (card: object, from: string, to: string) => string, labels?: { moveTo?: string, empty?: string, cards?: string } }} o
 */
export function kanban(o) {
  if (!o || !Array.isArray(o.columns)) throw new Error('rds: kanban needs columns');
  const L = { moveTo: 'Move to…', empty: 'No cards', cards: 'cards', ...(o.labels || {}) };
  const cols = o.columns.map((col) => {
    const cards = col.cards.map((card) => {
      const body = `<span class="rds-kanban__card-title">${content(card.title)}</span>${has(card.meta) ? `<span class="rds-kanban__card-meta">${content(card.meta)}</span>` : ''}`;
      const others = o.columns.filter((c) => c.id !== col.id);
      const menu = others.length
        ? `<details class="rds-kanban__move"><summary class="rds-kanban__move-btn">${esc(L.moveTo)}</summary><ul class="rds-kanban__move-list">${others
            .map((c) => `<li><a class="rds-kanban__move-item" href="${esc(safeHref(o.moveHref ? o.moveHref(card, col.id, c.id) : '#'))}">${content(c.title)}</a></li>`)
            .join('')}</ul></details>`
        : '';
      return `<li class="rds-kanban__card"><div class="rds-kanban__card-body">${body}</div>${menu}</li>`;
    });
    const empty = col.cards.length === 0 ? `<li class="rds-kanban__empty">${esc(L.empty)}</li>` : '';
    const id = esc(`${col.id}-title`);
    return `<section class="rds-kanban__col" aria-labelledby="${id}"><header class="rds-kanban__head"><h3 class="rds-kanban__title" id="${id}">${content(col.title)}</h3><span class="rds-kanban__count">${col.cards.length}<span class="rds-vh"> ${esc(L.cards)}</span></span></header><ul class="rds-kanban__cards">${empty}${cards.join('')}</ul></section>`;
  });
  return `<div${attrs({ class: 'rds-kanban', role: 'region', 'aria-label': o.label })}>${cols.join('')}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// rating: ratingBars (one 1-5 bar per criterion), scoreBadge (overall), ratingInput (segmented radios, 44px).
// ---------------------------------------------------------------------------------------------------------------
const clamp = (n) => (n === undefined || n === null || Number.isNaN(Number(n)) ? 0 : Math.min(5, Math.max(0, Math.round(Number(n)))));
// Shown value: one decimal, not the rounded bar step (4.5 shows "4.5", 4 shows "4.0").
const oneDecimal = (n) => (n === undefined || n === null || Number.isNaN(Number(n)) ? 0 : Math.min(5, Math.max(0, Number(n)))).toFixed(1);

/** @param {{ criteria: Array<{ id: string, label: any, value?: number }>, max?: number, label?: string }} o */
export function ratingBars(o) {
  const max = o.max ?? 5;
  const rows = o.criteria
    .map((c) => {
      const v = clamp(c.value);
      return `<li class="rds-rating-bars__row"><span class="rds-rating-bars__label">${content(c.label)}</span><span class="rds-rating-bars__track" aria-hidden="true"><span class="rds-rating-bars__fill rds-rating-bars__fill--${v}"></span></span><span class="rds-rating-bars__value">${oneDecimal(c.value)} / ${max}</span></li>`;
    })
    .join('');
  return `<ul${attrs({ class: 'rds-rating-bars', 'aria-label': o.label })}>${rows}</ul>`;
}

/** @param {{ score: number, max?: number, label?: any }} o */
export function scoreBadge(o) {
  const shown = Number.isFinite(Number(o.score)) ? Number(o.score).toFixed(1) : '–';
  const max = o.max ?? 5;
  const name = `${shown} of ${max}${has(o.label) ? `, ${o.label}` : ''}`;
  return `<span${attrs({ class: 'rds-score', role: 'img', 'aria-label': name })}><span class="rds-score__value" aria-hidden="true">${esc(shown)}</span><span class="rds-score__max" aria-hidden="true">/ ${esc(max)}</span>${has(o.label) ? `<span class="rds-score__label" aria-hidden="true">${content(o.label)}</span>` : ''}</span>`;
}

/**
 * Segmented 1-5 rating per criterion. Each segment is a native radio; the group submits with the form.
 * @param {{ name: string, label?: string, criteria: Array<{ id: string, label: any }>, value?: Record<string, number> }} o
 */
export function ratingInput(o) {
  const rows = o.criteria
    .map((c) => {
      const group = `${o.name}-${c.id}`;
      const nameId = `${group}-name`;
      const segs = [1, 2, 3, 4, 5]
        .map((v) => {
          const checked = o.value && o.value[c.id] === v ? true : undefined;
          return `<label class="rds-rating-input__segment"><input class="rds-rating-input__input"${attrs({ type: 'radio', name: group, value: String(v), checked })}><span class="rds-rating-input__text">${v}</span></label>`;
        })
        .join('');
      return `<div class="rds-rating-input__row"><span class="rds-rating-input__label" id="${esc(nameId)}">${content(c.label)}</span><div class="rds-rating-input__segments" role="radiogroup" aria-labelledby="${esc(nameId)}">${segs}</div></div>`;
    })
    .join('');
  return `<div${attrs({ class: 'rds-rating-input', role: 'group', 'aria-label': o.label })}>${rows}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// redactedText: a placeholder for a value the viewer may not see. The value itself is never written to the page.
// ---------------------------------------------------------------------------------------------------------------
/** @param {{ label?: string, placeholder?: string, block?: boolean }} [o] label = accessible name and tooltip; placeholder = visible text. */
export function redactedText(o = {}) {
  const label = o.label ?? 'Hidden for privacy';
  const placeholder = o.placeholder ?? 'Hidden for privacy';
  const cls = ['rds-redacted', o.block ? 'rds-redacted--block' : ''].filter(Boolean).join(' ');
  return `<span${attrs({ class: cls, role: 'img', 'aria-label': label, title: label })}><span class="rds-redacted__text" aria-hidden="true">${esc(placeholder)}</span></span>`;
}

// thumbGrid: square thumbnails in a grid. Each one links to the full image (opens without JS).
/** @param {{ images: Array<{ src: string, alt: string }>, label?: string }} o */
export function thumbGrid(o) {
  const items = o.images
    .map((img) => `<li><a class="rds-thumb-grid__btn" href="${esc(img.src)}" aria-label="${esc(img.alt)}"><img class="rds-thumb-grid__img" src="${esc(img.src)}" alt="" loading="lazy" decoding="async"></a></li>`)
    .join('');
  return `<ul${attrs({ class: 'rds-thumb-grid', 'aria-label': o.label })}>${items}</ul>`;
}

