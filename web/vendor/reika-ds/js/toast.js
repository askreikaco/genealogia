// Toast queue for apps without React: toast(options) returns a handle { id, dismiss() }. Same rules as
// <ToastProvider> in @reika-ds/react: at most 3 visible, the rest wait in order; timeout 6 s (0 = until dismissed);
// hover or focus inside a toast pauses its timer; the region is aria-live="polite" and sits in the DOM once.
// Markup: <div class="rds-toast-region" role="region" aria-live="polite"> with .rds-toast items.
import { esc } from './html.js';

export const MAX_VISIBLE = 3;
const DEFAULT_TIMEOUT = 6000;

/**
 * @param {{ title: string, text?: string, kind?: 'info'|'success'|'warning'|'error',
 *   action?: { label: string, onClick: () => void }, timeout?: number, closeLabel?: string, regionLabel?: string,
 *   doc?: Document }} o
 * @returns {{ id: string, dismiss: () => void }}
 */
export function toast(o) {
  if (!o || !o.title) throw new Error('rds: toast needs a title');
  const doc = o.doc || globalThis.document;
  const state = store(doc, o);
  state.seq += 1;
  const entry = { id: `rds-toast-${state.seq}`, o };
  state.queue.push(entry);
  pump(state);
  return { id: entry.id, dismiss: () => dismissEntry(state, entry.id) };
}

// One store per document: the queue, the visible entries and the region element.
const stores = new WeakMap();
function store(doc, o) {
  let s = stores.get(doc);
  if (!s || !s.region.isConnected) {
    const region = doc.createElement('div');
    region.className = 'rds-toast-region';
    region.setAttribute('role', 'region');
    region.setAttribute('aria-label', o.regionLabel || 'Notifications');
    region.setAttribute('aria-live', 'polite');
    doc.body.appendChild(region);
    s = { doc, region, queue: [], visible: [], seq: 0, labels: { close: o.closeLabel || 'Close' } };
    stores.set(doc, s);
  }
  return s;
}

function pump(s) {
  while (s.visible.length < MAX_VISIBLE && s.queue.length > 0) {
    const entry = s.queue.shift();
    s.visible.push(entry);
    render(s, entry);
  }
}

function dismissEntry(s, id) {
  const q = s.queue.findIndex((e) => e.id === id);
  if (q >= 0) s.queue.splice(q, 1);
  const v = s.visible.findIndex((e) => e.id === id);
  if (v >= 0) {
    const [entry] = s.visible.splice(v, 1);
    if (entry.el) entry.el.remove();
    clearTimeout(entry.timer);
    pump(s);
  }
}

function arm(s, entry) {
  const total = entry.o.timeout ?? DEFAULT_TIMEOUT;
  clearTimeout(entry.timer);
  entry.timer = null;
  if (total > 0 && !entry.paused) {
    entry.started = Date.now();
    entry.timer = setTimeout(() => dismissEntry(s, entry.id), entry.remaining);
  }
}

function render(s, entry) {
  const { o } = entry;
  const total = o.timeout ?? DEFAULT_TIMEOUT;
  entry.remaining = total;
  entry.paused = false;
  const kind = ['info', 'success', 'warning', 'error'].includes(o.kind) ? o.kind : 'info';
  const el = s.doc.createElement('div');
  el.className = `rds-toast rds-toast--${kind}`;
  el.id = entry.id;
  el.setAttribute('role', kind === 'warning' || kind === 'error' ? 'alert' : 'status');
  el.innerHTML =
    `<div class="rds-toast__body"><p class="rds-toast__title">${esc(o.title)}</p>${o.text ? `<p class="rds-toast__text">${esc(o.text)}</p>` : ''}</div>` +
    (o.action ? `<button type="button" class="rds-toast__action">${esc(o.action.label)}</button>` : '') +
    `<button type="button" class="rds-toast__close" aria-label="${esc(s.labels.close)}" title="${esc(s.labels.close)}"><span aria-hidden="true">×</span></button>`;
  const [actionBtn, closeBtn] = o.action ? [el.querySelector('.rds-toast__action'), el.querySelector('.rds-toast__close')] : [null, el.querySelector('.rds-toast__close')];
  if (actionBtn) {
    actionBtn.addEventListener('click', () => {
      o.action.onClick();
      dismissEntry(s, entry.id);
    });
  }
  closeBtn.addEventListener('click', () => dismissEntry(s, entry.id));
  const pause = () => {
    if (entry.paused) return;
    entry.paused = true;
    el.classList.add('rds-toast--paused');
    if (entry.timer) {
      entry.remaining = Math.max(0, entry.remaining - (Date.now() - entry.started));
      clearTimeout(entry.timer);
      entry.timer = null;
    }
  };
  const resume = () => {
    if (!entry.paused) return;
    entry.paused = false;
    el.classList.remove('rds-toast--paused');
    arm(s, entry);
  };
  el.addEventListener('mouseenter', pause);
  el.addEventListener('mouseleave', resume);
  el.addEventListener('focusin', pause);
  el.addEventListener('focusout', (e) => {
    if (!el.contains(e.relatedTarget)) resume();
  });
  entry.el = el;
  s.region.appendChild(el);
  arm(s, entry);
}


