// Desktop tree chart (design D1): boxes + connectors, open/close per branch, click a box to show details.
// Compact org-chart layout: a parent whose visible children are all leaves stacks them in a column.
// Card text wraps to at most two lines per field (measured with canvas, the SVG text font); a field past two lines ends
// with "…" and the full text is in a <title>. Every card of one generation row is as tall as the tallest one in that row.
import { rank, years, esc, spousesOf, approxYear } from './model.js';
import { estPlain } from './est-years.js';
import { displayName, isPrivatePerson, privateAria, LOCK_PATH } from './hidden.js';

const BW = 168, BH = 70, HG = 18, VG = 34, IND = 20, SG = 8;
const PADL = 12, PADR = 8, LAB = 20, FLD = 37, LH = 13, SPG = 16, NEED = 17; // card text: x, right pad, label y, first subtitle y, line step, gap before "Vợ", bottom pad
const CTX_H = 40, CTX_G = 22; // a context card (the trees above the root) and the dashed gap below it
const FIELD_LINES = 2;

// Text width in SVG user units (the chart's font: the --sans token at the --text-scale size of .cm).
let mctx = null;
function textWidth(str, size) {
  try {
    if (!mctx && typeof document !== 'undefined') mctx = document.createElement('canvas').getContext('2d');
    if (mctx) { mctx.font = `${size}px ${(typeof getComputedStyle === 'function' && getComputedStyle(document.documentElement).getPropertyValue('--sans').trim()) || 'sans-serif'}`; return mctx.measureText(str).width; }
  } catch { /* no canvas: the estimate below */ }
  return str.length * size * 0.55;
}
// The text cut to fit maxW with "…" at its end.
function fit(str, maxW, size) {
  let s = str; while (s.length > 1 && textWidth(s + '…', size) > maxW) s = s.slice(0, -1);
  return s.trimEnd() === str ? str : s.trimEnd() + '…';
}
// Words wrapped into at most maxLines lines of maxW; past that the last line ends with "…". full = the whole text.
function wrap(str, maxW, size, maxLines = FIELD_LINES) {
  const full = String(str || '').trim(); if (!full) return { lines: [], cut: false, full };
  const words = full.split(/\s+/); const all = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (!cur || textWidth(t, size) <= maxW) cur = t; else { all.push(cur); cur = w; }
  }
  all.push(cur);
  const cut = all.length > maxLines;
  const lines = all.slice(0, maxLines).map((l) => (textWidth(l, size) > maxW ? fit(l, maxW, size) : l));
  if (cut) lines[lines.length - 1] = fit(lines[lines.length - 1] + ' ' + all.slice(maxLines).join(' '), maxW, size);
  return { lines, cut, full };
}
// Parts joined with " · ", empty parts and stray separators dropped.
const joinParts = (parts) => parts.map((p) => String(p || '').replace(/^[\s·]+|[\s·]+$/g, '')).filter(Boolean).join(' · ');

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

// The years on a card, short like the list rows ("1915–2000"). A born year that is only estimated reads "≈1915–2000" with no
// words ("sinh", "mất", "ước tính"): the full text (and its basis) is on the profile. Otherwise the stored years and the estimate.
function cardYears(M, p) {
  const d = p.data; const items = M.estOf ? M.estOf(p) : [];
  const bornEst = items.find((i) => i.kind === 'born'); const diedEst = items.find((i) => i.kind === 'died');
  if (d.born || !bornEst) return joinParts([years(d), M.estOf ? estPlain(items, !!(d.died || d.death_date)) : '']);
  // the end: the stored death year, else the estimated death, else the estimated birth range's upper year (the same range the list shows)
  const end = d.died ? approxYear(d.died) : diedEst ? diedEst.hi : bornEst.hi;
  return `≈${bornEst.lo}${end && String(end) !== String(bornEst.lo) ? '–' + end : ''}`;
}
// The text of one card: the subtitle (rank, years, giỗ; a spouse's role and years) and the "Vợ/Chồng: …" line, wrapped.
// The card's own height: the room its last line needs, never below BH.
function cardText(M, n, size) {
  const d = n.p.data; const sx = d.sex === 'f' ? 'f' : d.sex === 'm' ? 'm' : 'u';
  // years: the stored ones, then the live estimate for a missing year (est-years.js; none for a hidden living person)
  const yrs = cardYears(M, n.p);
  const gio = d.gio_lunar || d.death_lunar ? 'Giỗ ' + (d.gio_lunar || d.death_lunar) : '';
  const sub = n.spouse ? joinParts([d.spouse_n ? 'Vợ thứ ' + d.spouse_n : (sx === 'f' ? 'Vợ' : sx === 'm' ? 'Chồng' : 'Vợ/chồng'), yrs])
    : joinParts([isPrivatePerson(d) ? '' : rank(d), joinParts([yrs, gio]) || 'Đời ' + (d.gen || '?')]);
  // the spouse line: the recorded spouses (the projection), else the spouse text; none on a spouse box or a grouped card
  const sps = (M.inlaws(n.p.id) || []).map((q) => q.data.name);
  const names = n.spouse || n.grouped ? [] : sps.length ? sps : spousesOf(d).map((x) => x.name);
  const spTxt = names.length ? `${sx === 'f' ? 'Chồng' : 'Vợ'}: ${names[0]}${names.length > 1 ? ' +' + (names.length - 1) : ''}` : '';
  const maxW = BW - PADL - PADR;
  const meta = wrap(sub, maxW, size);
  const sp = wrap(spTxt, maxW, size);
  const metaY = meta.lines.map((_, i) => FLD + i * LH);
  const spY0 = (metaY.length ? metaY[metaY.length - 1] + SPG : FLD);
  const spY = sp.lines.map((_, i) => spY0 + i * LH);
  const lastY = (spY.length ? spY[spY.length - 1] : metaY.length ? metaY[metaY.length - 1] : FLD);
  return { sx, meta, metaY, sp, spY, need: Math.max(BH, lastY + NEED) };
}

// keep (a Set of ids, or null): only these children are drawn (the search's set); the +N count still counts them all.
// Returns { nodes, paths, w, h }: nodes carry their card text (t) and height (h); every card of a generation row is rowH tall.
export function chartLayout(M, root, isOpen, keep = null) {
  const size = 11 * (parseFloat(typeof getComputedStyle === 'function' && getComputedStyle(document.documentElement).getPropertyValue('--text-scale')) || 1);
  const nodes = []; const paths = []; const meas = new Map(); const txt = new Map(); const rowH = [];
  // Layout nodes: { key, p, kids(), kidCount, spouse, grouped }. Person nodes open/close; spouse nodes are always open.
  const personNode = (p) => {
    const gs = spouseGroups(M, p, keep);
    return { key: p.id, p, kidCount: M.kids(p.id).length, grouped: !!gs,
      kids: () => (!isOpen(p) ? [] : gs ? gs.map((g) => spouseNode(p, g)) : M.kids(p.id).filter((c) => !keep || keep.has(c.id)).map(personNode)) };
  };
  const spouseNode = (p, g) => ({ key: 's:' + p.id + ':' + (g.sp ? g.sp.id : '-'), p: g.sp || { id: '', data: { name: 'Chưa rõ', sex: 'f' } },
    spouse: true, kidCount: 0, grouped: false, kids: () => g.kids.map(personNode) });
  const top = personNode(root);
  // pass 1: the card text of every drawn card, and the tallest card of each generation row
  const scan = (n, d) => { const t = cardText(M, n, size); txt.set(n.key, t); rowH[d] = Math.max(rowH[d] || 0, t.need); n.kids().forEach((c) => scan(c, d + 1)); };
  scan(top, 0);
  const H = (d) => rowH[d] || BH;
  const measure = (n, d) => {
    const ks = n.kids(); let r; const h = H(d);
    if (!ks.length) r = { w: BW, h, stack: false };
    else if (ks.every((c) => !c.kids().length)) { ks.forEach((c) => meas.set(c.key, { w: BW, h: H(d + 1), stack: false })); r = { w: IND + BW, h: h + SG + ks.length * (H(d + 1) + SG), stack: true }; }
    else { const cs = ks.map((c) => measure(c, d + 1)); r = { w: Math.max(BW, cs.reduce((a, c) => a + c.w, 0) + HG * (cs.length - 1)), h: h + VG + Math.max(...cs.map((c) => c.h)), stack: false }; }
    meas.set(n.key, r); return r;
  };
  const draw = (n, x, y, d) => {
    const m = meas.get(n.key); const ks = n.kids(); const h = H(d);
    const bx = m.stack ? x : x + (m.w - BW) / 2;
    nodes.push({ p: n.p, x: bx, y, h, t: txt.get(n.key), kids: n.spouse ? 0 : n.kidCount, open: ks.length > 0, spouse: !!n.spouse, grouped: n.grouped });
    if (!ks.length) return;
    if (m.stack) {
      const ch = H(d + 1); let cy = y + h + SG; const lx = bx + 10;
      ks.forEach((c) => { draw(c, x + IND, cy, d + 1); paths.push(`M${lx} ${cy + ch / 2}H${x + IND}`); cy += ch + SG; });
      paths.push(`M${lx} ${y + h}V${cy - SG - ch / 2}`);
    } else {
      let cx = x + (m.w - (ks.reduce((a, c) => a + meas.get(c.key).w, 0) + HG * (ks.length - 1))) / 2;
      const ctop = y + h + VG, my = y + h + VG / 2, px = bx + BW / 2, cs = [];
      ks.forEach((c) => { const cm = meas.get(c.key); draw(c, cx, ctop, d + 1); cs.push(cm.stack ? cx + 10 : cx + cm.w / 2); cx += cm.w + HG; });
      paths.push(`M${px} ${y + h}V${my}`, `M${Math.min(px, ...cs)} ${my}H${Math.max(px, ...cs)}`, ...cs.map((c) => `M${c} ${my}V${ctop}`));
    }
  };
  const m = measure(top, 0); draw(top, 0, 0, 0);
  return { nodes, paths, w: m.w, h: m.h, size };
}

// ctx (or null): the trees above the root, { cards: [{ label, title, href }], why } (the list's rows, read by app.js).
export function chartSvg(M, L, selId, scale = 1, linked = new Set(), ctx = null) {
  const size = L.size;
  const box = (n) => {
    const d = n.p.data; const sx = n.t.sx; const t = n.t;
    const shape = sx === 'm' ? `<rect class="csx" x="${BW - 16}" y="${n.h - 16}" width="8" height="8"/>` : sx === 'f' ? `<circle class="csx" cx="${BW - 12}" cy="${n.h - 12}" r="4.5"/>` : '';
    const tg = n.kids ? `<g class="ctg ${n.open ? 'op' : ''}" data-tg="${n.p.id}" transform="translate(${BW / 2 - 16},${n.h - 9})"><rect width="32" height="18" rx="9"/><text x="16" y="13">${n.open ? '−' : '+' + n.kids}</text></g>` : '';
    // The title line: the name, or "Chưa rõ tên" for a visible record with no name; a hidden person's line is a lock and a grey bar.
    const label = n.spouse ? (sx === 'f' ? 'Vợ: ' : sx === 'm' ? 'Chồng: ' : 'Vợ/chồng: ') + displayName(d) : displayName(d);
    const priv = isPrivatePerson(d);
    const titleEl = priv
      ? `<g class="redact-svg" role="img" aria-label="${esc(privateAria())}"><path class="rdx-lock" transform="translate(${PADL},${LAB - 14}) scale(.5)" d="${LOCK_PATH}"/><rect class="rdx-name" x="${PADL + 18}" y="${LAB - 11}" width="63" height="12" rx="3"/></g>`
      : `<text x="${PADL}" y="${LAB}" class="cn">${esc(label)}${d.name_han && !n.spouse ? `<tspan class="ch" lang="zh-Hant"> ${esc(d.name_han)}</tspan>` : ''}</text>`;
    const sel = n.p.id && n.p.id === selId;
    const fields = (lines, ys, cls, full, cut) => lines.map((ln, i) => `<text x="${PADL}" y="${ys[i]}" class="${cls}">${cut && i === 0 ? `<title>${esc(full)}</title>` : ''}${esc(ln)}</text>`).join('');
    const subTxt = fields(t.meta.lines, t.metaY, 'cm', t.meta.full, t.meta.cut);
    const spTxt = fields(t.sp.lines, t.spY, 'cm csp', t.sp.full, t.sp.cut);
    return `<g class="cbx ${sx}${n.spouse ? ' sp' : ''}${sel ? ' sel' : ''}" ${n.p.id ? `data-sel="${n.p.id}"` : ''} transform="translate(${n.x},${n.y})" tabindex="0" role="button" aria-label="${priv ? esc(privateAria()) : `${esc(rank(d))} ${esc(displayName(d))}`}${sx === 'm' ? ', nam' : sx === 'f' ? ', nữ' : ''}${t.meta.full.includes('~') ? ', ' + t.meta.full.replace(/~/g, 'khoảng ') : ''}">${shape}<rect class="b" width="${BW}" height="${n.h}"/><rect class="s" width="4" height="${n.h}"/>
      ${titleEl}${subTxt}${n.grouped || n.spouse ? '' : spTxt}${n.p.id && linked.has(n.p.id) ? `<text class="clk" x="${BW - 8}" y="18" text-anchor="end"><title>Cũng có trong cây khác</title>⇄</text>` : ''}${tg}</g>`;
  };
  // the trees above the root: one card per tree, a dashed line down to the next card and to the root (the list's wording)
  const cards = ctx?.cards || []; const off = cards.length * (CTX_H + CTX_G); const cx = L.w / 2;
  const above = cards.map((c, i) => {
    const y = i * (CTX_H + CTX_G); const title = wrap(c.title, BW - 24, size, 1);
    return `<a href="${esc(c.href)}" class="ctx" aria-label="${esc(c.label)}: ${esc(c.title)}"><rect class="ctx-b" x="${cx - BW / 2}" y="${y}" width="${BW}" height="${CTX_H}"/><text x="${cx - BW / 2 + PADL}" y="${y + 14}" class="ctx-k">${esc(c.label)}</text><text x="${cx - BW / 2 + PADL}" y="${y + 31}" class="ctx-t">${title.cut ? `<title>${esc(title.full)}</title>` : ''}${esc(title.lines[0] || '')}</text></a>`;
  }).join('');
  const link = cards.map((_, i) => `M${cx} ${i * (CTX_H + CTX_G) + CTX_H}V${(i + 1) * (CTX_H + CTX_G)}`).join('');
  const why = cards.length && ctx.why ? wrap(ctx.why, Math.max(BW, L.w) - 16, size, 1) : null;
  const whyY = off - CTX_G / 2 + 4; const whyW = why ? textWidth(why.lines[0] || '', size) + 8 : 0;
  const whySvg = why ? `<rect class="ctx-wbg" x="${cx - whyW / 2}" y="${off - CTX_G / 2 - 8}" width="${whyW}" height="16"/><text x="${cx}" y="${whyY}" class="ctx-why">${why.lines[0] || ''}</text>` : '';
  return `<svg class="tchart" viewBox="-4 -4 ${L.w + 8} ${L.h + 22 + off}" width="${(L.w + 8) * scale}" height="${(L.h + 22 + off) * scale}">`
    + `<g transform="translate(0,${off})"><path class="cl" d="${L.paths.join('')}"/>${L.nodes.map(box).join('')}</g>`
    + `${above}${cards.length ? `<path class="ctx-ln" d="${link}"/>` : ''}${whySvg}</svg>`;
}
