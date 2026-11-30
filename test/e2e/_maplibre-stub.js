// A stand-in for MapLibre (the CDN is blocked in the test runs): every map keeps its options, sources and layers in
// window.__src / __vis, records itself in window.__maps, fires 'load' and 'idle' once, and gives a canvas snapshot.
'use strict';
const MAPLIBRE_STUB = `
window.__src = {}; window.__vis = {}; window.__layers = {}; window.__handlers = {}; window.__popups = []; window.__maps = [];
window.maplibregl = {
  Map: class {
    constructor(o) { this.zoom = o.zoom; this.opts = o; this.container = o.container; this.cls = (o.container && o.container.className) || ''; this.src = {}; window.__maps.push(this); }
    addControl() {} resize() {} remove() { this.removed = true; } flyTo() {} getZoom() { return this.zoom; }
    fitBounds(b) { this.bounds = b; }
    getSource(id) { return { setData(d) { window.__src[id] = d; } }; }
    addSource(id, o) { window.__src[id] = o.data; this.src[id] = o.data; }
    addLayer(l) { window.__vis[l.id] = (l.layout && l.layout.visibility) || 'visible'; window.__layers[l.id] = l; }
    on(ev, a, b) { if (ev === 'load') setTimeout(a, 0); else if (typeof b === 'function') window.__handlers[ev + ':' + a] = b; }
    once(ev, cb) { if (ev === 'idle') setTimeout(cb, 0); }
    getContainer() { return { querySelector: () => null }; }
    getCanvas() { return { style: {}, toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=' }; }
    addImage(id) { window.__images = window.__images || []; window.__images.push(id); }
    hasImage(id) { return (window.__images || []).includes(id); }
    getStyle() { return { layers: [{ id: 'place_city', type: 'symbol', layout: { 'text-field': ['get', 'name'] } }, { id: 'water', type: 'fill' }] }; }
    setLayoutProperty(id, k, v) { if (k === 'visibility') window.__vis[id] = v; else { window.__calls = window.__calls || []; window.__calls.push([id, k, v]); } }
  },
  NavigationControl: class {},
  Popup: class { setLngLat(ll) { this.ll = ll; return this; } setHTML(h) { window.__popups.push(h); return this; } addTo() { return this; } remove() {} },
};`;
module.exports = { MAPLIBRE_STUB };
