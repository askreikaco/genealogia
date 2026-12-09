// Góp ý from a read-only copy to its home (federation F2): the device keeps the receipt of each send (encrypted store), and
// "Góp ý của tôi" lists the sends the receipts match, with the home's decision. The server: server/fed-inbox.js.
// Copy: fed-suggest-vi.js.
import { esc } from './model.js';
import { FED_SUGGEST_VI as V } from './fed-suggest-vi.js';
import { fedReceipts } from './store.js'; // the receipts are this account's: a sign-out exports or wipes them with its data

const TONE = { queued: 'gray', sent: 'yellow', accepted: 'green', rejected: 'red' };

// The "Góp ý của tôi" block of the device's own sends: one line each, with the home's status. Empty when none.
export async function fedMineInto(box) {
  const list = await fedReceipts();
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
