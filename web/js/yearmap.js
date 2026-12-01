// The map of Hành trình (the profile's Dòng đời tab): one dot per place, labelled with its year and faded by age
// (migration.js yearPoints). The base style is the app's own (the same tiles and attribution as the Bản đồ page). The
// dots are symbols (they draw above the base labels) and their year labels never hide. The sea and the two island groups
// of Vietnam are an overlay label layer, in Vietnamese. MapLibre is loaded on first use (maplibre-load.js).
// Only Hành trình uses this module: the app's #map page keeps its own code.
import { loadMapLibre } from './maplibre-load.js';

// The overlay names: Vietnamese, in the middle of each area (lat, lon). Fixed text, not a data file.
export const OVERLAY_NAMES = [
  { name: 'Quần đảo Hoàng Sa', lat: 16.5, lon: 112.0 },
  { name: 'Quần đảo Trường Sa', lat: 9.6, lon: 114.0 },
  { name: 'Biển Đông', lat: 13.2, lon: 112.4 },
];
const FONT = ['Noto Sans Regular'];
export const VN_EXTENT = [[102.1, 8.2], [117.5, 23.4]];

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

// The point features of the year layer: each dot faded by its age (op), labelled with its year. Overseas places are text.
export function yearFeatures(points, { radius = 5 } = {}) {
  return { type: 'FeatureCollection', features: points.filter((p) => !p.overseas && p.lat != null).map((p) => ({
    type: 'Feature', properties: { name: p.name, key: p.key, lbl: p.label, op: p.op, img: `yrdot-c${Math.round(p.op * 100)}-r${radius}` },
    geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) };
}
export function overlayFeatures() {
  return { type: 'FeatureCollection', features: OVERLAY_NAMES.map((o) => ({ type: 'Feature', properties: { name: o.name }, geometry: { type: 'Point', coordinates: [o.lon, o.lat] } })) };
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

// The year dots and their labels (labels allowed to overlap: ours always draw), above the base map's labels.
export function addYearLayer(m, points, { radius = 5 } = {}) {
  const data = yearFeatures(points, { radius });
  const fill = tokenColor('--c1', 'rgb(105, 41, 196)');
  for (const f of data.features) addDotImage(m, f.properties.img, fill, f.properties.op, radius);
  m.addSource('yr', { type: 'geojson', data });
  m.addLayer({ id: 'yr-dot', type: 'symbol', source: 'yr', layout: { 'icon-image': ['get', 'img'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': 2 } });
  m.addLayer({ id: 'yr-lbl', type: 'symbol', source: 'yr', layout: { 'text-field': ['get', 'lbl'], 'text-font': FONT, 'text-size': 12, 'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-allow-overlap': true, 'text-ignore-placement': true, 'symbol-sort-key': 3 } });
}

// The overlay names as a label layer on the map.
export function addOverlayLabels(m) {
  m.addSource('ov', { type: 'geojson', data: overlayFeatures() });
  m.addLayer({ id: 'ov-lbl', type: 'symbol', source: 'ov', layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 13, 'text-allow-overlap': false },
    paint: { 'text-color': tokenColor('--c-text', 'rgb(22, 22, 22)'), 'text-halo-color': tokenColor('--c-bg', 'rgb(255, 255, 255)'), 'text-halo-width': 1.5 } });
}

// Every symbol layer of the base style reads the Vietnamese name first (name:vi), then the name.
export function vietnameseNames(m) {
  const COALESCE = ['coalesce', ['get', 'name:vi'], ['get', 'name']];
  const ours = new Set(['yr-dot', 'yr-lbl', 'ov-lbl']);
  for (const l of m.getStyle()?.layers || []) {
    if (l.type !== 'symbol' || ours.has(l.id) || !l.layout || !('text-field' in l.layout)) continue;
    m.setLayoutProperty(l.id, 'text-field', COALESCE);
  }
}

// The box of the family's places (not overseas) with a margin of pad of the span on each side and at least minSpan across,
// so one place still shows its province. The whole of Vietnam's extent when no place is on the map.
export function placesBounds(points, { pad = 0.08, minSpan = 1 } = {}) {
  const pts = points.filter((p) => !p.overseas && p.lat != null);
  if (!pts.length) return VN_EXTENT;
  const lons = pts.map((p) => p.lon); const lats = pts.map((p) => p.lat);
  const cx = (Math.min(...lons) + Math.max(...lons)) / 2; const cy = (Math.min(...lats) + Math.max(...lats)) / 2;
  const w = Math.max((Math.max(...lons) - Math.min(...lons)) * (1 + 2 * pad), minSpan);
  const h = Math.max((Math.max(...lats) - Math.min(...lats)) * (1 + 2 * pad), minSpan);
  return [[cx - w / 2, cy - h / 2], [cx + w / 2, cy + h / 2]];
}

// Creates the map in el; resolves with it once its style has loaded and the year layer is drawn, or null without MapLibre.
// opts: points, dark, radius, padding (px), cooperative (two fingers to move), interactive.
export async function createYearMap(el, opts = {}) {
  const ML = await loadMapLibre();
  if (!ML) return null;
  const { points = [], dark = false, radius = 5, padding = 24, cooperative = false, interactive = true } = opts;
  return new Promise((resolve) => {
    const m = new ML.Map({ container: el, style: styleUrl(dark), center: [106.25, 14.5], zoom: 5, attributionControl: { compact: true },
      interactive, cooperativeGestures: cooperative });
    m.on('load', () => {
      m.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); // collapsed: the ⓘ button opens it
      vietnameseNames(m);
      addYearLayer(m, points, { radius });
      addOverlayLabels(m);
      m.fitBounds(placesBounds(points), { padding, maxZoom: 9, duration: 0 });
      resolve(m);
    });
  }).catch(() => null);
}
