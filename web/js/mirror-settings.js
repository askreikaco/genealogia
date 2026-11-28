// The "sao lưu" switch of a tree (federation F1a): managers let other servers keep a copy of the tree's public data.
// Off = the signed feed answers 404 for this tree. Server: federation-routes.js (POST /api/families/:ref/mirrors).
import { esc } from './model.js';
import { toast } from './ui.js';
import { MIRROR_VI as V } from './mirror-vi.js';

// The card for managers: '' for others. The checkbox shows the saved value.
export function mirrorCardHtml(f, admin) {
  if (!admin || !f) return '';
  return `<p class="sub">${esc(V.card_sub)}</p>`
    + `<label class="fld-check"><input type="checkbox" id="mirror-allow"${f.allow_mirrors === false ? '' : ' checked'}> `
    + `<span>${esc(V.label)}</span></label>`;
}

async function call(slug, allow) {
  const r = await fetch(`/api/families/${encodeURIComponent(slug)}/mirrors`, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allow }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || V.failed);
  return j;
}

// Wires the checkbox in root. onChanged() reloads the family; a failed save puts the checkbox back.
export function wireMirror(root, { slug, onChanged }) {
  const cb = root.querySelector('#mirror-allow');
  if (!cb) return;
  cb.addEventListener('change', async () => {
    const want = cb.checked;
    try { await call(slug, want); toast(V.saved); await onChanged(); } catch (x) { cb.checked = !want; toast(x.message || V.failed); }
  });
}
