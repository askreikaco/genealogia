// The "moved" notice (federation F0). A tree that moved to another server shows a banner on its tree to everyone; its
// managers set it, or undo it, under Cài đặt dòng họ. Editing is not affected. Server: federation-routes.js.
import { esc } from './model.js';
import { confirmDanger } from './danger.js';
import { toast } from './ui.js';
import { MOVED_VI as V } from './moved-vi.js';

const hostOf = (u) => { try { return new URL(u).host; } catch { return String(u); } };
const linkOf = (u) => `<a href="${esc(u)}" rel="noopener noreferrer">${esc(hostOf(u))}</a>`;

// The banner on the tree: '' when the tree has not moved.
export function movedBannerHtml(f) {
  if (!f?.moved_to) return '';
  return `<section class="btree-bar moved-bar" aria-label="${esc(V.banner)}" data-moved><p><b>${esc(V.banner)}</b> ${linkOf(f.moved_to)}</p></section>`;
}

// The settings card for managers (inside a danger zone): the form to move, or the notice with its undo. '' for others.
export function movedCardHtml(f, admin) {
  if (!admin || !f) return '';
  if (f.moved_to) {
    return `<p class="sub">${esc(V.moved_now)}</p><p>${esc(V.banner)} ${linkOf(f.moved_to)}</p>`
      + `<div class="row end"><button type="button" class="btn ter" id="moved-undo">${esc(V.undo_btn)}</button></div>`;
  }
  return `<p class="sub">${esc(V.card_sub)}</p>`
    + `<form id="moved-form" class="form-stack"><label class="fld">${esc(V.url_label)}`
    + `<input name="url" type="url" required maxlength="300" placeholder="https://" aria-describedby="moved-help"></label>`
    + `<p class="sub" id="moved-help">${esc(V.url_help)}</p>`
    + `<div class="row end"><button type="submit" class="btn dng-o" data-danger>${esc(V.go)}</button></div><p class="err" hidden></p></form>`;
}

async function call(slug, method, body) {
  const r = await fetch(`/api/families/${encodeURIComponent(slug)}/moved`, { method, credentials: 'same-origin', cache: 'no-store',
    headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || V.failed);
  return j;
}

// Wires the card in root. onChanged() reloads the family and repaints (the banner shows at once).
export function wireMoved(root, { slug, onChanged }) {
  const form = root.querySelector('#moved-form');
  const err = form?.querySelector('.err');
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = String(new FormData(form).get('url') || '').trim();
    if (!/^https:\/\/\S+$/i.test(url)) { if (err) { err.hidden = false; err.textContent = V.url_bad; } return; }
    if (err) { err.hidden = true; err.textContent = ''; }
    confirmDanger({ title: V.confirm_title, lose: V.confirm_lose.replace('{url}', url), restore: V.confirm_restore, confirm: V.confirm_btn,
      onConfirm: async () => { await call(slug, 'POST', { url }); toast(V.done); await onChanged(); } });
  });
  root.querySelector('#moved-undo')?.addEventListener('click', async () => {
    try { await call(slug, 'DELETE'); toast(V.undone); await onChanged(); } catch (x) { toast(x.message || V.failed); }
  });
}
