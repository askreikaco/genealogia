// Desktop tree chart (design D1): boxes + connectors, open/close per branch, click a box to show details.
// Compact org-chart layout: a parent whose visible children are all leaves stacks them in a column.
import { rank, years, esc, spousesOf, approxYear } from './model.js';
import { estPlain } from './est-years.js';
import { displayName, isPrivatePerson, privateAria } from './hidden.js';
// A hidden person's card: a lock and two fixed-width grey bars (name, detail) in place of the text. No real text in the page.
const REDACT_LOCK = 'M26,12h-2V9A8,8,0,0,0,8,9v3H6a2,2,0,0,0-2,2V28a2,2,0,0,0,2,2H26a2,2,0,0,0,2-2V14A2,2,0,0,0,26,12ZM10,9a6,6,0,0,1,12,0v3H10Zm16,19H6V14H26Z';

const BW = 168, BH = 70, HG = 18, VG = 34, IND = 20, SG = 8;

// Children of a person. When two or more spouses are recorded and the children name their mother/father spouse
// (other_parent), each spouse is a box of her own with her children under it; otherwise the children hang from the person.
function spouseGroups(M, p, keep) {
  const sps = M.inlaws(p.id) || []; const kids = M.kids(p.id).filter((k) => !keep || keep.has(k.id));
  if (sps.length < 2 || !kids.some((k) => k.data.other_parent)) return null;
  const gs = sps.map((s) => ({ sp: s, kids: kids.filter((k) => k.data.other_parent === s.id) }));
  const rest = kids.filter((k) => !sps.some((s) => s.id === k.data.other_parent));
  if (rest.length) gs.push({ sp: null, kids: rest });
  return gs;
}

// keep (a Set of ids, or null): only these children are drawn (the search's set); the +N count still counts them all.
export function chartLayout(M, root, isOpen, keep = null) {
  const nodes = []; const paths = []; const meas = new Map();
  // Layout nodes: { key, p, kids(), kidCount, spouse, grouped }. Person nodes open/close; spouse nodes are always open.
  const personNode = (p) => {
    const gs = spouseGroups(M, p, keep);
    return { key: p.id, p, kidCount: M.kids(p.id).length, grouped: !!gs,
      kids: () => (!isOpen(p) ? [] : gs ? gs.map((g) => spouseNode(p, g)) : M.kids(p.id).filter((c) => !keep || keep.has(c.id)).map(personNode)) };
  };
  const spouseNode = (p, g) => ({ key: 's:' + p.id + ':' + (g.sp ? g.sp.id : '-'), p: g.sp || { id: '', data: { name: 'Chưa rõ', sex: 'f' } },
    spouse: true, kidCount: 0, grouped: false, kids: () => g.kids.map(personNode) });
  const measure = (n) => {
    const ks = n.kids(); let r;
    if (!ks.length) r = { w: BW, h: BH, stack: false };
    else if (ks.every((c) => !c.kids().length)) { ks.forEach((c) => meas.set(c.key, { w: BW, h: BH, stack: false })); r = { w: IND + BW, h: BH + SG + ks.length * (BH + SG), stack: true }; }
    else { const cs = ks.map(measure); r = { w: Math.max(BW, cs.reduce((a, c) => a + c.w, 0) + HG * (cs.length - 1)), h: BH + VG + Math.max(...cs.map((c) => c.h)), stack: false }; }
    meas.set(n.key, r); return r;
  };
  const draw = (n, x, y) => {
    const m = meas.get(n.key); const ks = n.kids();
    const bx = m.stack ? x : x + (m.w - BW) / 2;
    nodes.push({ p: n.p, x: bx, y, kids: n.spouse ? 0 : n.kidCount, open: ks.length > 0, spouse: !!n.spouse, grouped: n.grouped });
    if (!ks.length) return;
    if (m.stack) {
      let cy = y + BH + SG; const lx = bx + 10;
      ks.forEach((c) => { draw(c, x + IND, cy); paths.push(`M${lx} ${cy + BH / 2}H${x + IND}`); cy += BH + SG; });
      paths.push(`M${lx} ${y + BH}V${cy - SG - BH / 2}`);
    } else {
      let cx = x + (m.w - (ks.reduce((a, c) => a + meas.get(c.key).w, 0) + HG * (ks.length - 1))) / 2;
      const top = y + BH + VG, my = y + BH + VG / 2, px = bx + BW / 2, cs = [];
      ks.forEach((c) => { const cm = meas.get(c.key); draw(c, cx, top); cs.push(cm.stack ? cx + 10 : cx + cm.w / 2); cx += cm.w + HG; });
      paths.push(`M${px} ${y + BH}V${my}`, `M${Math.min(px, ...cs)} ${my}H${Math.max(px, ...cs)}`, ...cs.map((c) => `M${c} ${my}V${top}`));
    }
  };
  const top = personNode(root); const m = measure(top); draw(top, 0, 0);
  return { nodes, paths, w: m.w, h: m.h };
}

// The years on a card, short like the list rows ("1915–2000"). A born year that is only estimated reads "≈1915–2000" with no
// words ("sinh", "mất", "ước tính"): the full text (and its basis) is on the profile. Otherwise the stored years and the estimate.
function cardYears(M, p) {
  const d = p.data; const items = M.estOf ? M.estOf(p) : [];
  const bornEst = items.find((i) => i.kind === 'born'); const diedEst = items.find((i) => i.kind === 'died');
  if (d.born || !bornEst) return [years(d), M.estOf ? estPlain(items, !!(d.died || d.death_date)) : ''].filter(Boolean).join(' · ');
  // the end: the stored death year, else the estimated death, else the estimated birth range's upper year (the same range the list shows)
  const end = d.died ? approxYear(d.died) : diedEst ? diedEst.hi : bornEst.hi;
  return `≈${bornEst.lo}${end && String(end) !== String(bornEst.lo) ? '–' + end : ''}`;
}

export function chartSvg(M, L, selId, scale = 1, linked = new Set()) {
  // Spouses in order (married-in people from the projection, else the spouse text); one line, the rest counted.
  const spLine = (p, d) => {
    const sps = (M.inlaws(p.id) || []).map((q) => q.data.name);
    const names = sps.length ? sps : spousesOf(d).map((x) => x.name);
    if (!names.length) return '';
    const lbl = d.sex === 'f' ? 'Chồng' : 'Vợ';
    return `<text x="12" y="53" class="cm csp">${lbl}: ${esc(names[0].slice(0, 22))}${names.length > 1 ? ' +' + (names.length - 1) : ''}</text>`;
  };
  const box = (n) => {
    const d = n.p.data; const sx = d.sex === 'f' ? 'f' : d.sex === 'm' ? 'm' : 'u';
    // years: the stored ones, then the live estimate for a missing year (est-years.js; none for a hidden living person)
    const yrs = cardYears(M, n.p);
    const shape = sx === 'm' ? `<rect class="csx" x="${BW - 16}" y="${BH - 16}" width="8" height="8"/>` : sx === 'f' ? `<circle class="csx" cx="${BW - 12}" cy="${BH - 12}" r="4.5"/>` : '';
    const meta = n.spouse ? [d.spouse_n ? 'Vợ thứ ' + d.spouse_n : (sx === 'f' ? 'Vợ' : sx === 'm' ? 'Chồng' : 'Vợ/chồng'), yrs].filter(Boolean).join(' · ')
      : [yrs, d.gio_lunar || d.death_lunar ? 'Giỗ ' + (d.gio_lunar || d.death_lunar) : ''].filter(Boolean).join(' · ') || 'Đời ' + (d.gen || '?');
    // a hidden person's card: no rank (Ông/Bà come from the sex, which is private): the generation only
    const rk = isPrivatePerson(d) ? '' : rank(d) + ' · ';
    const tg = n.kids ? `<g class="ctg ${n.open ? 'op' : ''}" data-tg="${n.p.id}" transform="translate(${BW / 2 - 16},${BH - 9})"><rect width="32" height="18" rx="9"/><text x="16" y="13">${n.open ? '−' : '+' + n.kids}</text></g>` : '';
    // The title line: the name, or "Chưa rõ tên" for a visible record with no name (never an empty line); a hidden person is a bar.
    const label = n.spouse ? (sx === 'f' ? 'Vợ: ' : sx === 'm' ? 'Chồng: ' : 'Vợ/chồng: ') + displayName(d) : displayName(d);
    const priv = isPrivatePerson(d);
    const sel = n.p.id && n.p.id === selId;
    return `<g class="cbx ${sx}${n.spouse ? ' sp' : ''}${sel ? ' sel' : ''}" ${n.p.id ? `data-sel="${n.p.id}"` : ''} transform="translate(${n.x},${n.y})" tabindex="0" role="button" aria-label="${priv ? esc(privateAria()) : `${esc(rank(d))} ${esc(d.name)}`}${sx === 'm' ? ', nam' : sx === 'f' ? ', nữ' : ''}${yrs.includes('~') ? ', ' + yrs.replace(/~/g, 'khoảng ') : ''}">${shape}<rect class="b" width="${BW}" height="${BH}"/><rect class="s" width="4" height="${BH}"/>
      ${priv ? `<g class="redact-svg" role="img" aria-label="${esc(privateAria())}"><path class="rdx-lock" transform="translate(12,7) scale(.5)" d="${REDACT_LOCK}"/><rect class="rdx-name" x="32" y="9" width="63" height="12" rx="3"/><rect class="rdx-detail" x="12" y="28" width="36" height="8" rx="3"/></g>` : `<text x="12" y="20" class="cn">${esc(label)}${d.name_han && !n.spouse ? `<tspan class="ch" lang="zh-Hant"> ${esc(d.name_han)}</tspan>` : ''}</text><text x="12" y="37" class="cm">${esc(n.spouse ? meta : rk + meta)}</text>`}${n.grouped || n.spouse ? '' : spLine(n.p, d)}${n.p.id && linked.has(n.p.id) ? `<text class="clk" x="${BW - 8}" y="18" text-anchor="end"><title>Cũng có trong cây khác</title>⇄</text>` : ''}${tg}</g>`;
  };
  return `<svg class="tchart" viewBox="-4 -4 ${L.w + 8} ${L.h + 22}" width="${(L.w + 8) * scale}" height="${(L.h + 22) * scale}"><path class="cl" d="${L.paths.join('')}"/>${L.nodes.map(box).join('')}</svg>`;
}
