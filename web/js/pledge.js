// Governance G1: the Honor Code ("Cam kết đóng góp"). It is given when an account is created (sign-up, invite, system):
// the server records it (accounts.pledged_at, pledge_audit), so no write is gated. The one place that asks is the screen
// where an account is created: the sign-in and the invite-accept screens show consentLine(), a clickwrap that links to the
// public commitment page (#tai-khoan/cam-ket).
import { GOV_VI as G } from './gov-vi.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function consentLine() {
  return `<p class="pledge-note sub">${esc(G.pledge_note_a)}<a class="link" href="#tai-khoan/cam-ket">${esc(G.pledge_title)}</a>${esc(G.pledge_note_b)}</p>`;
}
