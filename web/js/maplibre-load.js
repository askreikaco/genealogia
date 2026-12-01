// MapLibre (vendored: web/vendor/maplibre/, pinned in scripts/maplibre.pin.json) is loaded only when a map is about to
// be drawn, not at boot. The stylesheet goes before the app's own stylesheets (where index.html used to link it), so
// app.css still overrides it. Resolves with window.maplibregl, or null when the script cannot load (offline, first use).
const BASE = '/vendor/maplibre/';
let pending = null;
export function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (pending) return pending;
  pending = new Promise((resolve) => {
    if (!document.querySelector(`link[href="${BASE}maplibre-gl.css"]`)) {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = `${BASE}maplibre-gl.css`;
      document.head.insertBefore(css, document.head.querySelector('link[rel="stylesheet"]'));
    }
    const s = document.createElement('script'); s.src = `${BASE}maplibre-gl.js`;
    s.onload = () => resolve(window.maplibregl || null);
    s.onerror = () => { pending = null; s.remove(); resolve(null); }; // a later map open tries again
    document.head.append(s);
  });
  return pending;
}
