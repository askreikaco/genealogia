// The one map module: the profile's Hành trình and the book's Bản đồ page draw with it (the app's Bản đồ page keeps its own
// code, as on master). The style is the app's (OpenFreeMap, the same URL), so the tiles and their attribution are the same.
// A place is a dot labelled with its year, faded by age (migration.js yearPoints). The dots are symbols with their own
// images, so they draw above the base labels; the year labels never hide. The sea and the two island groups of Vietnam are
// an overlay label layer (Vietnamese names, whatever the base map shows). The MapLibre global is window.maplibregl.

// The overlay names: Vietnamese, in the middle of each area (lat, lon). Not a data file: the names are fixed text.
export const OVERLAY_NAMES = [
  { name: 'Quần đảo Hoàng Sa', lat: 16.5, lon: 112.0 },
  { name: 'Quần đảo Trường Sa', lat: 9.6, lon: 114.0 },
  { name: 'Biển Đông', lat: 13.2, lon: 112.4 },
];
// print only: the other names the compliance labels need (the book shows no base-map text)
const PRINT_ONLY = [{ name: 'Côn Đảo', lat: 8.7, lon: 106.6 }, { name: 'Phú Quốc', lat: 10.25, lon: 103.95 }];
const FONT = ['Noto Sans Regular'];
// The whole of Vietnam's land, as the book cuts its place names: the land border with China, Laos and Cambodia, and the
// coast pushed 1.2° seaward (so the coastal cities are in, Hải Nam and the Chinese cities are out). A place outside it
// gets no name in the print style (only the three gray country names).
export const VN_POLY = { type: 'Polygon', coordinates: [[
  [102.1, 22.5], [104.0, 22.9], [105.2, 23.3], [106.7, 22.8], [107.4, 21.6], [109.1, 21.5],
  [108.0, 21.0], [107.9, 20.6], [107.0, 19.6], [107.1, 18.5], [107.5, 17.7], [108.2, 16.1], [108.6, 16.1], [109.5, 15.4],
  [109.9, 13.5], [110.1, 12.0], [109.6, 11.0], [108.7, 10.5], [108.1, 10.3], [107.6, 9.5], [106.8, 8.6], [106.3, 8.4],
  [105.5, 8.6], [104.7, 8.7], [105.0, 9.6], [104.4, 10.4], [105.1, 10.6], [106.2, 11.7], [106.9, 13.6], [107.3, 14.5],
  [106.5, 15.6], [106.1, 16.5], [105.6, 17.4], [105.4, 17.9], [104.9, 18.4], [104.6, 19.0], [104.0, 20.0], [103.3, 20.9], [103.0, 21.5], [102.2, 22.5]]] };

// The app's base style URL (the same as the Bản đồ page). dark follows the app's theme.
export const styleUrl = (dark) => `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`;

// A token's colour as MapLibre can read it (rgb()), from the page's CSS custom properties; the fallback if it will not resolve.
export function tokenColor(v, fallback) {
  try {
    const el = document.createElement('span'); el.style.color = `var(${v})`; document.body.append(el);
    const c = getComputedStyle(el).color; el.remove();
    return /^rgb/.test(c) ? c : fallback;
  } catch { return fallback; }
}

// The print style: the app's own base style (the same OpenMapTiles vector source) reduced to outlines in grayscale, for the
// black-and-white book. Kept: the background, the water (white, with a thin gray coastline) and the country and province
// borders (dashed gray). No base-map text: the only names are the family's places and the compliance names (tiny, gray).
// Roads, buildings, land use, POIs and fills are dropped.
const GRAY = (v) => `rgb(${v}, ${v}, ${v})`;
export function printStyle(style) {
  const layers = [];
  for (const l of style.layers || []) {
    const sl = l['source-layer']; const src = l.source;
    if (l.type === 'background') { layers.push({ id: l.id, type: 'background', paint: { 'background-color': GRAY(255) } }); continue; }
    if (sl === 'water' && l.type === 'fill') { layers.push({ id: l.id, type: 'fill', source: src, 'source-layer': sl, paint: { 'fill-color': GRAY(255), 'fill-outline-color': GRAY(120) } }); continue; }
    if (sl === 'boundary' && l.type === 'line') { layers.push({ id: l.id, type: 'line', source: src, 'source-layer': sl, filter: ['all', ['<=', ['get', 'admin_level'], 2], ...(l.filter ? [l.filter] : [])], paint: { 'line-color': GRAY(110), 'line-width': 0.8, 'line-dasharray': [3, 2] } }); continue; }
  }
  return { ...style, layers };
}

// Places that are close (about 40 km, 0.36° of latitude) become one dot: their people count together, and the label
// has a line for each place (the larger count first). Used by the book's Bản đồ; the points carry name and count.
export function groupNearby(points, deg = 0.36) {
  const groups = [];
  for (const p of points.filter((x) => !x.overseas && x.lat != null)) {
    const g = groups.find((x) => Math.abs(x.lat - p.lat) < deg && Math.abs(x.lon - p.lon) < deg * 1.1);
    if (g) g.members.push(p);
    else groups.push({ lat: p.lat, lon: p.lon, members: [p] });
  }
  return groups.map((g) => {
    const lines = g.members.map((m) => ({ name: m.name, count: m.count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
    return { lat: g.lat, lon: g.lon, name: lines.map((l) => l.name).join(', '), count: lines.reduce((n, l) => n + l.count, 0), lines };
  });
}

// The dot sizes of the book's map: a place's people count in three steps (1-2 small, 3-9 medium, 10 or more large), black.
export const DOT_R = { S: 4, M: 6.5, L: 9 };
export const dotSize = (n) => (n >= 10 ? 'L' : n >= 3 ? 'M' : 'S');
// The book's point features: one per place (grouped places as one), labelled "Huế · 12 người" and a line per place.
export function countFeatures(groups) {
  return { type: 'FeatureCollection', features: groups.filter((g) => !g.overseas && g.lat != null).map((g) => {
    const lbl = g.lines ? g.lines.map((l) => `${l.name} · ${l.count} người`).join('\n') : `${g.name} · ${g.count} người`;
    return { type: 'Feature', properties: { name: g.name, lbl, count: g.count, img: `cnt-${dotSize(g.count)}` }, geometry: { type: 'Point', coordinates: [g.lon, g.lat] } };
  }) };
}

// The point features of Hành trình's year layer: each dot faded by its age (op), labelled with its year.
export function yearFeatures(points, { names = false, radius = 5 } = {}) {
  return { type: 'FeatureCollection', features: points.filter((p) => !p.overseas && p.lat != null).map((p) => {
    const img = `yrdot-c${Math.round(p.op * 100)}-r${radius}`;
    const lbl = names && p.first != null ? `${p.name} · ${p.label}` : p.label;
    return { type: 'Feature', properties: { name: p.name, key: p.key, lbl, op: p.op, img },
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] } };
  }) };
}
export function overlayFeatures({ print = false } = {}) {
  return { type: 'FeatureCollection', features: (print ? [...OVERLAY_NAMES, ...PRINT_ONLY] : OVERLAY_NAMES).map((o) => ({ type: 'Feature', properties: { name: o.name }, geometry: { type: 'Point', coordinates: [o.lon, o.lat] } })) };
}

// The overlay names as a label layer on any map (added after the style loads).
export function addOverlayLabels(m, { print = false } = {}) {
  m.addSource('ov', { type: 'geojson', data: overlayFeatures({ print }) });
  if (print) m.addLayer({ id: 'ov-dot', type: 'circle', source: 'ov', filter: ['!=', ['get', 'name'], 'Biển Đông'], paint: { 'circle-color': GRAY(0), 'circle-radius': 2.5 } });
  m.addLayer({ id: 'ov-lbl', type: 'symbol', source: 'ov', layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': print ? 7 : 13, 'text-allow-overlap': false, ...(print ? { 'text-anchor': 'top', 'text-offset': [0, 0.6], 'text-padding': 4, 'symbol-avoid-edges': true, 'symbol-sort-key': 1 } : {}) },
    paint: { 'text-color': print ? GRAY(110) : tokenColor('--c-text', 'rgb(22, 22, 22)'), 'text-halo-color': print ? GRAY(255) : tokenColor('--c-bg', 'rgb(255, 255, 255)'), 'text-halo-width': 1.5 } });
}

// A dot image: a disc of the given colour and opacity, with a white rim (2x, for the device pixels).
function addDotImage(m, name, fill, alpha, r) {
  if (m.hasImage && m.hasImage(name)) return;
  const size = Math.ceil((r + 2) * 4);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d'); const cx = size / 2;
  ctx.globalAlpha = alpha; ctx.beginPath(); ctx.arc(cx, cx, r * 2, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgb(255, 255, 255)'; ctx.stroke();
  m.addImage(name, ctx.getImageData(0, 0, size, size), { pixelRatio: 2 });
}

// The year dots (symbols, so they draw above the base map's labels) and their year labels, on top of any base layer. The
// labels are allowed to overlap (ours always draw), and carry a white halo.
// Hành trình's year dots and their labels, on top of the base layer (symbols, so they draw above the base map's labels).
export function addYearLayer(m, points, { names = false, radius = 5 } = {}) {
  const data = yearFeatures(points, { names, radius });
  const fill = tokenColor('--c1', 'rgb(105, 41, 196)');
  for (const f of data.features) addDotImage(m, f.properties.img, fill, f.properties.op, radius);
  m.addSource('yr', { type: 'geojson', data });
  m.addLayer({ id: 'yr-dot', type: 'symbol', source: 'yr', layout: { 'icon-image': ['get', 'img'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': 2 } });
  m.addLayer({ id: 'yr-lbl', type: 'symbol', source: 'yr', layout: { 'text-field': ['get', 'lbl'], 'text-font': FONT, 'text-size': 12, 'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-allow-overlap': true, 'text-ignore-placement': true, 'symbol-sort-key': 3 } });
}
// The book's count dots (black, three sizes) and their labels: the labels find room among themselves (variable anchors) and
// the base map has no labels in print, so only the family's places and the compliance names are written.
export function addCountLayer(m, groups) {
  for (const s of ['S', 'M', 'L']) addDotImage(m, `cnt-${s}`, 'rgb(0, 0, 0)', 1, DOT_R[s]);
  m.addSource('yr', { type: 'geojson', data: countFeatures(groups) });
  m.addLayer({ id: 'yr-dot', type: 'symbol', source: 'yr', layout: { 'icon-image': ['get', 'img'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': 2 } });
  m.addLayer({ id: 'yr-lbl', type: 'symbol', source: 'yr', layout: { 'text-field': ['get', 'lbl'], 'text-font': FONT, 'text-size': 12, 'text-justify': 'left', 'text-variable-anchor': ['right', 'left', 'top', 'bottom'], 'text-radial-offset': 1.03,
    'text-allow-overlap': false, 'text-ignore-placement': false, 'symbol-sort-key': 0 } });
}

// The base map's names in Vietnamese, for this map only: every symbol layer of the style reads name:vi, then name.
export function vietnameseNames(m) {
  const COALESCE = ['coalesce', ['get', 'name:vi'], ['get', 'name']];
  const ours = new Set(['yr-dot', 'yr-lbl', 'ov-lbl']);
  for (const l of m.getStyle()?.layers || []) {
    if (l.type !== 'symbol' || ours.has(l.id) || !l.layout || !('text-field' in l.layout)) continue;
    m.setLayoutProperty(l.id, 'text-field', COALESCE);
  }
}

// The bounds of the family's places (not overseas), with a margin of pad of the span on each side and at least minSpan across,
// so one place still shows its province. null without a place.
export function placesBounds(points, { pad = 0.08, minSpan = 1 } = {}) {
  const pts = points.filter((p) => !p.overseas && p.lat != null);
  if (!pts.length) return null;
  const lons = pts.map((p) => p.lon); const lats = pts.map((p) => p.lat);
  const cx = (Math.min(...lons) + Math.max(...lons)) / 2; const cy = (Math.min(...lats) + Math.max(...lats)) / 2;
  const w = Math.max((Math.max(...lons) - Math.min(...lons)) * (1 + 2 * pad), minSpan);
  const h = Math.max((Math.max(...lats) - Math.min(...lats)) * (1 + 2 * pad), minSpan);
  return [[cx - w / 2, cy - h / 2], [cx + w / 2, cy + h / 2]];
}
// Whether a bounds box holds a point.
export const boxHolds = (b, lon, lat) => !!b && lon >= b[0][0] && lon <= b[1][0] && lat >= b[0][1] && lat <= b[1][1];

// The bounds that frame the points and the overlay names. wholeVN: the whole of Vietnam is in the frame besides the points.
// A single place gets at least 1.5° across, so it shows its province, not three countries.
export const VN_EXTENT = [[102.1, 8.2], [117.5, 23.4]];
export function boundsOf(points, { withOverlay = true, wholeVN = false } = {}) {
  if (wholeVN) {
    const inner = boundsOf(points, { withOverlay });
    const [a, b] = inner || VN_EXTENT;
    return [[Math.min(a[0], VN_EXTENT[0][0]), Math.min(a[1], VN_EXTENT[0][1])], [Math.max(b[0], VN_EXTENT[1][0]), Math.max(b[1], VN_EXTENT[1][1])]];
  }
  const pts = [...points.filter((p) => !p.overseas && p.lat != null).map((p) => [p.lon, p.lat]), ...(withOverlay ? OVERLAY_NAMES.map((o) => [o.lon, o.lat]) : [])];
  if (!pts.length) return null;
  const lons = pts.map((q) => q[0]); const lats = pts.map((q) => q[1]);
  const span = (lo, hi) => { const c = (lo + hi) / 2; const w = Math.max((hi - lo) / 2 + 0.1, 0.75); return [c - w, c + w]; };
  const [x0, x1] = span(Math.min(...lons), Math.max(...lons)); const [y0, y1] = span(Math.min(...lats), Math.max(...lats));
  return [[x0, y0], [x1, y1]];
}


// Creates the map in el and draws the year layer and the overlay labels once the style has loaded. Resolves with the map on
// 'load' (null without MapLibre, or when the print style cannot be had). opts: points, names (Hành trình's year labels), interactive,
// preserve (preserveDrawingBuffer, for the book's snapshot), fitOverlay, wholeVN, dark, radius, print (the
// black-and-white book style with the people counts), compact (the attribution collapsed to its ⓘ button), vietnamese (the base names in Vietnamese),
// padding (px), cooperative (two fingers to move), bounds (an explicit box),
export function createYearMap(el, opts = {}) {
  const ML = window.maplibregl;
  if (!ML) return Promise.resolve(null);
  const { points = [], interactive = true, preserve = false, fitOverlay = true, dark = false, names = false, radius = 5,
    print = false, wholeVN = false, compact = false, vietnamese = false, padding = 24, cooperative = false, overlay = true } = opts;
  const bounds = opts.bounds || boundsOf(points, { withOverlay: fitOverlay, wholeVN });
  const style = print ? fetch(styleUrl(false), { cache: 'force-cache' }).then((r) => r.json()).then(printStyle) : Promise.resolve(styleUrl(dark));
  return style.then((st) => new Promise((resolve) => {
    // the print map is drawn at two device pixels per CSS pixel, so the printed image is sharp
    const m = new ML.Map({ container: el, style: st, center: [106.25, 14.5], zoom: 5, attributionControl: { compact },
      interactive, preserveDrawingBuffer: preserve, cooperativeGestures: cooperative, ...(print ? { pixelRatio: 2 } : {}) });
    m.on('load', () => {
      if (compact) m.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); // collapsed: the ⓘ button opens it
      if (vietnamese) vietnameseNames(m);
      if (print) addCountLayer(m, groupNearby(points)); else addYearLayer(m, points, { names, radius });
      if (overlay) addOverlayLabels(m, { print });
      if (bounds) m.fitBounds(bounds, { padding, maxZoom: 9, duration: 0 });
      resolve(m);
    });
  })).catch(() => null);
}
