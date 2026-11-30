// Init script for the live book test: wraps MapLibre's Map so that, at the first idle of a map that keeps its drawing buffer
// (the book's map, before its snapshot), it records the rendered labels and their estimated boxes in window.__live.
(() => {
  let ml; const cur = window.maplibregl;
  Object.defineProperty(window, 'maplibregl', { configurable: true, get() { return ml; }, set(v) {
    ml = v;
    if (!v || !v.Map) return;
    const Orig = v.Map;
    v.Map = class extends Orig {
      constructor(o) {
        super(o);
        if (!o.preserveDrawingBuffer) return;
        this.once('idle', () => {
          try {
            const boxes = [];
            const size = (f) => { const lines = String(f.properties.lbl || f.properties.name).split('\n'); return { text: String(f.properties.lbl || f.properties.name), w: Math.max(...lines.map((l) => l.length)) * 6.6, h: lines.length * 14 }; };
            const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
            // the island names sit centred under their point (anchor top)
            for (const f of this.queryRenderedFeatures({ layers: ['ov-lbl'] })) {
              const { text, w, h } = size(f); const p = this.project(f.geometry.coordinates);
              boxes.push({ id: 'ov-lbl', text, x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y + 4, y1: p.y + 4 + h });
            }
            // the book's year labels: variable anchors (right, left, top, bottom; 0.7 em off the dot), the first free one, in
            // the order MapLibre places them; the labels already placed and the island names are the obstacles
            const variable = this.getLayoutProperty('yr-lbl', 'text-variable-anchor');
            const yrs = this.queryRenderedFeatures({ layers: ['yr-lbl'] });
            for (const f of yrs) {
              const { text, w, h } = size(f); const p = this.project(f.geometry.coordinates);
              const off = 12.4; // 0.7 em plus 4 px: the book's count labels (text-radial-offset 1.03 em at 12 px)
              const cands = !variable ? [{ x0: p.x - 8 - w, x1: p.x - 8, y0: p.y - h / 2, y1: p.y + h / 2 }] : [
                { x0: p.x + off, x1: p.x + off + w, y0: p.y - h / 2, y1: p.y + h / 2 },
                { x0: p.x - off - w, x1: p.x - off, y0: p.y - h / 2, y1: p.y + h / 2 },
                { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - off - h, y1: p.y - off },
                { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y + off, y1: p.y + off + h },
              ];
              const free = cands.find((c) => !boxes.some((b) => hit(b, c))) || cands[0];
              boxes.push({ id: 'yr-lbl', text, ...free });
            }
            (window.__liveAll ||= []).push({ boxes, zoom: this.getZoom(), cls: this.getContainer().className, base: this.queryRenderedFeatures({ layers: this.getStyle().layers.filter((l) => l['source-layer'] === 'place' && l.type === 'symbol').map((l) => l.id) }).map((f) => f.properties.name) });
          } catch (e) { window.__liveErr = String(e); }
        });
      }
    };
  } });
  window.maplibregl = cur;
})();
