// The year view of places (the map's "Theo năm", Hành trình and the book's Bản đồ). Pure: no DOM, no network.
// Entries are { at: { lat, lon, key } | null, name, year, person } (the caller resolves a place with geo.js). A point is
// one place: its label is the earliest dated year there ('?' when undated), its opacity runs from the oldest year of the
// set (faint) to the latest (strong). The map is yearmap.js (the app's own map); overseas places are listed in text.

export const VN_BOX = { minLon: 102.0, maxLon: 117.0, minLat: 8.0, maxLat: 23.6 }; // east to 117°E: Hoàng Sa, Trường Sa fit
export const isOverseas = (p) => p.lon < VN_BOX.minLon || p.lon > VN_BOX.maxLon || p.lat < VN_BOX.minLat || p.lat > VN_BOX.maxLat;
export const OPACITY_MIN = 0.35; export const OPACITY_MAX = 1; // the oldest stays visible in print

// The year of a date: '1976-07-02', '1976', '02/07/1976' or 'khoảng 1950' -> 1976 / 1976 / 1976 / 1950; null when none.
export function yearOf(v) {
  const m = String(v ?? '').match(/(?:^|\D)(\d{4})(?!\d)/);
  return m ? Number(m[1]) : null;
}

// One point per place (by key): first = the earliest dated year there. label '?' when undated. op: the first year mapped
// linearly from the set's oldest (OPACITY_MIN) to its latest (OPACITY_MAX); a single year is fully strong.
export function yearPoints(entries) {
  const byKey = new Map();
  for (const e of entries) {
    if (!e.at) continue;
    if (!byKey.has(e.at.key)) byKey.set(e.at.key, { key: e.at.key, lat: e.at.lat, lon: e.at.lon, name: e.name || e.at.key, years: [], people: [] });
    const pt = byKey.get(e.at.key);
    if (e.year != null) pt.years.push(e.year);
    if (e.person && !pt.people.includes(e.person)) pt.people.push(e.person);
  }
  const points = [...byKey.values()].map((pt) => {
    const years = [...new Set(pt.years)].sort((a, b) => a - b);
    return { ...pt, years, first: years.length ? years[0] : null };
  });
  const dated = points.map((p) => p.first).filter((v) => v != null);
  const lo = dated.length ? Math.min(...dated) : 0; const hi = dated.length ? Math.max(...dated) : 0;
  for (const p of points) {
    p.label = p.first == null ? '?' : String(p.first);
    p.op = p.first == null ? OPACITY_MIN : hi > lo ? OPACITY_MIN + ((OPACITY_MAX - OPACITY_MIN) * (p.first - lo)) / (hi - lo) : OPACITY_MAX;
    p.overseas = isOverseas(p);
  }
  return points;
}

// "Ngoài nước: Mỹ (1990), Pháp (1975)": the overseas places with their labels, oldest first; '' when none.
export function overseasText(points) {
  const os = points.filter((p) => p.overseas).sort((a, b) => (a.first ?? 9999) - (b.first ?? 9999));
  return os.length ? `Ngoài nước: ${os.map((p) => `${p.name} (${p.label})`).join(', ')}` : '';
}
