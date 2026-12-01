// Tabs and Stepper for apps without React. tabs(o) renders the tablist and the panels; tabsController(doc) makes the
// tabs work (click, Left/Right with wrap, Home/End; focus moves and the tab is selected). Without the controller,
// every panel is visible (the markup renders without JS). stepper(o) is static markup.
import { content, esc, has } from './html.js';

/**
 * @param {{ label: string, items: Array<{ id: string, label: string, content?: any, disabled?: boolean }>, selected?: string, id?: string }} o
 */
export function tabs(o) {
  if (!o || !o.id) throw new Error('rds: tabs needs an id (tab and panel ids are built from it)');
  const sel = o.items.some((i) => i.id === o.selected) ? o.selected : o.items[0]?.id;
  const list = o.items
    .map((i) => {
      const on = i.id === sel;
      return `<button type="button" role="tab" id="${esc(o.id)}-tab-${esc(i.id)}" aria-selected="${on}" aria-controls="${esc(o.id)}-panel-${esc(i.id)}" tabindex="${on ? 0 : -1}" class="rds-tabs__tab${on ? ' rds-tabs__tab--selected' : ''}" data-rds-tab="${esc(i.id)}"${i.disabled ? ' disabled' : ''}>${esc(i.label)}</button>`;
    })
    .join('');
  const panels = o.items
    .map((i) => `<div role="tabpanel" id="${esc(o.id)}-panel-${esc(i.id)}" aria-labelledby="${esc(o.id)}-tab-${esc(i.id)}" tabindex="0" class="rds-tabs__panel" data-rds-panel="${esc(i.id)}">${content(i.content)}</div>`)
    .join('');
  return `<div class="rds-tabs-wrap" data-rds-tabs="${esc(o.id)}"><div class="rds-tabs" role="tablist" aria-label="${esc(o.label)}">${list}</div>${panels}</div>`;
}

/** Makes every tabs() on the page work. Returns { destroy }. Safe to call more than once per document. */
export function tabsController(doc = document) {
  const onClick = (e) => {
    const t = e.target.closest?.('[role="tab"]');
    if (t && !t.disabled) select(t, { focus: false });
  };
  const onKey = (e) => {
    const t = e.target.closest?.('[role="tab"]');
    if (!t) return;
    const tabsEl = [...t.closest('[role="tablist"]').querySelectorAll('[role="tab"]:not([disabled])')];
    const at = tabsEl.indexOf(t);
    let next = null;
    if (e.key === 'ArrowRight') next = tabsEl[(at + 1) % tabsEl.length];
    else if (e.key === 'ArrowLeft') next = tabsEl[(at - 1 + tabsEl.length) % tabsEl.length];
    else if (e.key === 'Home') next = tabsEl[0];
    else if (e.key === 'End') next = tabsEl[tabsEl.length - 1];
    if (!next) return;
    e.preventDefault();
    select(next, { focus: true });
  };
  doc.addEventListener('click', onClick);
  doc.addEventListener('keydown', onKey);
  doc.querySelectorAll('[data-rds-tabs]').forEach((root) => {
    const sel = root.querySelector('[role="tab"][aria-selected="true"]') || root.querySelector('[role="tab"]');
    if (sel) show(root, sel);
  });
  return {
    destroy() {
      doc.removeEventListener('click', onClick);
      doc.removeEventListener('keydown', onKey);
    },
  };
}

function select(tab, { focus }) {
  const root = tab.closest('[data-rds-tabs]');
  show(root, tab);
  if (focus) tab.focus({ preventScroll: true });
}

function show(root, tab) {
  root.querySelectorAll('[role="tab"]').forEach((t) => {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.setAttribute('tabindex', on ? '0' : '-1');
    t.classList.toggle('rds-tabs__tab--selected', on);
  });
  root.querySelectorAll('[role="tabpanel"]').forEach((p) => {
    p.hidden = p.id !== tab.getAttribute('aria-controls');
  });
}

/**
 * Stepper markup: steps with state text in words. state: complete | current | upcoming | error.
 * @param {{ label: string, steps: Array<{ label: string, state: string, detail?: string }>, labels?: object }} o
 */
export function stepper(o) {
  const L = { complete: 'Done', current: 'Current step', upcoming: 'Not started', error: 'Needs attention', ...(o.labels || {}) };
  const items = o.steps
    .map((s, i) => {
      const state = ['complete', 'current', 'upcoming', 'error'].includes(s.state) ? s.state : 'upcoming';
      const mark = state === 'complete' ? '✓' : state === 'error' ? '!' : String(i + 1);
      return `<li class="rds-stepper__step rds-stepper__step--${state}"${state === 'current' ? ' aria-current="step"' : ''}><span class="rds-stepper__marker" aria-hidden="true">${mark}</span><span class="rds-stepper__text"><span class="rds-stepper__label">${esc(s.label)}</span><span class="rds-stepper__state">${esc(L[state])}</span>${has(s.detail) ? `<span class="rds-stepper__detail">${esc(s.detail)}</span>` : ''}</span></li>`;
    })
    .join('');
  return `<ol class="rds-stepper" aria-label="${esc(o.label)}">${items}</ol>`;
}
