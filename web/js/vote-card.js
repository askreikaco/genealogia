// The one vote card, shared by Biểu quyết (council.js) and Hiệu đính (gov-g2.js). The callers build the parts as HTML;
// this lays them out in one order: title, one muted meta line, the thin bar, the folded voters line, the choices,
// one muted rule line. Classes: .vcard, .vc-h, .vc-meta, .vc-who, .vc-row, .vc-rule (app.css).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// meta: the parts of the one muted line ("Lý do: X", "1/3 đã bỏ phiếu", "còn 5 ngày"), joined with " · ". Empty parts drop out.
export const metaLine = (parts) => parts.filter(Boolean).map(esc).join(' · ');

// who: the voters folded into ONE line that expands to the name groups (groupsHtml from the caller).
export function whoLine({ summary, groups }) {
  return `<details class="vc-who"><summary class="vc-who-s"><span>${summary.map(esc).join(' · ')}</span><span class="vc-who-c" aria-hidden="true">›</span></summary>${groups}</details>`;
}

// spec: { id, attr ('data-decision' | 'data-motion'), label, title, meta: string[], bar, who, choices, note, rule }
export function voteCardHtml({ id, attr = 'data-decision', label, title, meta = [], bar = '', who = '', choices = '', note = '', rule = '', done = false }) {
  return `<article class="vcard${done ? ' vcard-done' : ''}" data-vote-card ${attr}="${esc(id)}" aria-label="${esc(label)}">
    <h3 class="vc-h">${esc(title)}</h3>
    <p class="vc-meta">${metaLine(meta)}</p>${bar}${who}${choices}${note}${rule ? `<p class="vc-rule">${esc(rule)}</p>` : ''}</article>`;
}

// A finished vote: a dense row, title and a result tag with the date. Tapping it opens body (the bar, the groups, the note).
export function doneRowHtml({ id, attr = 'data-decision', title, tagHtml = '', when = '', body = '' }) {
  return `<details class="vdone" ${attr}="${esc(id)}"><summary class="vdone-s"><span class="vdone-t"><span class="vdone-n">${esc(title)}</span>
      <span class="vdone-m">${tagHtml}${when ? `<span>${esc(when)}</span>` : ''}</span></span><span class="vc-who-c" aria-hidden="true">›</span></summary>
    <div class="vdone-body">${body}</div></details>`;
}
