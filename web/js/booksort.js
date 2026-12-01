// Reorder by handle (Tùy chỉnh sách): one drag handle per row, at the start of the row. A pointer (mouse or touch) drags the
// row within its own group (rows carry data-group); the row lifts with the DS shadow and a line shows where it lands. A tap
// (or a click) on the handle opens a menu of moves: the single-pointer alternative (WCAG 2.2 2.5.7). The keyboard picks up
// with Space, moves with the arrow keys, drops with Space or Enter and cancels with Esc; aria-live announces each move.
// Pure DOM, no library. The caller re-renders on onMove(id, index) and restores focus.
import { openMenu } from '../vendor/reika-ds/js/menu-controller.js';

export function bindReorder(root, { rowSel = '.bset-row', handleSel = '.bset-handle', name = (id) => id, onMove, announce = () => {}, labels = {} }) {
  const L = { up: 'Lên trên', down: 'Xuống dưới', top: 'Lên đầu nhóm', bottom: 'Xuống cuối nhóm', menu: 'Sắp xếp', ...labels };
  let st = null; // the drag in progress: { row, id, group, from, to, mode: 'pointer' | 'key', startY, moved, pid }
  const groupRows = (group) => [...root.querySelectorAll(rowSel)].filter((r) => r.dataset.group === group);
  const indexIn = (row) => groupRows(row.dataset.group).indexOf(row);

  function lift(row, on) { row.classList.toggle('is-lift', on); if (!on) row.style.transform = ''; }
  function indicator(row, to) {
    root.querySelectorAll('.bset-drop').forEach((d) => d.remove());
    const others = groupRows(row.dataset.group).filter((r) => r !== row);
    const d = root.ownerDocument.createElement('div'); d.className = 'bset-drop'; d.setAttribute('aria-hidden', 'true');
    if (to < others.length) others[to].before(d); else if (others.length) others[others.length - 1].after(d);
  }
  function clearIndicator() { root.querySelectorAll('.bset-drop').forEach((d) => d.remove()); }
  function finish(commit) {
    if (!st) return;
    const { row, id, group, from, to } = st;
    lift(row, false); clearIndicator(); st = null;
    if (commit && to !== from) {
      const pos = to + 1;
      announce(`Đã chuyển ${name(id)} ${to < from ? 'lên' : 'xuống'} vị trí ${pos}`);
      onMove(id, to);
    } else if (!commit) announce('Đã hủy');
    void group;
  }
  // Target index inside the group, from the pointer's height against the other rows' middles.
  function targetAt(group, clientY, row) {
    const others = groupRows(group).filter((r) => r !== row);
    let k = 0; for (const r of others) { const b = r.getBoundingClientRect(); if (clientY > b.top + b.height / 2) k++; }
    return k;
  }

  root.addEventListener('pointerdown', (e) => {
    const h = e.target.closest(handleSel); if (!h || e.button > 0 || st) return;
    const row = h.closest(rowSel); const from = indexIn(row);
    st = { row, id: row.dataset.id, group: row.dataset.group, from, to: from, mode: 'pointer', startY: e.clientY, moved: false, pid: e.pointerId, h };
    try { h.setPointerCapture(e.pointerId); } catch {}
  });
  root.addEventListener('pointermove', (e) => {
    if (!st || st.mode !== 'pointer' || e.pointerId !== st.pid) return;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.abs(dy) < 6) return;
    if (!st.moved) { st.moved = true; lift(st.row, true); }
    st.row.style.transform = `translateY(${dy}px)`;
    st.to = targetAt(st.group, e.clientY, st.row); indicator(st.row, st.to);
  });
  const endPointer = (e, commit) => {
    if (!st || st.mode !== 'pointer' || e.pointerId !== st.pid) return;
    const s = st;
    if (!s.moved) { // a tap: the menu of moves
      st = null; openMenu(s.h, { title: L.menu, items: menuItems(s.row, s.from, s.group) });
      return;
    }
    finish(commit);
  };
  root.addEventListener('pointerup', (e) => endPointer(e, true));
  root.addEventListener('pointercancel', (e) => endPointer(e, false));

  function menuItems(row, from, group) {
    const n = groupRows(group).length; const id = row.dataset.id;
    const go = (to) => () => { if (to !== from && to >= 0 && to < n) { announce(`Đã chuyển ${name(id)} ${to < from ? 'lên' : 'xuống'} vị trí ${to + 1}`); onMove(id, to); } };
    return [{ label: L.up, onSelect: go(from - 1) }, { label: L.down, onSelect: go(from + 1) },
      { label: L.top, onSelect: go(0) }, { label: L.bottom, onSelect: go(n - 1) }];
  }

  // keyboard: Space picks up, arrows move, Space or Enter drops, Esc cancels
  root.addEventListener('keydown', (e) => {
    const h = e.target.closest(handleSel); if (!h) return;
    const row = h.closest(rowSel);
    if (!st) {
      if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        const from = indexIn(row);
        st = { row, id: row.dataset.id, group: row.dataset.group, from, to: from, mode: 'key', h };
        lift(row, true); indicator(row, from);
        announce(`Đang chuyển ${name(row.dataset.id)}, vị trí ${from + 1}. Mũi tên để di chuyển, Space để đặt, Esc để hủy.`);
      }
      return;
    }
    if (st.mode !== 'key') return;
    const n = groupRows(st.group).length;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      st.to = Math.min(n - 1, Math.max(0, st.to + (e.key === 'ArrowUp' ? -1 : 1)));
      indicator(st.row, st.to);
      announce(`${name(st.id)}: vị trí ${st.to + 1}`);
    } else if (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter') { e.preventDefault(); finish(true); keepFocus(h); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  // a click that follows a keyboard pick-up or drop is not a menu request
  root.addEventListener('click', (e) => { if (e.target.closest(handleSel) && st) e.preventDefault(); });
  function keepFocus(h) { h.focus(); }
}
