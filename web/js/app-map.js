// Lazy chunk of app.js (loaded on first use, see CHUNKS in app.js). Moved as is; it reads the app's shared helpers
// and state from app.js (live bindings).
import * as S from './store.js';
import { nameOf, isLabelOnly } from './hidden.js';
import { rank, isDead, esc, genOf, inChi } from './model.js';
import { branchesOf } from './branches.js';
import { locate } from './geo.js';
import { emptyState, toolbar, addBtn, ltags, fpanel, setUntag, calmRow, tag, card } from './ui.js';
import { personItem } from './person-item.js';
import { loadMapLibre } from './maplibre-load.js';
import { $, M, chiName, famChipIf, famSelect, fold, isDark, main, multiFam, ph, render, route, yearsPlainOf } from './app.js';

// ---------- map (MapLibre + OpenFreeMap, like estate) ----------
// Search + filters (Chi, Đời, Còn sống / Đã mất) narrow the markers AND the list under the map.
export const MF = { q: '', qRaw: '', chi: '', gen: '', living: '', fam: '' };
// Family colours on the map (Carbon 60 hues, in scope order); a cluster takes the colour of its first person's family.
const FAM_PAL = ['#0f62fe', '#8a3ffc', '#198038', '#d02670', '#007d79', '#1192e8', '#da1e28', '#8a3800'];
const famIdx = (p) => Math.max(0, S.scopeFams().indexOf(p.fam || 'duong'));
// A cluster of one family takes its colour; a cluster with people of several families is neutral (fi -1, the match default).
const NEUTRAL = '#8d8d8d';
const groupFi = (g) => (g.people.every((p) => (p.fam || 'duong') === (g.people[0].fam || 'duong')) ? famIdx(g.people[0]) : -1);
const famColorExpr = () => ['match', ['get', 'fi'], ...S.scopeFams().flatMap((_, i) => [i, FAM_PAL[i % FAM_PAL.length]]), NEUTRAL];
export let MAPX = null; let mapG = []; export let mapSel = null; // MAPX = live maplibre map; mapG = clusters for the current filter
const mapPeople = () => {
  const q = fold(MF.q).trim();
  return M.everyone.filter((p) => (!q || fold(p.data.name + ' ' + (p.data.alias || '') + ' ' + (p.data.place || '')).includes(q))
    && (!MF.gen || String(genOf(M, p)) === MF.gen) && (!MF.living || (MF.living === 'dead') === isDead(p.data)) && inChi(M, p, MF.chi) && (!MF.fam || p.fam === MF.fam));
};
const mapGroups = (people) => {
  const groups = new Map();
  for (const p of people) { const l = locate(p.data); if (!l) continue; const k = l.lat + ',' + l.lon; if (!groups.has(k)) groups.set(k, { ...l, people: [] }); groups.get(k).people.push(p); }
  return [...groups.values()];
};
const fcOf = (groups) => ({ type: 'FeatureCollection', features: groups.map((g, i) => ({ type: 'Feature', id: i, properties: { n: g.people.length, prec: g.precision, i, fi: groupFi(g) }, geometry: { type: 'Point', coordinates: [g.lon, g.lat] } })) });
const mapRow = (p) => personItem({ rank: isLabelOnly(p.data) ? '' : rank(p.data), name: nameOf(p.data), sex: p.data.sex }, { href: ph(p, `person/${p.id}`), badge: famChipIf(p), sub: `${p.data.hidden_living && !genOf(M, p) ? '' : `Đời ${genOf(M, p) || '?'}`}${yearsPlainOf(p) ? ' · ' + esc(yearsPlainOf(p)) : ''}${p.data.place ? ' · ' + esc(p.data.place) : ''}` });
// Filter bar (toolbar + fpanel + active tags). Rebuilt when a filter changes; the search box itself is kept.
// Chi and Đời options from the people on the map's side (all of them, not only the filtered ones).
function mapOpts() {
  const branches = branchesOf(M);
  const gens = [...new Set(M.all.map((p) => genOf(M, p)).filter(Boolean))].sort((a, b) => a - b);
  return { branches, gens,
    chi: `<option value="">Mọi chi</option>${branches.map((b) => `<option value="${b.id}">Chi ${esc(chiName(b.data.name))}</option>`).join('')}`,
    gen: `<option value="">Mọi đời</option>${gens.map((g) => `<option>${g}</option>`).join('')}` };
}
// Same-route re-render (a sync brought new branches or generations): the two lists are refreshed in place, the map is kept.
export function mapFilterOpts() {
  const o = mapOpts(); const chi = $('#mchi'); const gen = $('#mgen');
  if (!chi || !gen) return;
  if (chi.dataset.h === o.chi && gen.dataset.h === o.gen) return;
  chi.dataset.h = o.chi; gen.dataset.h = o.gen;
  chi.innerHTML = o.chi; gen.innerHTML = o.gen;
  const keepChi = o.branches.some((b) => b.id === MF.chi), keepGen = o.gens.some((g) => String(g) === MF.gen);
  if (!keepChi || !keepGen) { if (!keepChi) MF.chi = ''; if (!keepGen) MF.gen = ''; mapTop(); return; } // a filter value that vanished: the bar is drawn again
  chi.value = MF.chi; gen.value = MF.gen;
}
function mapTop() {
  const { chi: chiOpts, gen: genOpts } = mapOpts();
  const LIV = { living: 'Đang sống', dead: 'Đã khuất' };
  const tags = [MF.fam && ['fam', 'Dòng họ: ' + S.familyLabel(MF.fam)], MF.chi && ['chi', 'Chi ' + (M.byId.get(MF.chi)?.data.name || '')], MF.gen && ['gen', 'Đời ' + MF.gen], MF.living && ['living', LIV[MF.living]]].filter(Boolean);
  $('#mtop').innerHTML = `${toolbar({ id: 'mq', ph: 'Tìm tên, tên khác, nơi sống', val: MF.qRaw, active: tags.length, quick: multiFam() ? famSelect('mfam', MF.fam) : '', add: addBtn('data-add="map"', 'Thêm người') })}${ltags(tags)}
    ${fpanel(`${multiFam() ? `<label>Dòng họ${famSelect('mfamp', MF.fam)}</label>` : ''}<label>Chi<select id="mchi">${chiOpts}</select></label>
      <label>Đời<select id="mgen">${genOpts}</select></label>
      <label>Tình trạng<select id="mliv"><option value="">Tất cả</option>${Object.entries(LIV).map(([v, l]) => `<option value="${v}" ${MF.living === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`)}`;
  const rebuild = () => { mapSel = null; mapTop(); paintMap(); };
  for (const id of ['#mfam', '#mfamp']) $(id)?.addEventListener('change', (e) => { MF.fam = e.target.value; rebuild(); });
  $('#mchi').onchange = (e) => { MF.chi = e.target.value; rebuild(); };
  $('#mgen').onchange = (e) => { MF.gen = e.target.value; rebuild(); };
  $('#mchi').value = MF.chi; $('#mgen').value = MF.gen; // option lists are drawn from the same source (mapFilterOpts)
  $('#mchi').dataset.h = chiOpts; $('#mgen').dataset.h = genOpts;
  $('#mliv').onchange = (e) => { MF.living = e.target.value; rebuild(); };
  setUntag((k) => { if (k === '*') Object.assign(MF, { chi: '', gen: '', living: '', fam: '' }); else MF[k] = ''; rebuild(); });
  mapWire();
}
function mapWire() {
  const inp = $('#mq');
  inp.oninput = (e) => { clearTimeout(mapWire.t); mapWire.t = setTimeout(() => { MF.qRaw = MF.q = e.target.value; mapSel = null; paintMap(); mapHits(); }, 200); };
  inp.onkeydown = (e) => { if (e.key === 'Enter') { const first = mapHitList()[0]; if (first) { e.preventDefault(); mapPick(first.id); } } };
}
// Type-ahead over every person (not only the filtered ones); picking one flies to its marker.
function mapHitList() { const q = fold(MF.qRaw).trim(); return q.length < 2 ? [] : M.all.filter((p) => fold(p.data.name + ' ' + (p.data.alias || '')).includes(q)).slice(0, 8); }
function mapHits() {
  const box = $('#mqhits'); if (!box) return;
  const hits = mapHitList();
  box.innerHTML = hits.length ? `${card(`${hits.map((p) => calmRow({ attrs: `data-pick="${p.id}"`, sex: p.data.sex, title: isLabelOnly(p.data) ? nameOf(p.data) : `${rank(p.data)} ${p.data.name}`, subtitle: locate(p.data) ? 'Đời ' + (p.data.gen || '?') + (p.data.place ? ' · ' + esc(p.data.place) : '') : 'Chưa có nơi sống', dense: true })).join('')}`, { cls: 'mhits' })}` : '';
}
function mapPick(id) {
  const p = M.byId.get(id); if (!p) return;
  Object.assign(MF, { chi: '', gen: '', living: '', q: p.data.name, qRaw: p.data.name }); mapSel = null;
  mapTop(); $('#mqhits').innerHTML = '';
  paintMap();
  const g = mapG.find((x) => x.people.includes(p));
  if (!g) { $('#mcount').textContent = `${p.data.name} chưa có nơi sống nên chưa có trên bản đồ.`; return; }
  mapSel = g.key; mapList();
  if (MAPX?.loaded) { MAPX.m.flyTo({ center: [g.lon, g.lat], zoom: Math.max(MAPX.m.getZoom(), 11), duration: 800 }); mapPopup(g); }
}
function mapPopup(g) {
  if (!MAPX?.m || !window.maplibregl) return;
  MAPX.popup?.remove();
  const more = g.people.length > 12 ? `<span class="sub">và ${g.people.length - 12} người nữa, xem danh sách bên dưới</span>` : '';
  MAPX.popup = new maplibregl.Popup({ maxWidth: '260px', offset: 12 }).setLngLat([g.lon, g.lat])
    .setHTML(`<b>${esc(g.key)}</b><ul class="mpop">${g.people.slice(0, 12).map((p) => `<li><a href="${ph(p, `person/${p.id}`)}">${isLabelOnly(p.data) ? esc(nameOf(p.data)) : `${esc(rank(p.data))} ${esc(p.data.name)}`}</a></li>`).join('')}</ul>${more}`).addTo(MAPX.m);
}
function mapList() { renderMapList(mapG, mapPeople()); }
function renderMapList(groups, people) {
  const box = $('#maplist'); if (!box) return;
  const g = mapSel && groups.find((x) => x.key === mapSel);
  if (g) { box.innerHTML = `<div class="row btw"><b>${esc(g.key)}</b><button type="button" class="btn ter sm" data-mall>Tất cả</button></div>` + g.people.map(mapRow).join(''); return; }
  mapSel = null;
  const placed = people.filter((p) => locate(p.data));
  box.innerHTML = placed.length ? `<span class="sub">${placed.length} người. Bấm một cụm trên bản đồ để xem riêng nơi đó.</span>` + placed.slice(0, 300).map(mapRow).join('') : '<span class="sub">Không có người nào khớp bộ lọc và có nơi sống.</span>';
}
// Markers, count line and list all follow the same filtered set.
export function paintMap() {
  const people = mapPeople();
  mapG = mapGroups(people);
  const placed = mapG.reduce((s, g) => s + g.people.length, 0);
  const c = $('#mcount'); if (c) c.textContent = `${people.length} người khớp · ${placed} có nơi sống trên bản đồ`;
  if (MAPX?.loaded) MAPX.m.getSource('pp')?.setData(fcOf(mapG));
  renderMapList(mapG, people);
}
function mapInit() {
  const m = new maplibregl.Map({ container: 'mapc', style: `https://tiles.openfreemap.org/styles/${isDark() ? 'dark' : 'positron'}`, center: [106.25, 11.15], zoom: 8.3, attributionControl: { compact: true } });
  MAPX = { m, loaded: false, popup: null, node: $('#mapc') };
  m.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  new ResizeObserver(() => m.resize()).observe($('#mapc'));
  m.on('load', () => {
    MAPX.loaded = true;
    m.resize();
    $('#mapc .maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); // start collapsed (i button)
    // keep every cluster in view, above the bottom sheet on phones (Huế / Mỹ / Úc are listed, not framed)
    const near = mapG.filter((g) => g.lat > 8 && g.lat < 13 && g.lon > 104 && g.lon < 108);
    if (near.length) {
      const lons = near.map((g) => g.lon), lats = near.map((g) => g.lat);
      const sheet = $('#maplist'); const cover = getComputedStyle(sheet).position === 'fixed' ? Math.max(0, $('#mapc').getBoundingClientRect().bottom - sheet.getBoundingClientRect().top) : 0;
      m.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: 30, left: 30, right: 50, bottom: 30 + cover }, maxZoom: 11, duration: 0 });
    }
    m.addSource('pp', { type: 'geojson', data: fcOf(mapG) });
    m.addLayer({ id: 'c', type: 'circle', source: 'pp', paint: { 'circle-color': multiFam() ? famColorExpr() : ['match', ['get', 'prec'], 'exact', '#0f62fe', 'approx', '#8a3ffc', '#8d8d8d'], 'circle-opacity': 0.85, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2, 'circle-radius': ['+', 9, ['*', 4, ['sqrt', ['get', 'n']]]] } });
    m.addLayer({ id: 'n', type: 'symbol', source: 'pp', layout: { 'text-field': ['to-string', ['get', 'n']], 'text-size': 12, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#fff' } });
    m.on('click', 'c', (e) => { const g = mapG[e.features[0].properties.i]; if (!g) return; mapSel = g.key; mapList(); mapPopup(g); });
    m.on('mouseenter', 'c', () => { m.getCanvas().style.cursor = 'pointer'; }); m.on('mouseleave', 'c', () => { m.getCanvas().style.cursor = ''; });
  });
}
export function map() {
  if (MAPX?.m) { try { MAPX.m.remove(); } catch {} }
  MAPX = null; mapG = []; mapSel = null;
  main.innerHTML = `<h1>Bản đồ nơi sống</h1><div id="mtop" class="stk"></div>
   <p class="sub lcount" id="mcount"></p><div id="mqhits"></div>
   <div class="mapw"><div id="mapc" class="mapc" role="region" aria-label="Bản đồ"></div>${card(``, { cls: 'mlist', attrs: `id="maplist"` })}</div>
   ${multiFam() ? `<div class="legend" aria-label="Màu theo dòng họ">${S.scopeFams().map((f, i) => tag(esc(S.familyName(f)), { kind: 'family', lead: `<i class="dot" style="background:${FAM_PAL[i % FAM_PAL.length]}"></i>` })).join('')}${tag('Nhiều dòng họ', { kind: 'family', lead: `<i class="dot" style="background:${NEUTRAL}"></i>` })}</div>`
     : '<div class="legend"><span class="dot" style="background:var(--c-accent)"></span>Đúng xã/ấp <span class="dot" style="background:var(--c1)"></span>Gần đúng <span class="dot" style="background:var(--c-border-strong)"></span>Chỉ tỉnh/nước</div>'}`;
  mapTop();
  $('#mqhits').onclick = (e) => { const b = e.target.closest('[data-pick]'); if (b) mapPick(b.dataset.pick); };
  $('#maplist').onclick = (e) => { if (e.target.closest('[data-mall]')) { mapSel = null; MAPX?.popup?.remove(); mapList(); } };
  if (!window.maplibregl) { // MapLibre did not load (offline before its first use): the list still works; it is tried again
    $('#mapc').innerHTML = emptyState('Bản đồ cần mạng để tải. Danh sách nơi sống vẫn xem được bên cạnh.'); paintMap();
    loadMapLibre().then((ml) => { if (ml && route().view === 'map') render(); });
    return;
  }
  mapInit();
  paintMap();
}
