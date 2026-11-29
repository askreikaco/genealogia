// Following a tree on another server (federation F1b). The form and the preview; the banner of a read-only copy; the
// "sync now" button. The server does the work (server/fed-follow-routes.js, server/fed-remote.js). Copy: follow-vi.js.
import { esc } from './model.js';
import { toast } from './ui.js';
import { FOLLOW_VI as V } from './follow-vi.js';
import { FED_SUGGEST_VI as G } from './fed-suggest-vi.js';
import { FED_GRACE_VI as GV } from './fed-grace-vi.js';

const hostOf = (u) => { try { return new URL(u).host; } catch { return String(u || ''); } };
const when = (t) => (t ? new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '');
const fill = (s, k, v) => s.replace(`{${k}}`, v);
const dateVn = (t) => (t ? new Date(t).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

// The banner of a read-only copy: '' for any other tree. signedIn: the sync button is drawn only for a signed-in viewer.
export function followBannerHtml(f, { signedIn = false } = {}) {
  if (!f?.read_only) return '';
  // F1c: the home has been silent for the grace period. The claim entry is drawn by claim.js under this line.
  if (f.orphaned_at) return `<section class="btree-bar follow-bar" data-follow-orphan>`
    + `<p>${esc(fill(GV.orphan_banner, 'date', dateVn(f.remote_down_since || f.orphaned_at)))}</p></section>`;
  const host = hostOf(f.remote_home);
  const title = fill(V.banner, 'host', esc(host));
  const synced = f.remote_synced_at ? fill(V.synced_at, 'time', esc(when(f.remote_synced_at))) : V.never_synced;
  return `<section class="btree-bar follow-bar" aria-label="${esc(title)}" data-follow-copy>`
    + `<p><b>${title}</b> · ${esc(synced)} · <a href="${esc(f.remote_home)}" rel="noopener noreferrer">${esc(V.home_link)}</a></p>`
    + `<p class="sub">${esc(V.suggest_note)}</p>`
    + (f.remote_inbox ? `<p class="row end"><a class="btn sm" href="#/${encodeURIComponent(f.slug)}/them" aria-label="${esc(G.plus_title)}" data-fed-plus>${esc(G.plus_btn)}</a></p><p class="sub">${esc(G.plus_help)}</p>` : '')
    + (signedIn ? `<div class="row end"><button type="button" class="btn ter" data-follow-sync="${esc(f.slug)}">${esc(V.sync_btn)}</button></div>` : '')
    + '</section>';
}

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || V.failed);
  return j;
}

// Sync now: one delegated listener (the button exists only in a copy's banner for a signed-in viewer).
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-follow-sync]');
  if (!b) return;
  b.disabled = true;
  try { await post(`/api/families/${encodeURIComponent(b.dataset.followSync)}/follow/sync`, {}); toast(V.synced); location.reload(); }
  catch (x) { toast(x.message || V.sync_failed); b.disabled = false; }
});

// The page "Theo dõi dòng họ ở máy chủ khác" (#/tat-ca/theo-doi), drawn into main.
export function followPage(main) {
  main.innerHTML = `<h1>${esc(V.page_title)}</h1>
    <p class="sub">${esc(V.page_sub)}</p>
    <form id="follow-form" class="form-stack" novalidate>
      <label class="fld">${esc(V.addr_label)}<input name="address" type="text" maxlength="300" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="follow-addr-help"></label>
      <p class="sub" id="follow-addr-help">${esc(V.addr_help)}</p>
      <fieldset class="fld-group"><legend>${esc(V.mode_legend)}</legend>
        <label class="fld-check"><input type="radio" name="mode" value="follow" checked> <span><b>${esc(V.mode_follow)}</b><br><span class="sub">${esc(V.mode_follow_help)}</span></span></label>
        <label class="fld-check"><input type="radio" name="mode" value="mirror"> <span><b>${esc(V.mode_mirror)}</b><br><span class="sub">${esc(V.mode_mirror_help)}</span></span></label>
      </fieldset>
      <div class="row end"><button type="submit" class="btn">${esc(V.preview_btn)}</button></div>
      <p class="err" hidden></p>
    </form>
    <div id="follow-preview"></div>`;
  const form = main.querySelector('#follow-form');
  const err = form.querySelector('.err');
  const showErr = (m) => { err.textContent = m; err.hidden = !m; };
  const box = main.querySelector('#follow-preview');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showErr('');
    const address = String(new FormData(form).get('address') || '').trim();
    if (!address) { showErr(V.bad_addr); return; }
    box.innerHTML = '';
    try {
      const p = await post('/api/fed/follow/preview', { address });
      const c = p.counts || {};
      const counts = fill(fill(fill(fill(V.preview_counts, 'people', c.people ?? 0), 'events', c.events ?? 0), 'stories', c.stories ?? 0), 'sources', c.sources ?? 0);
      box.innerHTML = `<section class="card" id="follow-card">
        <h2>${esc(p.family?.name || '')}</h2>
        <p class="sub">${esc(V.preview_home)}: ${esc(hostOf(p.home))}</p>
        <p>${esc(counts)}</p>
        ${p.more ? `<p class="sub">${esc(V.preview_more)}</p>` : ''}
        ${p.already_here ? `<p class="err">${esc(V.already_here)}</p>` : `<div class="row end"><button type="button" class="btn" id="follow-confirm">${esc(V.confirm_btn)}</button></div>`}
      </section>`;
      box.querySelector('#follow-confirm')?.addEventListener('click', async () => {
        const mode = String(new FormData(form).get('mode') || 'follow');
        try {
          const r = await post('/api/fed/follows', { address, mode });
          toast(r.warning || V.done);
          location.hash = `#/${r.slug}/tree`;
        } catch (x) { showErr(x.message || V.failed); }
      });
    } catch (x) { showErr(x.message || V.failed); }
  });
}
