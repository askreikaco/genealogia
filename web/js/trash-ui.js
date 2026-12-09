// Thùng rác page (Thêm › Thùng rác), the person delete flow (impact, reason, approval) and the badges.
// Server: server/trash.js. Every destructive control here comes from danger.js (guard test).
import { esc } from './model.js';
import { handleStepUp } from './store.js';
import { toast, fmtTime, tag, emptyState, popMenu, calmAct, cic } from './ui.js';
import { dangerButton, dangerZone, dangerLabel, dangerItem, confirmDanger, undoToast, restoreTrash } from './danger.js';

const q = (fam) => `family=${encodeURIComponent(fam)}`;
export async function api(method, url, body) {
  const r = await fetch(url, { method, cache: 'no-store', headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (await handleStepUp(r)) return new Promise(() => {}); // step-up (store.js): the page is leaving
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Chưa làm được: ' + r.status);
  return j;
}

// Person delete: impact first, a reason, the typed name; big deletes become a request (second owner/admin or 24 h).
export async function askDeletePerson({ p, fam, onDone }) {
  let im = null;
  try { im = await api('GET', `/api/persons/${encodeURIComponent(p.id)}/impact?${q(fam)}`); } catch { /* offline: no preview */ }
  const name = p.data.name;
  const lose = im ? `Ảnh hưởng: ${im.descendants} con cháu, ${im.relations} quan hệ, ${im.events} sự kiện. Người này bị ẩn khỏi cây; quan hệ và sự kiện không bị xóa theo.` : 'Người này bị ẩn khỏi cây; quan hệ không bị xóa theo.';
  const need = !im?.needsApproval ? '' : im.approvers ? ' Vì ảnh hưởng lớn, cần một Chủ họ hoặc Người quản lý khác duyệt.' : ` Vì ảnh hưởng lớn và dòng họ chỉ có một người quản lý, việc xóa chạy sau ${im.delay_hours} giờ (hủy được trong Thùng rác).`;
  const title = dangerLabel(`Xóa ${name}?`); const ok = im?.needsApproval ? 'Gửi yêu cầu xóa' : dangerLabel('Xóa người này');
  confirmDanger({ title, lose: lose + need, restore: im ? `Có thể khôi phục từ Thùng rác trong ${im.trash_days} ngày.` : 'Có thể khôi phục từ Thùng rác.', confirm: ok, typeName: name, reason: 'Lý do xóa (bắt buộc, ghi vào lịch sử)', onConfirm: async ({ reason }) => {
    const j = await api('POST', `/api/persons/${encodeURIComponent(p.id)}/delete?${q(fam)}`, { reason });
    await onDone?.();
    if (j.pending) toast(j.needs === 'approval' ? 'Đã gửi yêu cầu xóa. Chờ một Chủ họ hoặc Người quản lý khác duyệt.' : 'Đã hẹn xóa sau 24 giờ. Hủy được trong Thùng rác.');
    else undoToast(`Đã xóa ${name} · trong Thùng rác`, async () => { await restoreTrash(fam, j.trash_id); await onDone?.(); });
  } });
}

const ST = { items: null, err: '' };
const when = (x) => (x ? fmtTime(x) : '');
const ghost = (label, attrs) => `<button type="button" class="btn gh sm" ${attrs}>${esc(label)}</button>`;
// One row: the name and kind, a muted line (who · when · reason), then the row's own actions: the ghost or danger
// button that matters most, and the ⋯ menu for the rest (purge and archive are never beside Khôi phục).
function rowHtml(t, d) {
  const inline = []; const pending = t.state === 'pending';
  if (pending) {
    if (d.can_archive && !t.mine) inline.push(ghost('Từ chối', `data-tr-act="reject" data-tr-id="${t.id}"`), dangerButton('Duyệt xóa', `data-tr-act="approve" data-tr-id="${t.id}"`, { size: 'sm' }));
  } else if (t.state === 'trash' || d.can_archive) inline.push(ghost('Khôi phục', `data-tr-act="restore" data-tr-id="${t.id}"`));
  const who = pending ? t.requested_by : t.deleted_by;
  const at = pending ? t.requested_at : t.deleted_at;
  const extra = pending ? (t.due_at ? `tự chạy lúc ${when(t.due_at)}` : 'chờ duyệt') : (t.days_left != null ? `còn ${t.days_left} ngày` : '');
  const sub = [who, when(at), t.reason, extra].filter(Boolean).map((x) => esc(x)).join(' · ');
  const im = t.impact ? `<span class="calm-s">Ảnh hưởng: ${t.impact.descendants} con cháu, ${t.impact.relations} quan hệ, ${t.impact.events} sự kiện</span>` : '';
  const more = menuKinds(t, d).length ? calmAct({ icon: cic('more', 20), label: `Thao tác khác cho ${t.label}`, attrs: `data-tr-more="${t.id}"` }) : '';
  return `<div class="calm-row tr-row" data-tr="${t.id}"><div class="calm tr-main"><span class="calm-t"><b class="calm-n">${esc(t.label)}${' '}${tag(esc(t.kind_vi), { sm: true })}</b><span class="calm-s">${sub}</span>${im}</span></div>`
    + `<div class="tr-acts">${inline.join('')}${more}</div></div>`;
}
// The ⋯ entries of one row, by kind (the page builds the items; the row only needs to know there are some).
const KIND_MENU = { cancel: ['Hủy yêu cầu', false], archive: [dangerLabel('Dọn'), true], purge: [dangerLabel('Xóa vĩnh viễn ngay'), true] };
const menuKinds = (t, d) => (t.state === 'pending' ? (t.mine || d.can_archive ? ['cancel'] : [])
  : [...(t.state === 'trash' && d.can_archive ? ['archive'] : []), ...(d.can_purge ? ['purge'] : [])]);

export function trashPage(main, { fam, isAdmin }) {
  const paint = () => {
    const d = ST.d;
    if (!d) { main.innerHTML = `<h1>Thùng rác</h1>${ST.err ? `<p class="err">${esc(ST.err)}</p>` : '<p class="sub">Đang tải…</p>'}`; return; }
    const by = (s) => d.items.filter((t) => t.state === s);
    const sec = (key, title, list, note = '') => (list.length || key === 'trash'
      ? `<section class="mg" data-tr-sec="${key}"><h2 class="mg-h">${esc(title)} · ${list.length}</h2>${note ? `<p class="sub">${esc(note)}</p>` : ''}`
        + (list.length ? `<div class="mg-g tr-list">${list.map((t) => rowHtml(t, d)).join('')}</div>` : `<div class="tr-empty">${emptyState('Thùng rác trống.')}</div>`) + '</section>'
      : '');
    main.innerHTML = `<h1>Thùng rác</h1><p class="sub">Khôi phục trong ${d.days.trash} ngày; sau đó chuyển vào lưu trữ.</p>`
      + sec('pending', 'Chờ duyệt xóa', by('pending'), 'Người có con cháu hoặc nhiều quan hệ: việc xóa cần một Chủ họ hoặc Người quản lý khác duyệt.')
      + sec('trash', 'Đã xóa', by('trash'))
      + (d.can_archive ? sec('archive', 'Lưu trữ', by('archive'), 'Chỉ Chủ họ, Người quản lý thấy và khôi phục.') : '')
      + (d.can_archive && by('trash').length ? dangerZone([dangerButton('Dọn thùng rác', 'data-tr-act="archive-all"')], { note: 'Chuyển mọi mục trong Thùng rác vào lưu trữ.' }) : '');
  };
  const load = async () => {
    try { ST.d = await api('GET', `/api/trash?${q(fam)}`); ST.err = ''; } catch (e) { ST.d = null; ST.err = e.message; }
    paint(); api('POST', `/api/trash/seen?${q(fam)}`, {}).catch(() => {});
  };
  const find = (id) => ST.d?.items.find((x) => String(x.id) === String(id));
  const go = async (t, path, msg, body = {}) => { await api('POST', `/api/trash/${encodeURIComponent(t.id)}/${path}?${q(fam)}`, body); toast(msg); await load(); };
  const run = (fn) => fn().catch((x) => toast(x.message));
  // one action for a row (from a button or the ⋯ menu); archive-all has no row
  const handle = (kind, t) => {
    if (kind === 'restore') return run(() => go(t, 'restore', `Đã khôi phục ${t.label}`));
    if (kind === 'reject') return run(() => go(t, 'reject', 'Đã từ chối yêu cầu xóa'));
    if (kind === 'cancel') return run(() => go(t, 'cancel', 'Đã hủy yêu cầu xóa'));
    if (kind === 'approve') return confirmDanger({ title: dangerLabel(`Xóa ${t.label}?`), lose: `Lý do của ${t.requested_by}: ${t.reason}`, restore: `Có thể khôi phục từ Thùng rác trong ${ST.d.days.trash} ngày.`, confirm: dangerLabel('Duyệt xóa'), onConfirm: () => run(() => go(t, 'approve', `Đã chuyển ${t.label} vào Thùng rác`)) });
    if (kind === 'archive-all') return confirmDanger({ title: 'Dọn thùng rác?', lose: 'Mọi mục trong Thùng rác chuyển vào lưu trữ; chỉ Chủ họ, Người quản lý khôi phục được.', restore: 'Chủ họ, Người quản lý khôi phục được.', confirm: 'Dọn thùng rác', onConfirm: () => run(() => api('POST', `/api/trash/all/archive?${q(fam)}`, {}).then(() => toast('Đã dọn thùng rác')).then(load)) });
    if (kind === 'archive') return confirmDanger({ title: `Chuyển “${t.label}” vào lưu trữ?`, lose: 'Mục này rời Thùng rác; chỉ Chủ họ, Người quản lý khôi phục được.', restore: 'Chủ họ, Người quản lý khôi phục được.', confirm: 'Chuyển vào lưu trữ', onConfirm: () => run(() => go(t, 'archive', 'Đã chuyển vào lưu trữ')) });
    if (kind === 'purge') return confirmDanger({ title: dangerLabel(`Xóa vĩnh viễn “${t.label}”?`), lose: 'Dữ liệu của mục này bị xóa hẳn. Lịch sử sửa vẫn ghi lại việc xóa.', confirm: 'Xóa vĩnh viễn', typeName: t.label, onConfirm: () => run(() => go(t, 'purge', 'Đã xóa vĩnh viễn', { confirm: t.label })) });
  };
  const menuFor = (t, d) => menuKinds(t, d).map((k) => {
    const [label, danger] = KIND_MENU[k]; const fn = () => handle(k, t);
    return danger ? dangerItem(label, fn) : [label, fn];
  });
  ST.d = null; paint(); load();
  // the page's one click handler: main is re-painted, so the handler is set on the element, not added per paint
  main.onclick = (e) => {
    const a = e.target.closest('[data-tr-act]');
    if (a) { const kind = a.dataset.trAct; return handle(kind, kind === 'archive-all' ? null : find(a.dataset.trId)); }
    const m = e.target.closest('[data-tr-more]');
    if (m) { const t = find(m.dataset.trMore); if (t) popMenu(m, menuFor(t, ST.d)); }
  };
  void isAdmin;
}

// Badges: Thêm › Thùng rác (pending requests + unread notices); a notice on the review page when requests wait.
export async function decorate(view, main, { fam, hf }) {
  let c = null; try { c = await api('GET', `/api/trash/count?${q(fam)}`); } catch { return; }
  const n = (c.pending || 0) + (c.unread || 0);
  if (view === 'more') { const s = main.querySelector('[data-trash-badge]'); if (s && n) s.innerHTML = ` <b class="badge">${n}</b>`; }
  if (view === 'review' && c.pending && !main.querySelector('.tr-note')) {
    main.insertAdjacentHTML('afterbegin', `<div class="ntc tr-note" role="note"><b>${c.pending} yêu cầu xóa người chờ duyệt</b><a class="btn ter sm" href="${hf('thung-rac')}">Mở Thùng rác</a></div>`);
  }
}
