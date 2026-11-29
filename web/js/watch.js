// Governance G1: watching a profile (the profile ⋯ menu: "Theo dõi hồ sơ" / "Bỏ theo dõi"). Signed-in viewers only. The ids
// watched in each family are read once when the profile opens (GET /api/watches), and kept up to date by setWatch.
const watched = new Map(); // family id -> Set of person ids

export const isWatched = (fam, id) => (watched.get(fam) || new Set()).has(id);

export async function loadWatches(fam) {
  try {
    const j = await (await fetch(`/api/watches?family=${encodeURIComponent(fam)}`, { cache: 'no-store' })).json();
    watched.set(fam, new Set(j.ids || []));
  } catch { /* offline: the menu keeps what it had */ }
  return watched.get(fam) || new Set();
}

export async function setWatch(fam, id, on) {
  const r = await fetch(`/api/persons/${encodeURIComponent(id)}/watch?family=${encodeURIComponent(fam)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không cập nhật được.');
  const s = new Set(watched.get(fam) || []); if (on) s.add(id); else s.delete(id); watched.set(fam, s);
  return on;
}
