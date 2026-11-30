// Fan chart page (#/<slug>/quat/<personId>?n=3..6): the person in the centre, the ancestors out to n generations, the
// paternal side on the left. Geometry and markup: fan-geom.js (pure). Parents: the relation index the relationship page
// uses (relui.js relsOf). Redaction: hidden.js (a private person is gray, with no name and no sex colour). Export and print
// reuse the app's helpers, passed in by app.js (download, printSheet).
import { esc, years } from './model.js';
import { nameOf, isHiddenLiving } from './hidden.js';
import { relsOf } from './relui.js';
import { parentPair, fanSlots, fanMarkup, fanGens } from './fan-geom.js';
import { VI } from './fan-vi.js';

const enc = encodeURIComponent;
const SVG_PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor'];

// A copy of the live fan with every colour and font resolved from the tokens (a saved SVG has no page CSS).
export function inlineSvg(live) {
  const clone = live.cloneNode(true);
  const from = [live, ...live.querySelectorAll('*')]; const to = [clone, ...clone.querySelectorAll('*')];
  from.forEach((el, i) => { const cs = getComputedStyle(el); for (const p of SVG_PROPS) to[i].style.setProperty(p, cs.getPropertyValue(p)); });
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '1200');
  clone.removeAttribute('class');
  return new XMLSerializer().serializeToString(clone);
}

// The page in #main. a = the person in the centre (route arg), n = the generations (route ?n=).
export function fanPage(main, { hf, M, a = '', n = 4, download, printSheet, onGap = null }) {
  const gens = fanGens(n);
  const p = M.byId.get(a);
  if (!p) { main.innerHTML = `<h1>${esc(VI.page_title)}</h1><p class="sub">${esc(VI.no_person)}</p>`; return; }
  const { ix } = relsOf(M);
  const sexOf = (id) => M.byId.get(id)?.data.sex || '';
  const pairOf = (id) => parentPair(((ix.parentsOf.get(id) || []).map((r) => r.parent_id)).filter((x) => M.byId.has(x)), sexOf);
  const cells = fanSlots(pairOf, a, gens);
  const info = (id) => {
    const d = M.byId.get(id)?.data || {};
    if (isHiddenLiving(d)) return { cls: 'hid', name: nameOf({ hidden_living: true }), years: '' };
    return { cls: d.sex === 'f' ? 'f' : d.sex === 'm' ? 'm' : 'u', name: nameOf(d), years: years(d) };
  };
  const svg = fanMarkup(cells, info, {
    n: gens,
    title: VI.page_title,
    gap: !!onGap,
    gapTitle: VI.gap_title,
    href: (id, gen) => (gen === 0 ? hf(`person/${enc(id)}`) : hf(`quat/${enc(id)}?n=${gens}`)),
  });
  const name = nameOf(p.data);
  main.innerHTML = `<h1>${esc(VI.page_title)}</h1>
    <p class="sub">${esc(name)} · ${gens} ${esc(VI.gens)}</p>
    <div class="fan-bar">
      <div class="seg" role="group" aria-label="${esc(VI.gens_label)}">${[3, 4, 5, 6].map((k) => `<button type="button" data-gens="${k}" class="${k === gens ? 'on' : ''}" aria-pressed="${k === gens}">${k}</button>`).join('')}</div>
      <div class="fan-acts"><button type="button" class="btn ter sm" id="fanSvg">${esc(VI.svg)}</button><button type="button" class="btn ter sm" id="fanPrint">${esc(VI.print)}</button></div>
    </div>
    <div class="fan-wrap">${svg}</div>
    <p class="sub">${esc(VI.hint)}</p>
    <ul class="fan-legend">
      <li><i class="sw m"></i>${esc(VI.legend_m)}</li><li><i class="sw f"></i>${esc(VI.legend_f)}</li><li><i class="sw u"></i>${esc(VI.legend_u)}</li>
      <li><i class="sw empty"></i>${esc(VI.legend_empty)}</li><li><i class="sw hid"></i>${esc(VI.legend_hidden)}</li>
    </ul>
    <p class="sub">${esc(VI.gap_note)}</p>`;
  main.querySelectorAll('[data-gens]').forEach((b) => { b.onclick = () => { location.hash = hf(`quat/${enc(a)}?n=${b.dataset.gens}`); }; });
  if (onGap) main.querySelectorAll('[data-gap-child]').forEach((el) => {
    const go = () => onGap(el.dataset.gapChild);
    el.onclick = go;
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  });
  const live = main.querySelector('svg.fan');
  main.querySelector('#fanSvg').onclick = () => download(`quat-${a}-${gens}-doi.svg`, inlineSvg(live), 'image/svg+xml');
  main.querySelector('#fanPrint').onclick = () => {
    const box = document.createElement('div');
    box.className = 'fan-print';
    box.innerHTML = `<p class="fp-h">${esc(VI.page_title)} · ${esc(name)} · ${gens} ${esc(VI.gens)}</p>${inlineSvg(live)}`;
    printSheet(box);
  };
}
