// Governance G1: the Honor Code pledge ("Cam kết đóng góp"). Shown before the first save of an edit or góp ý: the save
// waits for "Tôi đồng ý". A signed-in account keeps the time on the account (POST /api/me/pledge, /api/me: pledged);
// everyone else keeps a flag on this device, and the góp ý they send carry pledged: true (store.js suggest).
import { GOV_VI as G } from './gov-vi.js';

const KEY = 'gp-pledge-v1';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The device flag (guests, editor codes, and a device that already agreed). Storage can be blocked: then the dialog returns.
export function pledgedFlag() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

function askPledge() {
  return new Promise((resolve) => {
    const d = document.createElement('dialog'); d.className = 'dlg pledge';
    d.innerHTML = `<div class="form-stack"><h2>${esc(G.pledge_title)}</h2>`
      + `<ol class="pledge-list">${[1, 2, 3, 4, 5].map((i) => `<li>${esc(G[`pledge_l${i}`])}</li>`).join('')}</ol>`
      + `<div class="row end"><button type="button" class="btn gh" data-pl-later>${esc(G.pledge_later)}</button><button type="button" class="btn" data-pl-ok>${esc(G.pledge_ok)}</button></div></div>`;
    document.body.append(d);
    const done = (v) => { if (d.open) d.close(); resolve(v); };
    d.querySelector('[data-pl-ok]').onclick = () => done(true);
    d.querySelector('[data-pl-later]').onclick = () => done(false);
    d.addEventListener('close', () => { d.remove(); resolve(false); }); // Escape or Để sau: the save does not go on
    d.showModal();
  });
}

// The server holds a write until the pledge is agreed (428, "Cần đồng ý cam kết đóng góp trước."). The person is asked once
// (the same dialog), and the same request goes again. Returns the last response; a 428 stays when the person says no.
export async function retryOn428(send) {
  const r = await send();
  if (r.status !== 428) return r;
  if (!(await askAgain())) return r;
  return send();
}
// Asks again after a 428: the device flag is set, and a signed-in account keeps the time on the server (POST /api/me/pledge).
export async function askAgain() {
  if (!(await askPledge())) return false;
  try { localStorage.setItem(KEY, '1'); } catch {}
  fetch('/api/me/pledge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
  return true;
}

// Resolves true when the person has agreed (now or before). The caller stops its save on false.
export async function ensurePledge() {
  if (pledgedFlag()) return true;
  let me = null; // the account's pledge: true / false, or null when this device has no account
  try { me = (await (await fetch('/api/me', { cache: 'no-store' })).json()).pledged; } catch { me = null; }
  if (me === true) { try { localStorage.setItem(KEY, '1'); } catch {} return true; }
  if (!(await askPledge())) return false;
  try { localStorage.setItem(KEY, '1'); } catch {}
  if (me === false) fetch('/api/me/pledge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
  return true;
}
