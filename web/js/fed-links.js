// "Same person" with a person on another server (federation F3): the profile's ⋯ menu opens this sheet. The viewer pastes the
// person's profile address (https://<host>/p/<uid>); the server shows that server's public preview; "Gửi đề nghị" proposes the
// link there. The link line on the profile is drawn by links.js (remote links). Server: server/fed-links.js. Copy: fed-links-vi.js.
import { esc } from './model.js';
import { toast, sheet } from './ui.js';
import { FED_LINKS_VI as V } from './fed-links-vi.js';

const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
async function postJson(url, body) {
  const r = await fetch(url, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không gửi được đề nghị.');
  return j;
}

// The sheet. fam: the viewer's family (the person's tree); personId: the person here; personName: for the intro.
export function openProposeSheet({ fam, personId, personName, done }) {
  const d = sheet(`
    <h2>${esc(V.title)}</h2>
    <p class="sub">${esc(personName || '')}. ${esc(V.intro)}</p>
    <label>${esc(V.url_label)}<input name="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="${esc(V.url_ph)}"></label>
    <div class="fl-prev" aria-live="polite"></div>
    <label>${esc(V.note_label)}<input name="note" maxlength="300" autocomplete="off" placeholder="${esc(V.note_ph)}"></label>
    <p class="err" hidden></p>
    <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.cancel)}</button><button class="btn" data-save disabled>${esc(V.save)}</button></div>
  `, async () => {
    if (f.url.value.trim() !== ready) throw new Error(V.need_preview); // the address is previewed first (the sheet shows the error)
    const j = await postJson('/api/fed/links', { family: fam, person: personId, url: ready, note: f.note.value.trim() });
    toast(fill(j.sent ? V.sent : V.queued, { host: j.host }));
    done?.();
  }, { cls: 'xlink-sheet' });
  const f = d.querySelector('form'); const prev = d.querySelector('.fl-prev'); const save = d.querySelector('[data-save]');
  let t = 0; let seq = 0; let ready = ''; let last = null; // ready: the address last previewed without an error
  const show = () => {
    const url = f.url.value.trim();
    if (url === last) return; // the same address again (leaving the field fires change too): the card stays where it is
    last = url;
    if (!url) { prev.innerHTML = ''; save.disabled = true; ready = ''; return; }
    const mine = ++seq;
    prev.innerHTML = `<p class="sub">${esc(V.checking)}</p>`;
    postJson('/api/fed/links/preview', { family: fam, person: personId, url })
      .then((j) => {
        if (mine !== seq) return; // a newer address was typed meanwhile
        const p = j.preview;
        ready = url; save.disabled = false;
        prev.innerHTML = `<div class="fl-card"><p class="sub"><b>${esc(V.preview_title)}</b></p>`
          + `<p><b>${esc(p.name)}</b>${p.years ? ` · ${esc(p.years)}` : ''}</p>`
          + `<p class="sub">${esc(p.family || '')} · ${esc(p.host)}</p>`
          + `<p class="sub">${esc(V.preview_help)}</p></div>`;
      })
      .catch((e) => {
        if (mine !== seq) return;
        ready = ''; save.disabled = true;
        prev.innerHTML = `<p class="err">${esc(e.message || V.bad_url)}</p>`;
      });
  };
  f.url.addEventListener('input', () => { clearTimeout(t); save.disabled = true; t = setTimeout(show, 400); });
  f.url.addEventListener('change', show);
  f.url.focus();
}
