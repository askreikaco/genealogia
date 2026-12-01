// Governance G1: the Honor Code ("Cam kết đóng góp"). It is given when an account is created (sign-up, invite, system):
// the server records it (accounts.pledged_at, pledge_audit), and the sign-in and invite-accept screens show consentLine(),
// a clickwrap that links to the public commitment page (#tai-khoan/cam-ket). An older account that never agreed
// (/api/me pledge_required) is asked once at its next sign-in (askOnce), in one sheet; "Để sau" leaves it read-only: the
// server answers its writes with 428 { error: 'pledge_required' } (gov-routes.js pledgeGate). installGate() shows the same
// sheet on a 428 and retries the write once when the account agrees; pledgeBanner() is the quiet row to agree later.
import { GOV_VI as G } from './gov-vi.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function consentLine() {
  return `<p class="pledge-note sub">${esc(G.pledge_note_a)}<a class="link" href="#tai-khoan/cam-ket">${esc(G.pledge_title)}</a>${esc(G.pledge_note_b)}</p>`;
}

// The quiet row while the account has not agreed (empty otherwise); its button opens the sheet ([data-pledge], installGate).
export const pledgeBanner = (me) => (me?.pledge_required
  ? `<p class="ntc" role="status" data-pledge-row>${esc(G.pledge_pending)} · <button type="button" class="linkbtn" data-pledge>${esc(G.pledge_agree)}</button></p>` : '');

const native = window.fetch.bind(window);
let asking = null; // one sheet at a time: concurrent 428s wait for the same answer

// The sheet (the app's form dialog, .dlg): the consent line, "Để sau" and the primary "Đồng ý". Resolves true once the
// server has recorded the agreement, false when the account leaves it for later (Esc or "Để sau").
export function askPledge() {
  if (asking) return asking;
  asking = new Promise((resolve) => {
    const d = document.createElement('dialog'); d.className = 'dlg';
    d.setAttribute('aria-labelledby', 'pledge-h');
    d.innerHTML = `<form method="dialog" class="form-stack"><h2 id="pledge-h">${esc(G.pledge_title)}</h2>${consentLine()}
      <p class="sub">${esc(G.pledge_later_note)}</p><p class="err" hidden></p>
      <div class="row end"><button type="button" class="btn gh" data-later>${esc(G.pledge_later)}</button><button class="btn" data-pledge-agree autofocus>${esc(G.pledge_agree)}</button></div></form>`;
    let ok = false;
    const done = () => { d.remove(); asking = null; resolve(ok); };
    d.addEventListener('close', done, { once: true });
    d.querySelector('[data-later]').addEventListener('click', () => d.close());
    d.querySelector('.pledge-note a').addEventListener('click', () => d.close()); // reading the page: ask again later
    d.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = d.querySelector('[data-pledge-agree]'); btn.disabled = true;
      try {
        const r = await native('/api/me/pledge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || G.pledge_failed);
        ok = true; d.close();
      } catch (err) { const m = d.querySelector('.err'); m.textContent = err.message || G.pledge_failed; m.hidden = false; btn.disabled = false; }
    });
    document.body.append(d); d.showModal();
  });
  return asking;
}

const isWrite = (input, init) => !/^(GET|HEAD)$/i.test(init?.method || (input instanceof Request ? input.method : 'GET'));
const apiPath = (input) => { try { const u = new URL(input instanceof Request ? input.url : String(input), location.href); return u.origin === location.origin ? u.pathname : ''; } catch { return ''; } };

// Installs the gate once: a write answered 428 'pledge_required' shows the sheet; agreed, the write is sent again (once) and
// onAgreed runs; left for later, the caller gets a 428 whose error is the read-only message. [data-pledge] opens the sheet.
export function installGate({ onAgreed = () => {} } = {}) {
  window.fetch = async (input, init) => {
    const write = isWrite(input, init) && apiPath(input).startsWith('/api/');
    const again = write && input instanceof Request ? input.clone() : input;
    const r = await native(input, init);
    if (!write || r.status !== 428) return r;
    const j = await r.clone().json().catch(() => ({}));
    if (j.error !== 'pledge_required') return r;
    if (await askPledge()) { onAgreed(); return native(again, init); }
    return new Response(JSON.stringify({ error: G.pledge_readonly, code: 'pledge_required' }), { status: 428, headers: { 'content-type': 'application/json' } });
  };
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-pledge]')) return;
    askPledge().then((ok) => ok && onAgreed());
  });
}

// At sign-in (app start with an account that has not agreed): the sheet once per account per browser session.
const asked = new Set();
export function askOnce(me, onAgreed = () => {}) {
  if (!me?.pledge_required) return;
  const key = 'gp_pledge_asked_' + (me.acct || '');
  if (asked.has(key)) return; asked.add(key);
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch {}
  askPledge().then((ok) => ok && onAgreed());
}
