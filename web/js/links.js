// "Same person" links between family trees (server: links-routes.js). All trees are equal: a link only says that a
// record here and a record in another tree are one person; nothing is copied. Links are fetched per family when a
// family page is drawn (one small request, cached for a minute) and are not part of the offline store: offline the
// profile simply shows no link line. Owner/admin of both trees -> accepted at once; otherwise pending for the other tree.
// A tree with no owner or admin: the link has a 30-day public notice on both profiles; members of either tree may object
// (the objection sheet below); with no objection it is accepted by the server when the notice ends. Copy: links-vi.js.
import { esc } from './model.js';
import { toast, sheet, section } from './ui.js';
import { personItem } from './person-item.js';
import { LINKS_VI as V } from './links-vi.js';
import { FED_LINKS_VI as FV } from './fed-links-vi.js';

const cache = new Map(); // family -> { at, items, byPerson: Map(personId -> link[]) }
const loading = new Map();
let onChange = () => {};
export const setOnChange = (fn) => { onChange = fn; };
const href = (fam, id) => `#${fam === 'duong' ? '' : '/' + fam + '/'}person/${encodeURIComponent(id)}`;

async function getJson(url, opts) {
  const r = await fetch(url, { cache: 'no-store', ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Không tải được liên kết.');
  return j;
}
// Load (or refresh after 60 s) the links of a family; calls onChange once when new data arrives.
function store(fam, items, { notify = true } = {}) {
  const byPerson = new Map();
  for (const l of items || []) { if (!byPerson.has(l.person)) byPerson.set(l.person, []); byPerson.get(l.person).push(l); }
  const before = JSON.stringify(cache.get(fam)?.items || []);
  cache.set(fam, { at: Date.now(), items: items || [], byPerson });
  if (notify && before !== JSON.stringify(items || [])) onChange();
}
export function ensure(fam, force = false) {
  if (!fam || fam === 'tat-ca') return;
  const c = cache.get(fam);
  if (!force && c && Date.now() - c.at < 60e3) return;
  if (loading.get(fam)) return;
  loading.set(fam, true);
  getJson('/api/links?family=' + encodeURIComponent(fam)).then((j) => store(fam, j.items))
    .catch(() => { cache.set(fam, { at: Date.now(), items: [], byPerson: new Map() }); }).finally(() => loading.delete(fam));
}
export const linksOf = (fam, personId) => cache.get(fam)?.byPerson.get(personId) || [];
// Ids of people in this family with an accepted link (tree node mark).
export const linkedIds = (fam) => new Set((cache.get(fam)?.items || []).filter((l) => l.status === 'accepted').map((l) => l.person));
// Tree context: the first accepted link of a root of this tree whose other side has (visible) parents in its tree.
export function upLinkOf(fam, rootIds) {
  return (cache.get(fam)?.items || []).find((l) => l.status === 'accepted' && rootIds.has(l.person) && (l.other_parents || []).length) || null;
}
// Accepted links of a person to a tree where that person has no parent (a root there): "↓ Cây X".
export const downLinksOf = (fam, personId) => linksOf(fam, personId).filter((l) => l.status === 'accepted' && l.other_has_parents === false);
export const treeHref = (fam, id) => `#${fam === 'duong' ? '' : '/' + fam + '/'}tree/@${encodeURIComponent(id)}`;
export const pendingIncoming = (fam) => (cache.get(fam)?.items || []).filter((l) => l.status === 'pending' && l.can_decide);

const dateVn = (iso) => new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
// The public notice of a pending link (stage notice, or objected): who proposed, the end of the notice, the objection button.
function noticeHtml(l) {
  const hidden = !!l.hidden;
  const key = l.incoming ? (hidden ? 'notice_in_hidden' : 'notice_in') : (hidden ? 'notice_out_hidden' : 'notice_out');
  const text = fill(V[key], { tree: l.other_label, name: l.other_name, date: l.notice_until ? dateVn(l.notice_until) : '' });
  const objected = l.stage === 'objected' ? `<p class="sub">${esc(V.objected)}</p>` : '';
  const mine = l.my_objection ? `<p class="sub">${esc(V.mine)}</p>` : '';
  const btn = l.objectable ? `<button type="button" class="btn ter sm" data-xl-object="${l.id}" data-fam="${esc(l.fam || '')}" data-name="${esc(l.other_name || l.other_label)}">${esc(V.btn_object)}</button>` : '';
  return `<div class="xlink pend xl-notice"><span class="xlink-i" aria-hidden="true">⇄</span><div><p>${esc(text)}</p>${objected}${mine}${btn}</div></div>`;
}

// Profile line(s) under the Quan hệ heading; clan: the "Xem cả họ X ›" link (clan.js), shown once a link is accepted.
export function linesHtml(fam, personId, { clan = '' } = {}) {
  const ls = linksOf(fam, personId);
  if (!ls.length) return '';
  return `<div class="xlinks">${ls.map((l) => {
    // F3: a person on another server (fed-links.js): the line names the host; the accepted one links to its profile there
    if (l.remote && l.status === 'accepted') return `<a class="xlink" href="${esc(l.other_uri)}"><span class="xlink-i" aria-hidden="true">⇄</span><span>${esc(fill(FV.line_accepted, { name: l.other_name, host: l.other_host }))}</span><span aria-hidden="true">›</span></a>`;
    if (l.remote && l.status === 'pending' && !l.incoming) return `<p class="xlink pend"><span class="xlink-i" aria-hidden="true">⇄</span><span>${esc(fill(FV.line_pending_out, { host: l.other_host }))}</span></p>`;
    if (l.remote && l.status === 'pending' && l.stage === 'manager') return `<p class="xlink pend"><span class="xlink-i" aria-hidden="true">⇄</span><span>${esc(fill(FV.line_pending_in, { host: l.other_host }))}${l.other_name ? ' · ' + esc(l.other_name) : ''}</span></p>`;
    if (l.status === 'accepted') return `<a class="xlink" href="${href(l.other_family, l.other_person)}"><span class="xlink-i" aria-hidden="true">⇄</span><span>Cũng có trong cây: <b>${esc(l.other_label)}</b>${l.other_name ? ' · ' + esc(l.other_name) : ''}${l.other_years ? ' · ' + esc(l.other_years) : ''}</span><span aria-hidden="true">›</span></a>`;
    if (l.stage === 'notice' || l.stage === 'objected' || l.stage === 'due') return noticeHtml({ ...l, fam });
    return `<p class="xlink pend"><span class="xlink-i" aria-hidden="true">⇄</span><span>${l.incoming ? `Cây <b>${esc(l.other_label)}</b> đề nghị liên kết${l.other_name ? ' với ' + esc(l.other_name) : ''}` : `Đang chờ cây <b>${esc(l.other_label)}</b> duyệt liên kết`}</span></p>`;
  }).join('')}${clan && ls.some((l) => l.status === 'accepted') ? clan : ''}</div>`;
}

// The objection sheet: a signed-in member of either tree gives a reason (20 to 500 characters). The link stays pending.
export function openObjectSheet({ id, fam, name, done }) {
  const d = sheet(`
    <h2>${esc(V.obj_title)}</h2>
    <p class="sub">${esc(V.obj_intro)}</p>
    <p class="sub">${esc(name || '')}</p>
    <label class="fld">${esc(V.obj_label)}<textarea name="reason" rows="4" maxlength="500"></textarea></label>
    <p class="sub" data-count></p>
    <p class="err"></p>
    <div class="row end"><button type="button" class="btn gh" data-cancel>${esc(V.obj_cancel)}</button><button class="btn">${esc(V.obj_send)}</button></div>
  `, async (fd) => {
    const reason = String(fd.get('reason') || '').trim();
    if (reason.length < 20) throw new Error(V.err_reason); // the sheet shows it in .err and stays open
    await getJson(`/api/links/${Number(id)}/object`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }) });
    toast(V.toast_objected);
    const j = await getJson('/api/links?family=' + encodeURIComponent(fam)).catch(() => null);
    if (j) store(fam, j.items);
    done?.();
  }, { cls: 'xlink-sheet' });
  const f = d.querySelector('form'); const count = d.querySelector('[data-count]'); const err = d.querySelector('.err');
  const ta = f.reason;
  const upd = () => { count.textContent = fill(V.obj_count, { n: ta.value.trim().length }); err.textContent = ''; };
  ta.addEventListener('input', upd); upd();
}
// Click on a notice's objection button (once, from the app's start).
let wired = false;
export function wire({ render = () => {} } = {}) {
  if (wired) return; wired = true;
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-xl-object]'); if (!b) return;
    openObjectSheet({ id: b.dataset.xlObject, fam: b.dataset.fam, name: b.dataset.name, done: () => { onChange(); render(); } });
  });
}

// Link sheet: pick the other family, search a person there, a reason, save.
// families: [{ id, label }] the viewer can read, excluding the current one.
export function openSheet({ fam, personId, personName, families, done }) {
  if (!families.length) { toast('Chưa có cây nào khác để liên kết. Theo dõi hoặc lập thêm một dòng họ trước.'); return; }
  // The shared sheet(): the submit below links; a failure shows in .err and the sheet stays open.
  const d = sheet(`
    <h2>Liên kết với người ở cây khác</h2>
    <p class="sub">${esc(personName)} ở cây này là cùng một người với ai ở cây khác? Liên kết không gộp và không chép dữ liệu; mỗi cây giữ dữ liệu của mình.</p>
    <label>Cây khác<select name="fam">${families.map((f) => `<option value="${esc(f.id)}">${esc(f.label)}</option>`).join('')}</select></label>
    <label>Tìm người<input name="q" type="search" autocomplete="off" placeholder="Gõ tên (ít nhất 2 chữ)"></label>
    <div class="xl-res calm-list" role="listbox" aria-label="Kết quả"></div>
    <input type="hidden" name="other">
    <label>Vì sao là cùng một người<input name="reason" maxlength="300" placeholder="Ví dụ: cùng tên, năm sinh, cha mẹ"></label>
    <p class="err" hidden></p>
    <div class="row end"><button type="button" class="btn gh" data-cancel>Huỷ</button><button class="btn" data-save disabled>Liên kết</button></div>
  `, async () => {
    err.hidden = true;
    const j = await getJson('/api/links', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ family: fam, person: personId, other_family: f.fam.value, other_person: f.other.value, reason: f.reason.value }) });
    toast(j.status === 'accepted' ? 'Đã liên kết.' : 'Đã gửi đề nghị liên kết. Cây kia sẽ duyệt.');
    ensure(fam, true); ensure(f.fam.value, true); done?.();
  }, { cls: 'xlink-sheet' });
  const f = d.querySelector('form'); const res = d.querySelector('.xl-res'); const err = d.querySelector('.err'); const save = d.querySelector('[data-save]');
  let t = 0;
  const search = async () => {
    const q = f.q.value.trim(); f.other.value = ''; save.disabled = true;
    if (q.length < 2) { res.innerHTML = ''; return; }
    try {
      const j = await getJson(`/api/links/search?family=${encodeURIComponent(f.fam.value)}&q=${encodeURIComponent(q)}`);
      res.innerHTML = j.items.map((p) => personItem({ name: p.name }, { attrs: `role="option" data-pick="${esc(p.id)}"`, tile: false, dense: true, sub: esc([p.years, p.gen ? 'Đời ' + p.gen : ''].filter(Boolean).join(' · ')) })).join('') || '<p class="sub">Không thấy ai khớp.</p>';
    } catch (e) { res.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
  f.q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(search, 250); });
  f.fam.addEventListener('change', search);
  res.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]'); if (!b) return;
    res.querySelectorAll('[data-pick]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    f.other.value = b.dataset.pick; save.disabled = false;
  });
}

// Review page rows: incoming pending links for families the viewer administers.
export function pendingHtml(fam) {
  const ls = pendingIncoming(fam);
  if (!ls.length) return '';
  return section('Liên kết chờ duyệt', `${ls.map((l) => `<div class="rv"><p>Cây <b>${esc(l.other_label)}</b> đề nghị: <a href="${href(fam, l.person)}">người này</a> là cùng một người với <b>${esc(l.other_name || '(riêng tư)')}</b>${l.reason ? ` · “${esc(l.reason)}”` : ''}</p><div class="row end"><button type="button" class="btn ter sm" data-xl="reject" data-id="${l.id}">Không nhận</button><button type="button" class="btn sm" data-xl="accept" data-id="${l.id}">Nhận</button></div></div>`).join('')}`, { variant: 'card', cls: 'xl-pend', level: 2 });
}
export function wirePending(root, fam) {
  root.querySelectorAll('[data-xl]').forEach((b) => { b.onclick = async () => {
    try { await getJson(`/api/links/${b.dataset.id}/${b.dataset.xl}`, { method: 'POST' }); toast(b.dataset.xl === 'accept' ? 'Đã nhận liên kết.' : 'Đã từ chối.'); ensure(fam, true); }
    catch (e) { toast(e.message); }
  }; });
}
