// Tùy chỉnh sách, client side: the viewer's book preset (a signed-in account on the server, a guest on this device), the
// autosave (one PUT per burst of changes, ~500 ms after the last), the file check for import and the export file. The
// preset has the book config shape (server/book-extras.js); the server validates every write and every import file.
const DEBOUNCE_MS = 500;
const LS_KEY = (fam) => 'gp-book-preset:' + fam;
export const PC_MAX = 8000; // the same cap as the server reads (?pc=)

// Guest preset on this device. Every access is guarded: private windows and blocked storage give nothing, and nothing breaks.
export function guestPreset(fam) {
  try { const raw = localStorage.getItem(LS_KEY(fam)); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function guestWrite(fam, cfg) {
  try { localStorage.setItem(LS_KEY(fam), JSON.stringify(cfg)); return true; } catch { return false; }
}
// base64url of the JSON (UTF-8), for the ?pc= query of a guest. '' when it is too long to send (the family default then).
export function encodePc(cfg) {
  if (!cfg) return '';
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(cfg));
    let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
    const out = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return out.length <= PC_MAX ? out : '';
  } catch { return ''; }
}
// The query part for a guest preset (the outline and the page's GET both read it).
export function pcParam(fam, signed) {
  if (signed) return '';
  const pc = encodePc(guestPreset(fam));
  return pc ? '&pc=' + encodeURIComponent(pc) : '';
}

// GET the page data: { preset, family_default, effective, signed, canDefault, slug }.
export async function loadPresetPage(fam) {
  const pc = encodePc(guestPreset(fam));
  const r = await fetch(`/api/families/${encodeURIComponent(fam)}/book/preset${pc ? '?pc=' + encodeURIComponent(pc) : ''}`, { cache: 'no-store' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'HTTP ' + r.status);
  return r.json();
}

// Validate a file's parsed content on the server (the same parseBookConfig as the family default). Throws with the reason.
export async function checkConfig(body) {
  const r = await fetch('/api/book/config/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Tệp không hợp lệ.');
  return j; // { config, warnings }
}

// Autosave. saver.set(cfg) queues the newest preset; one write goes ~500 ms after the last change. status(state, msg) is
// called with 'saving' | 'saved' | 'error'. Signed-in accounts PUT to the server; guests write this device.
export function createSaver(fam, signed, status = () => {}) {
  let timer = null; let pending = null; let inFlight = Promise.resolve();
  const write = async (cfg) => {
    if (!signed) { if (!guestWrite(fam, cfg)) throw new Error('Trình duyệt không cho lưu trên máy này.'); return; }
    const r = await fetch(`/api/families/${encodeURIComponent(fam)}/book/preset`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cfg) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'HTTP ' + r.status);
  };
  const run = () => {
    timer = null; const cfg = pending; pending = null; if (!cfg) return;
    status('saving');
    inFlight = inFlight.then(() => write(cfg)).then(() => { if (!pending) status('saved'); }, (e) => status('error', e.message));
  };
  return {
    set(cfg) { pending = cfg; clearTimeout(timer); timer = setTimeout(run, DEBOUNCE_MS); status('saving'); },
    // the last write (for tests and for a reload right after a change)
    flush() { if (timer) { clearTimeout(timer); run(); } return inFlight; },
  };
}

// The export file: { schema, version, ...config } with no personal data (the config carries only book settings).
export function exportFile(cfg) {
  const { schema, version, ...rest } = cfg || {}; // the envelope always leads
  return JSON.stringify({ schema: 'giapha.book-config', version: 1, ...rest }, null, 2);
}
export const exportName = (slugOrId) => `sach-${String(slugOrId || 'dong-ho').replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 40) || 'dong-ho'}-tuy-chinh.json`;
