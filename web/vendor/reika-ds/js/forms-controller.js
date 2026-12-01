// Behaviour for the plain-HTML form controls in forms.js. Call enhanceForms(root) once after the markup is in the
// page; it uses event delegation, so markup added later works too. Without this call every control still submits.
//  - password: the Show/Hide button toggles the input type and aria-pressed;
//  - otp boxes: digits only, auto-advance, Backspace goes back, a paste fills the boxes from the focused one;
//  - number: reformats on blur in data-locale (separators from Intl), data-decimals=false refuses decimals;
//  - date: a picked date fills the dd/mm/yyyy text; typed dates get a validity message for a day that does not exist;
//  - combobox: filter as you type, ArrowUp/Down move (aria-activedescendant), Enter picks, Escape closes;
//  - copy: copies the value next to the button and sets the status line (failed text on error);
//  - file: drag highlight on the zone and a list of the chosen files (name and size).
// Returns { destroy() } to remove the listeners.

import { icon } from './html.js';

const isoToDisplay = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

// Real-day check for dd/mm/yyyy text: '' when valid or empty, else the reason.
export function dateTextError(text) {
  if (text.trim() === '') return '';
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return 'Use dd/mm/yyyy';
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? '' : 'This date does not exist';
}

// Locale separators from Intl, so "1.234.567" parses in vi-VN and "1,234,567" in en-US.
export function parseLocale(text, locale, decimals) {
  const compact = String(text).replace(/[\s  ]/g, '');
  if (compact === '') return { value: null, valid: true };
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
  const group = parts.find((p) => p.type === 'group')?.value ?? ',';
  const dec = parts.find((p) => p.type === 'decimal')?.value ?? '.';
  let s = group.trim() ? compact.split(group).join('') : compact;
  if (!decimals && s.includes(dec)) return { value: null, valid: false };
  if (dec !== '.') s = s.split(dec).join('.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { value: null, valid: false };
  return { value: Number(s), valid: true };
}

function formatLocale(value, locale, decimals) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: decimals ? 20 : 0 }).format(value);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function enhanceForms(root = document) {
  const win = root.defaultView || window;
  const cleanups = [];
  const on = (type, handler, capture = false) => {
    root.addEventListener(type, handler, capture);
    cleanups.push(() => root.removeEventListener(type, handler, capture));
  };
  const doc = root.ownerDocument || root;

  // ---- password -------------------------------------------------------------------------------------------
  on('click', (event) => {
    const btn = event.target.closest?.('[data-rds-password-toggle]');
    if (!btn) return;
    const input = btn.closest('.rds-password')?.querySelector('.rds-password__input');
    if (!input) return;
    const shown = input.type === 'password';
    input.type = shown ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(shown));
    btn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
    btn.innerHTML = icon(shown ? 'view-off' : 'view');
  });

  // ---- otp -----------------------------------------------------------------------------------------------
  const boxesOf = (el) => [...el.closest('[data-rds-otp]').querySelectorAll('[data-rds-otp-box]')];
  on('input', (event) => {
    const box = event.target;
    if (!box.matches?.('[data-rds-otp-box]')) return;
    const digit = box.value.replace(/\D/g, '').slice(-1);
    box.value = digit;
    if (digit) boxesOf(box)[boxesOf(box).indexOf(box) + 1]?.focus();
  });
  on('keydown', (event) => {
    const box = event.target;
    if (!box.matches?.('[data-rds-otp-box]')) return;
    const boxes = boxesOf(box);
    const i = boxes.indexOf(box);
    if (event.key === 'Backspace' && box.value === '' && i > 0) {
      event.preventDefault();
      boxes[i - 1].value = '';
      boxes[i - 1].focus();
    }
  });
  on('paste', (event) => {
    const box = event.target;
    if (!box.matches?.('[data-rds-otp-box]')) return;
    event.preventDefault();
    const digits = (event.clipboardData?.getData('text') || '').replace(/\D/g, '');
    if (!digits) return;
    const boxes = boxesOf(box);
    const start = boxes.indexOf(box);
    [...digits].slice(0, boxes.length - start).forEach((d, k) => {
      boxes[start + k].value = d;
    });
    boxes[Math.min(start + digits.length, boxes.length - 1)].focus();
  });

  // ---- number --------------------------------------------------------------------------------------------
  on('blur', (event) => {
    const input = event.target;
    if (!input.matches?.('[data-rds-number]')) return;
    const decimals = input.dataset.decimals !== 'false';
    const parsed = parseLocale(input.value, input.dataset.locale || 'en-US', decimals);
    input.setAttribute('aria-invalid', parsed.valid ? 'false' : 'true');
    if (parsed.valid && parsed.value !== null) input.value = formatLocale(parsed.value, input.dataset.locale || 'en-US', decimals);
  }, true);

  // ---- date -----------------------------------------------------------------------------------------------
  on('change', (event) => {
    const picker = event.target;
    if (!picker.matches?.('[data-rds-date-picker]')) return;
    const text = picker.closest('[data-rds-date]').querySelector('.rds-date__input');
    text.value = isoToDisplay(picker.value);
    text.setCustomValidity('');
    text.removeAttribute('aria-invalid');
  });
  on('blur', (event) => {
    const text = event.target;
    if (!text.matches?.('.rds-date__input')) return;
    const message = dateTextError(text.value);
    text.setCustomValidity(message);
    if (message) text.setAttribute('aria-invalid', 'true');
    else text.removeAttribute('aria-invalid');
  }, true);

  // ---- combobox -------------------------------------------------------------------------------------------
  const combo = (el) => el.closest?.('[data-rds-combobox]');
  const rowsOf = (wrap) => [...wrap.querySelectorAll('.rds-combobox__option')];
  const setActive = (wrap, index) => {
    const input = wrap.querySelector('[role="combobox"]');
    const rows = rowsOf(wrap).filter((r) => !r.hidden && r.getAttribute('aria-disabled') !== 'true');
    rows.forEach((r) => r.removeAttribute('data-active'));
    if (!rows.length) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    const at = ((index % rows.length) + rows.length) % rows.length;
    rows[at].setAttribute('data-active', 'true');
    input.setAttribute('aria-activedescendant', rows[at].id);
    rows[at].scrollIntoView?.({ block: 'nearest' });
    wrap.dataset.active = String(at);
  };
  const openList = (wrap, open) => {
    const input = wrap.querySelector('[role="combobox"]');
    wrap.querySelector('.rds-combobox__popup').hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    if (!open) {
      input.removeAttribute('aria-activedescendant');
      delete wrap.dataset.active;
    }
  };
  const pick = (wrap, row) => {
    const input = wrap.querySelector('[role="combobox"]');
    input.value = row.textContent;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
    openList(wrap, false);
    input.focus();
  };
  on('input', (event) => {
    const wrap = combo(event.target);
    if (!wrap || event.target.getAttribute('role') !== 'combobox') return;
    const needle = event.target.value.trim().toLowerCase();
    for (const row of rowsOf(wrap)) row.hidden = needle !== '' && !row.textContent.toLowerCase().includes(needle);
    openList(wrap, rowsOf(wrap).some((r) => !r.hidden));
  });
  on('keydown', (event) => {
    const wrap = combo(event.target);
    if (!wrap || event.target.getAttribute('role') !== 'combobox') return;
    const open = event.target.getAttribute('aria-expanded') === 'true';
    const at = Number(wrap.dataset.active ?? -1);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) openList(wrap, true);
      setActive(wrap, event.key === 'ArrowDown' ? at + 1 : at - 1);
    } else if (event.key === 'Enter' && open) {
      const active = wrap.querySelector('[data-active="true"]');
      if (active) {
        event.preventDefault();
        pick(wrap, active);
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      openList(wrap, false);
    }
  });
  on('mousedown', (event) => {
    const row = event.target.closest?.('.rds-combobox__option');
    if (!row) return;
    event.preventDefault();
    const wrap = combo(row);
    if (wrap) pick(wrap, row);
  });
  on('focusout', (event) => {
    const wrap = combo(event.target);
    if (wrap && event.target.getAttribute('role') === 'combobox') openList(wrap, false);
  });

  // ---- copy -----------------------------------------------------------------------------------------------
  on('click', async (event) => {
    const btn = event.target.closest?.('[data-rds-copy]');
    if (!btn) return;
    const wrap = btn.closest('[data-rds-copy-field]');
    const status = wrap.querySelector('[data-rds-copy-status]');
    try {
      await navigator.clipboard.writeText(wrap.querySelector('.rds-copy-field__value').value);
      status.textContent = btn.dataset.copied;
      status.dataset.state = '';
    } catch {
      status.textContent = btn.dataset.failed;
      status.dataset.state = 'error';
    }
    win.setTimeout(() => {
      if (status.textContent === btn.dataset.copied) status.textContent = '';
    }, 2000);
  });

  // ---- file -----------------------------------------------------------------------------------------------
  const showFiles = (wrap) => {
    const list = wrap.querySelector('[data-rds-file-list]');
    const files = [...(wrap.querySelector('[data-rds-file-input]').files || [])];
    list.innerHTML = '';
    for (const file of files) {
      const li = doc.createElement('li');
      li.className = 'rds-file-upload__item rds-file-upload__item--plain';
      const name = doc.createElement('span');
      name.className = 'rds-file-upload__name';
      name.textContent = file.name;
      const meta = doc.createElement('span');
      meta.className = 'rds-file-upload__meta';
      meta.textContent = formatBytes(file.size);
      li.append(name, meta);
      list.append(li);
    }
  };
  on('change', (event) => {
    const input = event.target;
    if (!input.matches?.('[data-rds-file-input]')) return;
    showFiles(input.closest('[data-rds-file-upload]'));
  });
  on('dragover', (event) => {
    const zone = event.target.closest?.('.rds-file-upload__zone');
    if (!zone) return;
    event.preventDefault();
    zone.dataset.dragging = 'true';
  });
  on('dragleave', (event) => {
    const zone = event.target.closest?.('.rds-file-upload__zone');
    if (zone) delete zone.dataset.dragging;
  });
  on('drop', (event) => {
    const zone = event.target.closest?.('.rds-file-upload__zone');
    if (!zone) return;
    event.preventDefault();
    delete zone.dataset.dragging;
    const input = zone.closest('[data-rds-file-upload]').querySelector('[data-rds-file-input]');
    if (!event.dataTransfer?.files?.length) return;
    input.files = event.dataTransfer.files;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  });

  // ---- search clear ---------------------------------------------------------------------------------------
  on('click', (event) => {
    const btn = event.target.closest?.('[data-rds-clear]');
    if (!btn) return;
    const input = root.getElementById ? root.getElementById(btn.dataset.rdsClear) : null;
    if (!input) return;
    input.value = '';
    btn.hidden = true;
    input.focus();
  });
  on('input', (event) => {
    if (event.target.type !== 'search') return;
    const btn = event.target.closest?.('.rds-search-field')?.querySelector('[data-rds-clear]');
    if (btn) btn.hidden = !event.target.value;
  });

  return {
    destroy() {
      cleanups.forEach((fn) => fn());
    },
  };
}
