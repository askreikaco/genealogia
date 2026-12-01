// Góp ý from a read-only copy to its home (federation F2): the device keeps the receipt of each send (localStorage), and
// "Góp ý của tôi" lists the sends the receipts match, with the home's decision. The server: server/fed-inbox.js.
// Copy: fed-suggest-vi.js.
import { esc } from './model.js';
import { FED_SUGGEST_VI as V } from './fed-suggest-vi.js';

// The receipts are this account's: a sign-out exports or wipes them with its data (store.js wipeAccount).
export const FED_SENT_KEY = 'gp.fedsent';
const KEY = FED_SENT_KEY;
const TONE = { queued: 'gray', sent: 'yellow', accepted: 'green', rejected: 'red' };
const receiptsHere = () => { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.filter((x) => x && typeof x.origin_id === 'string' && typeof x.receipt === 'string') : []; } catch { return []; } };

// Keeps the receipt of one send on this device (a private window keeps nothing: the send itself still counts).
export function saveFedReceipt(originId, receipt) {
  try { localStorage.setItem(KEY, JSON.stringify([...receiptsHere(), { origin_id: originId, receipt }].slice(-100))); } catch { /* not kept */ }
}

// The "Góp ý của tôi" block of the device's own sends: one line each, with the home's status. Empty when none.
export async function fedMineInto(box) {
  const list = receiptsHere();
  if (!box || !list.length) return;
  let items = [];
  try {
    const r = await fetch('/api/fed/outbox/mine', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ receipts: list }) });
    items = (await r.json().catch(() => ({}))).items || [];
  } catch { return; }
  if (!items.length) return;
  box.innerHTML = `<section class="card fed-mine" aria-label="${esc(V.mine_title)}"><h2>${esc(V.mine_title)}</h2>`
    + `<p class="sub">${esc(V.mine_help)}</p><div class="fed-mine-list">${items.map((r) => `<div class="fed-mine-row"><b>${esc(r.summary)}</b> <span class="sub">· ${esc(r.host)}</span> `
      + `<span class="tag ${TONE[r.status] || 'gray'}">${esc(V.status[r.status] || r.status)}</span>`
      + `${r.result_note ? `<span class="sub"> · ${esc(V.reason.replace('{note}', r.result_note))}</span>` : ''}</div>`).join('')}</div></section>`;
}
