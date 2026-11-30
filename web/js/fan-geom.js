// Fan (ancestor) chart geometry, pure (no DOM, no imports): the app page (fan.js), the book (bookplan.js, book.js) and the
// unit tests share it. Cells are { gen, j, id }. Gen 0 is the person (one cell, j 0). Gen g has 2^g cells: j 0 is the
// leftmost edge (the paternal side), j 2^g - 1 the rightmost (maternal). A person at (g, j) has the father at (g+1, 2j)
// and the mother at (g+1, 2j+1). Angles: radians, 0 = east, PI = west, counter-clockwise; the fan opens upward.

export const FAN = { R0: 64, RING: 72, PAD: 14, FONT: 14, LINE: 17, ARC_H: 120, GEN_MIN: 3, GEN_MAX: 6, GEN_DEF: 4 };
const CW = FAN.FONT * 0.56; // average glyph width at FONT size (SVG units)
const PI = Math.PI;

export const fanGens = (n) => { const v = Math.round(Number(n)); return v >= FAN.GEN_MIN && v <= FAN.GEN_MAX ? v : FAN.GEN_DEF; };
export const fanRadius = (n) => FAN.R0 + fanGens(n) * FAN.RING;

// The parents of a person as { father, mother } (null when not recorded). Sex decides the side: the first parent recorded
// as a man is the father, the first other one recorded as a woman the mother. A parent with no sex fills the side still
// empty, in the order given (father first).
export function parentPair(ids, sexOf = () => '') {
  const list = (ids || []).filter(Boolean);
  let father = list.find((i) => sexOf(i) === 'm') || null;
  let mother = list.find((i) => i !== father && sexOf(i) === 'f') || null;
  for (const i of list) {
    if (i === father || i === mother) continue;
    if (!father) father = i; else if (!mother) mother = i;
  }
  return { father, mother };
}

// Every cell of an n-generation fan (gen 0 to n), ids null where no ancestor is recorded. pairOf(id) -> { father, mother }.
export function fanSlots(pairOf, rootId, n) {
  const gens = fanGens(n);
  const cells = [{ gen: 0, j: 0, id: rootId || null }];
  let level = [rootId || null];
  for (let g = 1; g <= gens; g++) {
    const next = [];
    for (const id of level) {
      const p = id ? pairOf(id) || {} : {};
      next.push(p.father || null, p.mother || null);
    }
    next.forEach((id, j) => cells.push({ gen: g, j, id }));
    level = next;
  }
  return cells;
}

// The geometry of cell (g, j) in a fan of any size: its angles a1 (the start, larger angle) to a2, the radii r1 to r2, the mid
// angle and mid radius (where its label sits), and the arc length at mid radius (span * rm).
export function cellGeom(g, j) {
  const span = g === 0 ? PI : PI / 2 ** g;
  const a1 = g === 0 ? PI : PI - j * span;
  const a2 = a1 - span;
  const r1 = g === 0 ? 0 : FAN.R0 + (g - 1) * FAN.RING;
  const r2 = g === 0 ? FAN.R0 : FAN.R0 + g * FAN.RING;
  return { g, j, a1, a2, r1, r2, span, mid: (a1 + a2) / 2, rm: (r1 + r2) / 2 };
}

const f2 = (x) => String(Math.round(x * 100) / 100);
// The SVG path of a cell: an annular sector (the centre cell is a half disk). Sweep 1 runs over the top, left to right.
export function cellPath(c) {
  const P = (r, a) => `${f2(r * Math.cos(a))} ${f2(-r * Math.sin(a))}`;
  if (c.r1 === 0) return `M${P(c.r2, c.a1)}A${f2(c.r2)} ${f2(c.r2)} 0 0 1 ${P(c.r2, c.a2)}Z`;
  return `M${P(c.r2, c.a1)}A${f2(c.r2)} ${f2(c.r2)} 0 0 1 ${P(c.r2, c.a2)}L${P(c.r1, c.a2)}A${f2(c.r1)} ${f2(c.r1)} 0 0 0 ${P(c.r1, c.a1)}Z`;
}

// Wraps text onto at most maxLines lines of maxChars characters each (words kept whole where they fit). A long word is cut;
// when text does not fit, the last line ends with an ellipsis.
export function fitLines(text, maxChars, maxLines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (t.length <= maxChars) cur = t; else { if (cur) lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  const cut = (s) => (s.length > maxChars ? s.slice(0, Math.max(1, maxChars - 1)) + '…' : s);
  const over = lines.length > maxLines;
  const kept = lines.slice(0, Math.max(0, maxLines)).map(cut);
  if (over && kept.length) kept[kept.length - 1] = kept[kept.length - 1].replace(/…$/, '').slice(0, Math.max(1, maxChars - 1)) + '…';
  return kept;
}

// The label of a cell: its text lines and where they sit. Two orientations fit a cell: tangential (the text runs along the
// arc, the lines stack outward across the ring) and radial (the text runs outward along the radius, the lines sit across
// the arc). The one that holds more characters is used, so the outer rings take radial text and the wide ones tangential.
// The centre cell (the person) takes two name lines and the years, horizontal, inside its half disk.
// text: { name, years } (already the display text, redacted by the caller).
export function cellLabel(c, text, mode = 'fit') {
  if (c.g === 0) {
    const maxChars = Math.max(4, Math.floor((FAN.R0 * 1.5) / CW));
    const withYears = !!text.years;
    const nameLines = fitLines(text.name, maxChars, withYears ? 2 : 2);
    const yearLines = withYears ? fitLines(text.years, maxChars, 1) : [];
    const lines = [...nameLines, ...yearLines];
    return { x: 0, y: -FAN.R0 * 0.42, rot: 0, lines, start: -((lines.length - 1) * FAN.LINE) / 2 };
  }
  const arc = c.rm * c.span;
  const room = FAN.RING - 12; // across the ring
  const tan = { chars: Math.max(1, Math.floor((arc - 10) / CW)), lines: Math.min(3, Math.max(1, Math.floor(room / FAN.LINE))) };
  const rad = { chars: Math.max(1, Math.floor(room / CW)), lines: Math.min(3, Math.max(1, Math.floor((arc - 8) / FAN.LINE))) };
  // characters per line count twice: three lines of three letters read worse than one line of seven
  const useTan = mode !== 'radial' && tan.chars * tan.chars * tan.lines >= rad.chars * rad.chars * rad.lines;
  const cfg = useTan ? tan : rad;
  const withYears = !!text.years && cfg.lines >= 2;
  const nameLines = fitLines(text.name, cfg.chars, Math.min(2, cfg.lines - (withYears ? 1 : 0)));
  const yearLines = withYears ? fitLines(text.years, cfg.chars, 1) : [];
  const lines = [...nameLines, ...yearLines];
  const midDeg = (c.mid * 180) / PI;
  // tangential: the text baseline follows the arc at the mid angle (always upright: -90..90 degrees);
  // radial: the baseline points outward, flipped on the west half so it still reads upright
  const rot = useTan ? 90 - midDeg : -midDeg + (Math.cos(c.mid) < 0 ? 180 : 0);
  return { x: c.rm * Math.cos(c.mid), y: -c.rm * Math.sin(c.mid), rot, lines, start: -((lines.length - 1) * FAN.LINE) / 2 };
}

// Curved labels: a ring whose arc (at its mid radius) is at least CURVE_MIN long takes text on arcs. Each line is a
// concentric arc through the middle of the segment, drawn clockwise (over the top, from the larger angle to the smaller),
// so the glyphs stand outward and every line runs from left to right. The west half keeps that direction too: the
// travel direction always has a positive x, so the text is never upside down or reversed. Narrower rings keep radial text.
export const CURVE_MIN = 3 * FAN.FONT;
const CW_CURVE = FAN.FONT * 0.6; // glyph width along an arc (a conservative average)
export const arcD = (r, a1, a2) => {
  const P = (a) => `${f2(r * Math.cos(a))} ${f2(-r * Math.sin(a))}`;
  return `M${P(a1)}A${f2(r)} ${f2(r)} 0 0 1 ${P(a2)}`;
};
// The lines of a curved label and their baseline radii (line 0 is the outermost). The budget of every line is the
// innermost one's arc, so no line runs past the segment; a long name wraps to a second line, then ends in an ellipsis.
export function curvedLines(c, text) {
  const room = FAN.RING - 12;
  const total = Math.min(3, Math.max(1, Math.floor(room / FAN.LINE)));
  const withYears = !!text.years && total >= 2;
  // budget from the shortest arc: the innermost line, whose radius is the lowest
  const inner = c.rm - ((total - 1) / 2) * FAN.LINE + FAN.FONT * 0.35;
  const chars = Math.max(1, Math.floor((inner * c.span - 6) / CW_CURVE));
  const lines = [
    ...fitLines(text.name, chars, Math.min(2, total - (withYears ? 1 : 0))),
    ...(withYears ? fitLines(text.years, chars, 1) : []),
  ];
  const L = lines.length;
  const radii = lines.map((_, i) => c.rm + ((L - 1) / 2 - i) * FAN.LINE + FAN.FONT * 0.35);
  return { lines, radii };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// The redaction mark of a private cell: a lock over a gray bar, on the label's axis. Width follows the cell (no text).
function redact(c, lab) {
  const w = c.g === 0 ? 60 : Math.max(10, Math.min(FAN.RING - 24, c.rm * c.span - 14));
  return `<g class="fan-redact" transform="translate(${f2(lab.x)} ${f2(lab.y)}) rotate(${f2(lab.rot)})"><rect class="fan-bar" x="${f2(-w / 2)}" y="4" width="${f2(w)}" height="6" rx="3"/><g class="fan-lock" transform="translate(0 -7)"><path d="M-3.5 0V-3.5A3.5 3.5 0 0 1 3.5 -3.5V0" stroke-width="2"/><rect x="-5" y="0" width="10" height="8" rx="1.5"/></g></g>`;
}

// The fan as SVG markup. info(id) -> { cls: 'm' | 'f' | 'u' | 'hid', name, years } (name already redacted: a private person
// passes cls 'hid' and the private label as name). opts: { n, href(id, gen) -> string (a link per filled cell), title }.
// Empty ancestors are a dashed outline (class empty). Segments carry data-id and class fan-seg, colours come from the CSS tokens.
export function fanMarkup(cells, info, opts = {}) {
  const n = fanGens(opts.n || Math.max(FAN.GEN_DEF, ...cells.map((c) => c.gen)));
  const R = fanRadius(n) + FAN.PAD;
  const out = [];
  const guides = [];
  const byKey = new Map(cells.map((c) => [`${c.gen}:${c.j}`, c]));
  // rings first, the person's centre last: the centre is never overlapped by a ring's stroke
  const ordered = [...cells.filter((c) => c.gen > 0), ...cells.filter((c) => c.gen === 0)];
  for (const cell of ordered) {
    if (cell.gen > n) continue;
    const c = cellGeom(cell.gen, cell.j);
    const path = `<path d="${cellPath(c)}"/>`;
    if (!cell.id) {
      // a gap: an empty ancestor whose child is recorded (its father or mother is what is missing). An action (+), not
      // a link: fan.js opens the add-parent flow (editor) or the góp ý form (viewer) for that child
      const child = cell.gen >= 1 ? byKey.get(`${cell.gen - 1}:${cell.j >> 1}`)?.id : null;
      if (child && opts.gap) {
        const pl = cellLabel(c, { name: '', years: '' });
        out.push(`<g class="fan-seg empty gap" data-gen="${cell.gen}" data-gap-child="${esc(child)}" data-side="${cell.j % 2 === 0 ? 'f' : 'm'}" role="button" tabindex="0"><title>${esc(opts.gapTitle || '')}</title>${path}<path class="fan-plus" transform="translate(${f2(pl.x)} ${f2(pl.y)})" d="M-5 0H5M0 -5V5"/></g>`);
        continue;
      }
      out.push(`<g class="fan-seg empty" data-gen="${cell.gen}">${path}</g>`); continue;
    }
    const inf = info(cell.id) || { cls: 'u', name: '', years: '' };
    const hidden = inf.cls === 'hid';
    // a private person: no text, the shared redaction look (a lock and a gray bar where the name goes); the title keeps
    // the private label for assistive tech
    const curved = c.g > 0 && c.rm * c.span >= CURVE_MIN;
    let text = '';
    if (hidden) text = redact(c, cellLabel(c, { name: '', years: '' }));
    else if (curved) {
      const { lines, radii } = curvedLines(c, inf);
      // the guide arc lives in <defs> (never painted); the text follows it through textPath
      lines.forEach((t, i) => guides.push(`<path id="fan-${cell.gen}-${cell.j}-${i}" d="${arcD(radii[i], c.a1, c.a2)}" fill="none" stroke="none"/>`));
      text = lines.map((t, i) => `<text class="fan-t" font-size="${FAN.FONT}" text-anchor="middle"><textPath href="#fan-${cell.gen}-${cell.j}-${i}" startOffset="50%">${esc(t)}</textPath></text>`).join('');
    } else {
      const lab = cellLabel(c, inf, 'radial');
      const tspans = lab.lines.map((t, i) => `<tspan x="0" ${i === 0 ? `y="${f2(lab.start)}"` : `dy="${FAN.LINE}"`}>${esc(t)}</tspan>`).join('');
      text = lab.lines.length ? `<text class="fan-t" font-size="${FAN.FONT}" text-anchor="middle" transform="translate(${f2(lab.x)} ${f2(lab.y)}) rotate(${f2(lab.rot)})">${tspans}</text>` : '';
    }
    const label = [inf.name, inf.years].filter(Boolean).join(' · ');
    const title = `<title>${esc(label)}</title>`;
    const cls = `fan-seg ${inf.cls}`;
    const body = `${path}${text}`;
    if (opts.href) out.push(`<a class="${cls}" data-id="${esc(cell.id)}" data-gen="${cell.gen}" href="${esc(opts.href(cell.id, cell.gen))}">${title}${body}</a>`);
    else out.push(`<g class="${cls}" data-id="${esc(cell.id)}" data-gen="${cell.gen}">${title}${body}</g>`);
  }
  const label = esc(opts.title || 'Biểu đồ quạt');
  return `<svg class="fan" viewBox="${f2(-R)} ${f2(-R)} ${f2(2 * R)} ${f2(R + FAN.PAD)}" role="img" aria-label="${label}, ${n} đời"><defs>${guides.join('')}</defs>${out.join('')}</svg>`;
}
