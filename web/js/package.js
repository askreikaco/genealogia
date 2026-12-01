// Family package (.giapha.zip) in the app: the download card on Tải về, and the import page (pick a file, dry-run
// summary, then confirm). The server does the work (server/package-routes.js); this file only shows what it says.
// Copy: package-vi.js. The confirm button is drawn only after a clean dry run, so nothing can be imported before it.
import { famHash } from './store.js';
import { PKG_VI } from './package-vi.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LABELS = [['family', 'label_family'], ['persons', 'label_persons'], ['parent_child', 'label_parent_child'], ['couple', 'label_couple'],
  ['places', 'label_places'], ['person_places', 'label_person_places'], ['sources', 'label_sources'], ['events', 'label_events'],
  ['stories', 'label_stories'], ['person_photos', 'label_person_photos'], ['photos', 'label_photos'], ['emblem', 'label_emblem'],
  ['field_variants', 'label_field_variants'], ['consistency_ignores', 'label_consistency_ignores'], ['suggestions', 'label_suggestions']];

// Downloads the family's package. Rejects with an Error whose message is the server's Vietnamese text when it refuses.
export async function downloadPackage(famRef, { download }) {
  const r = await fetch(`/api/families/${encodeURIComponent(famRef)}/package`, { credentials: 'same-origin', cache: 'no-store' });
  if (!r.ok) {
    let msg = PKG_VI.download_failed;
    try { msg = (await r.json()).error || msg; } catch { /* not JSON: keep the default */ }
    throw new Error(msg);
  }
  const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || `${famRef}.giapha.zip`;
  download(name, await r.blob(), 'application/zip');
}

// The import page, drawn into main. deps: { main, toast }.
export function importPage({ main, toast }) {
  main.innerHTML = `<h1>${esc(PKG_VI.import_title)}</h1>
    <p class="sub">${esc(PKG_VI.import_intro)}</p>
    <div class="card">
      <label for="pkgfile"><strong>${esc(PKG_VI.import_pick)}</strong></label>
      <input id="pkgfile" type="file" accept=".zip,application/zip">
      <div><button type="button" class="btn" id="pkgcheck" disabled>${esc(PKG_VI.import_check)}</button></div>
    </div>
    <div id="pkgres" aria-live="polite"></div>`;
  const file = main.querySelector('#pkgfile');
  const check = main.querySelector('#pkgcheck');
  const res = main.querySelector('#pkgres');

  // dry: true checks the package and writes nothing; false imports it (the server commits one transaction).
  async function send(dry) {
    const body = await file.files[0].arrayBuffer();
    const r = await fetch(`/api/packages/import?dry_run=${dry ? 1 : 0}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/zip' }, body });
    let json = null; try { json = await r.json(); } catch { /* keep null */ }
    if (!r.ok) throw new Error(json?.error || PKG_VI.import_failed);
    return json;
  }
  file.onchange = () => { check.disabled = !file.files?.length; res.innerHTML = ''; };
  check.onclick = async () => {
    check.disabled = true; check.textContent = PKG_VI.import_checking;
    try {
      const out = await send(true);
      res.innerHTML = summaryHtml(out);
      const go = res.querySelector('#pkgdo');
      if (go) go.onclick = () => confirmImport(go);
    } catch (e) {
      res.innerHTML = `<p class="sub" role="alert">${esc(e.message || PKG_VI.import_failed)}</p>`;
    } finally { check.textContent = PKG_VI.import_check; check.disabled = !file.files?.length; }
  };
  async function confirmImport(go) {
    go.disabled = true; // one click, one import
    try {
      const out = await send(false);
      const id = out.family?.id || '';
      res.innerHTML = `<section class="card" role="status"><h2>${esc(PKG_VI.import_done)}</h2>
        <p><strong>${esc(out.family?.name || '')}</strong></p>
        <p><a class="btn" href="${famHash(id, 'tree')}">${esc(PKG_VI.import_open)}</a></p></section>`;
    } catch (e) {
      go.disabled = false;
      toast(e.message || PKG_VI.import_failed);
    }
  }
}

function summaryHtml(out) {
  const m = out.manifest || {};
  const problems = out.problems || [];
  const rows = LABELS.filter(([k]) => k === 'family' || k === 'persons' || (out.counts?.[k] ?? 0) > 0)
    .map(([k, lab]) => `<li>${esc(PKG_VI[lab])}: <strong>${out.counts?.[k] ?? 0}</strong></li>`).join('');
  const notes = (m.notes || []).map((n) => `<li>${esc(n)}</li>`).join('');
  const when = m.exported_at ? new Date(m.exported_at).toLocaleString('vi-VN') : '';
  return `<section class="card" aria-labelledby="pkgsum">
    <h2 id="pkgsum">${esc(PKG_VI.summary_title)}</h2>
    <p><strong>${esc(PKG_VI.summary_family)}:</strong> ${esc(m.family?.name || '')}</p>
    <p class="sub">${esc(PKG_VI.summary_exported)}: ${esc(when)}</p>
    <h3>${esc(PKG_VI.summary_counts)}</h3><ul>${rows}</ul>
    ${out.renamed ? `<p class="sub">${esc(PKG_VI.summary_renamed)}: ${out.renamed}</p>` : ''}
    ${problems.length ? `<h3>${esc(PKG_VI.summary_problems)}</h3><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
    ${notes ? `<h3>${esc(PKG_VI.summary_notes)}</h3><ul class="sub">${notes}</ul>` : ''}
    <div><button type="button" class="btn primary" id="pkgdo">${esc(PKG_VI.import_confirm)}</button></div>
  </section>`;
}
