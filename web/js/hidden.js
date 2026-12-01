// A living person as a non-member sees them: the server (core.js publicView) sends hidden_living with name null.
// Every place a name renders goes through nameOf, so the label is one string (booktext.js privateLabel) in every view.
import { tx } from './booktext.js';
import { PRIVACY_NOTE_VI } from './privacy-copy-vi.js';
import { icon } from '../vendor/reika-ds/js/html.js';
import { PRIVATE_HINT_VI } from './private-hint-vi.js';

export const isHiddenLiving = (p) => !!(p && p.hidden_living);
// P1d: a living person shown as name only (names) keeps the name; a placeholder has none and shows the label.
export const isLabelOnly = (p) => isHiddenLiving(p) && !(p && p.name);
// The server (core.js publicView) flags a name it hides from this viewer: private. A visible record with no name is not.
// Fallback for a record with no flag (older payloads): a hidden living person with no name.
export const isPrivatePerson = (p) => !!(p && (p.private === true || (p.private === undefined && isHiddenLiving(p) && !p.name)));
// One name per person in every view: the name; a hidden person's privacy label (Riêng tư); a visible record with no name
// "Chưa rõ tên" (no brackets, and initials never come from punctuation). nameOf is '' for a visible unnamed record.
export const nameOf = (p, lang = 'vi') => (p && p.name) || (isPrivatePerson(p) ? tx('privateLabel', lang) : '');
export const displayName = (p, lang = 'vi') => nameOf(p, lang) || tx('unnamedLabel', lang);
// The accessible name of a redacted slot: the label and the notice (the bars are not read out).
export const privateAria = () => `Riêng tư — ${PRIVATE_HINT_VI.guest}`;
export const LOCK_PATH = 'M26,12h-2V9A8,8,0,0,0,8,9v3H6a2,2,0,0,0-2,2V28a2,2,0,0,0,2,2H26a2,2,0,0,0,2-2V14A2,2,0,0,0,26,12ZM10,9a6,6,0,0,1,12,0v3H10Zm16,19H6V14H26Z';
// A redacted slot (a censored document): a lock and a fixed-width grey bar, never the real text. slot: name | detail.
export const lockSvg = (cls = 'redact-lock') => `<svg class="${cls}" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="${LOCK_PATH}"/></svg>`;
export const redactHtml = (slot = 'name') => `<span class="redact redact-${slot}" role="img" aria-label="${privateAria()}">${lockSvg()}<span class="redact-bar"></span></span>`;
// The fields a row needs from a person record (use with personItem, personTile, displayName).
export const pRef = (d) => ({ name: d?.name || '', private: isPrivatePerson(d) });

// P1c: the members-only notice. Shown under the top bar to a non-member (logged out, or signed in without membership)
// when the view can hold a hidden living person. M is the current family's structure (model.js build()).
const NOTICE_VIEWS = ['list', 'tree', 'book', 'relpath'];
export function noticeNeeded({ view, arg, member, all, M }) {
  if (member || all || !M) return false;
  if (view === 'person') return isHiddenLiving(M.byId.get(arg)?.data);
  return NOTICE_VIEWS.includes(view) && M.everyone.some((p) => isHiddenLiving(p.data));
}
// Copy is constant text from privacy-copy-vi.js and hrefs are app-built, so no escaping is needed here.
// The join CTA always shows its text; a signed-out visitor follows it through Google login first (loginHref).
export function noticeHtml({ signedIn, joinHref, loginHref }) {
  const href = signedIn ? joinHref : loginHref;
  return `${icon('information', 'pnote-ic')}<p class="pnote-txt">${PRIVACY_NOTE_VI.text} <a class="pnote-cta" href="${href}">${PRIVACY_NOTE_VI.cta}</a><span class="pnote-sep"> · </span><span class="pnote-hint">${PRIVACY_NOTE_VI.card_hint}</span></p>`;
}
