// Small controls for plain-HTML pages: the theme choice, the masked-value reveal and the toolbar that moves its
// filters into a sheet on phone. Each controller is one per document; destroy() removes its listeners.
// Storage is read and written through try/catch: a blocked store only loses the choice for this page view.

import { THEME_MODES } from './components.js';

export const PHONE_QUERY = '(max-width: 41.99rem)';

function readStored(key) {
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  if (!key) return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* blocked storage: the choice lasts for this page view */
  }
}

/** Applies a theme mode: light and dark set data-theme on <html>, the matching Carbon theme class, and the theme of every rds-app-frame; system removes data-theme and the classes and sets the frames to system. */
export function applyTheme(mode, doc = document) {
  const root = doc.documentElement;
  if (mode === 'light' || mode === 'dark') root.setAttribute('data-theme', mode);
  else root.removeAttribute('data-theme');
  root.classList.toggle('cds--g10', mode === 'light');
  root.classList.toggle('cds--g100', mode === 'dark');
  // The app frames (rds-app-frame) take the same choice: their theme attribute is light, dark or system.
  doc.querySelectorAll('rds-app-frame').forEach((frame) => frame.setAttribute('theme', mode));
}

/**
 * Theme choice (themeChoice()): on change, applies the mode and stores it under storageKey. On start, the stored
 * mode (if any) is applied and its radio is checked.
 * @param {Document} [doc] @param {{ storageKey?: string }} [o]
 */
export function themeController(doc = document, { storageKey = 'rds-theme' } = {}) {
  const stored = readStored(storageKey);
  const start = THEME_MODES.includes(stored) ? stored : null;
  if (start) {
    applyTheme(start, doc);
    const input = doc.querySelector(`[data-rds-theme][value="${start}"]`);
    if (input) input.checked = true;
  }
  function onChange(e) {
    const input = e.target;
    if (!input || !input.hasAttribute || !input.hasAttribute('data-rds-theme')) return;
    const mode = input.value;
    if (!THEME_MODES.includes(mode)) return;
    applyTheme(mode, doc);
    writeStored(storageKey, mode);
  }
  doc.addEventListener('change', onChange);
  return {
    current: () => doc.documentElement.getAttribute('data-theme') || 'system',
    destroy() {
      doc.removeEventListener('change', onChange);
    },
  };
}

/** Masked value reveal (maskedValue() with canReveal): the button toggles the mask and the full value, and aria-pressed. */
export function revealController(doc = document) {
  function onClick(e) {
    const btn = e.target && e.target.closest ? e.target.closest('[data-rds-reveal]') : null;
    if (!btn) return;
    const wrap = btn.closest('.rds-masked');
    if (!wrap) return;
    const mask = wrap.querySelector('.rds-masked__mask');
    const full = wrap.querySelector('.rds-masked__full');
    if (!mask || !full) return;
    const showing = full.hidden;
    full.hidden = !showing;
    mask.hidden = showing;
    btn.setAttribute('aria-pressed', String(showing));
    const label = showing ? btn.getAttribute('data-label-hide') : btn.getAttribute('data-label-show');
    if (label) {
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
  }
  doc.addEventListener('click', onClick);
  return { destroy: () => doc.removeEventListener('click', onClick) };
}

/**
 * Toolbar (toolbar() with filters): below 42rem the filter controls move into the toolbar's sheet (the Filter button
 * opens it, sheetController handles that), and rds-tbar--phone is set on the toolbar; at 42rem and up they go back
 * to their place in the toolbar. Without JS the filters stay inline.
 */
export function toolbarController(doc = document) {
  const win = doc.defaultView;
  const mq = win && typeof win.matchMedia === 'function' ? win.matchMedia(PHONE_QUERY) : null;

  function apply() {
    const phone = mq ? mq.matches : false;
    doc.querySelectorAll('[data-rds-toolbar]').forEach((tb) => {
      tb.classList.toggle('rds-tbar--phone', phone);
      const home = tb.querySelector('.rds-tbar__home');
      const filters = tb.querySelector('.rds-tbar__filters');
      const sheetBody = tb.querySelector('.rds-tbar__sheet-body');
      if (!home || !filters || !sheetBody) return;
      if (phone && filters.parentElement !== sheetBody) sheetBody.append(filters);
      if (!phone && filters.parentElement !== home) home.append(filters);
    });
  }

  const onChange = () => apply();
  apply();
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
  return {
    apply,
    destroy() {
      if (!mq) return;
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else if (mq.removeListener) mq.removeListener(onChange);
    },
  };
}
