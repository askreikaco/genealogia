// Relationship UI: profile section "Quan hệ", add sheet (3 steps), edit sheet with remove, pedigree with collapse.
// Data: store.relOf(family) (server rows for this viewer) + relgraph.js (pure rules). Icons are plain line icons (no Hán).
import * as S from './store.js';
import { esc, rank, years, isDead } from './model.js';
import { index, siblingsOf, descendantLevels, ancestorLevels, paternalLine, coupleNotes, PC_LABEL, CP_LABEL, PC_KINDS, CP_KINDS } from './relgraph.js';
import { kinPath, lineDesc, term as kinTerm, resolveRegion, KIN_REGION_KEY } from './kin/index.js';
import { calmRow, calmAct, popMenu, cic, surnameTile, surnameOf, ghostRow, toolbar, ltags, fpanel, addBtn, setUntag, section, sheet as openDialog, KEEP } from './ui.js';
import { personItem, spouseRow, spouseList } from './person-item.js';
import { nameOf, isLabelOnly } from './hidden.js';
import { tx } from './booktext.js';
import { relPrefill, nextOrder } from './prefill.js';
import { gopYNote, joinHrefOf, isMemberRole } from './plus.js';
import { dangerButton, dangerZone, dangerItem, dangerLabel, confirmDanger, undoToast, restoreTrash } from './danger.js';
import { moreFold } from './ui.js';
import { FORMS_VI } from './forms-vi.js';
import { GOV_VI as GOVV } from './gov-vi.js'; // G1: Lý do / nguồn
import { ensurePledge, pledgedFlag, retryOn428 } from './pledge.js';

const cache = new WeakMap();
// The partners of a person (ids, in order) as the viewer sees them.
const partnersOf = (M, id) => (relsOf(M).ix.partnersOf.get(id) || []).map((x) => x.other);
// Combined rows of every family on screen (ids are global person ids; each row keeps its family).
export function relsOf(M) {
  if (cache.has(M)) return cache.get(M);
  const fams = [...new Set(M.all.map((p) => p.fam || 'duong'))];
  const pc = []; const cp = []; let source = 'table';
  for (const f of fams) { const r = S.relOf(f); if (r.source !== 'table') source = 'legacy'; pc.push(...r.parent_child); cp.push(...r.couple); }
  const v = { source, pc, cp, ix: index(pc, cp), editable: source === 'table' };
  cache.set(M, v); return v;
}
const fold = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
const sexOf = (M) => (id) => M.byId.get(id)?.data.sex || '';
// Kinship labels: sex and birth year of each person; region = the user's 'Cách gọi' choice (standard unless set to Miền Nam).
export const kinOpts = (M) => ({ sex: sexOf(M), year: (x) => Number(M.byId.get(x)?.data.born) || null });
export const kinRegion = () => {
  let pref = 'chuan';
  try { pref = localStorage.getItem(KIN_REGION_KEY) || 'chuan'; } catch { /* private window: standard */ }
  return resolveRegion(pref);
};
const gTitle = (g, region) => kinTerm(lineDesc(0, g), { locale: 'vi', region });
const pname = (M, id) => M.byId.get(id)?.data.name || '(chưa có tên)';
const privacyLabel = tx('privateLabel', 'vi'); // the label a hidden living person shows (hidden.js nameOf)
const roleTo = (sex) => (sex === 'f' ? 'Mẹ' : sex === 'm' ? 'Cha' : 'Cha/Mẹ');
const spouseWord = (sex) => (sex === 'f' ? 'Vợ' : sex === 'm' ? 'Chồng' : 'Bạn đời');
const rowKey = (r) => `${r.fam || 'duong'}|${r.id}|${r.parent_id ? 'pc' : 'cp'}`;
const keyMap = new Map();
const canEdit = (fam) => S.can(S.roleIn(fam), 'edit');

const ICON = {
  parent: '<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2"/><path d="M17 11v6M14 14h6"/>',
  spouse: '<circle cx="8" cy="12" r="5"/><circle cx="16" cy="12" r="5"/>',
  child: '<circle cx="12" cy="7" r="3"/><path d="M6 20v-2a6 6 0 0 1 12 0v2"/>',
  sibling: '<circle cx="7" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><path d="M2 20v-1a5 5 0 0 1 10 0v1M12 20v-1a5 5 0 0 1 10 0v1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const relIcon = (k) => `<svg class="ic rel-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON[k] || ''}</svg>`;

function rowsFor(M, id) {
  const { ix } = relsOf(M); const sx = sexOf(M);
  const parents = (ix.parentsOf.get(id) || []).map((r) => ({ r, other: r.parent_id }));
  const partners = (ix.partnersOf.get(id) || []).map((x) => ({ r: x.row, other: x.other, order: x.order }));
  const kids = (ix.childrenOf.get(id) || []).map((r) => {
    const others = (ix.parentsOf.get(r.child_id) || []).filter((o) => o.parent_id !== id);
    return { r, other: r.child_id, mother: others[0] ? others[0].parent_id : null };
  });
  return { parents, partners, kids, sibs: siblingsOf(ix, id, sx), ix };
}

// Quan hệ toolbar (the shared list toolbar: search · Bộ lọc · "+"). Search and filters cover the two generations each way
// (Ông bà to Cháu); deeper people are on the tree. The state is kept while the profile shows one person.
const RLV = [['ob', 'Ông bà'], ['cm', 'Cha mẹ'], ['vc', 'Vợ/chồng'], ['ace', 'Anh chị em'], ['con', 'Con'], ['chau', 'Cháu']];
const RLV_TYPE = { cm: 'parent', vc: 'spouse', ace: 'sibling', con: 'child' }; // a level filter picks what "+" adds
const RF = { id: '', q: '', lv: '', liv: '', sex: '', br: '' };
let RLAST = null; // { M, p, ctx } of the section on screen: search and filters repaint it in place
const rfActive = () => [RF.lv, RF.liv, RF.sex, RF.br].filter(Boolean).length;
function relUntag(k) {
  if (k === '*') Object.assign(RF, { lv: '', liv: '', sex: '', br: '' }); else if (k in RF) RF[k] = '';
  document.querySelectorAll('[data-relf]').forEach((s) => { s.value = RF[s.dataset.relf] || ''; });
  relPaint(true);
}
function relPaint(withBar) {
  if (!RLAST) return;
  const b = document.getElementById('relbody'); if (b) b.innerHTML = relBody(RLAST.M, RLAST.p, RLAST.ctx);
  const t = withBar && document.getElementById('reltb'); if (t) t.innerHTML = relToolbar(RLAST.M, RLAST.p);
}
// "+": the level filter (or a chosen branch) decides what is added and to whom; the search text goes to the add sheet.
function addStart(id) {
  if (RF.br && (!RF.lv || RF.lv === 'chau')) return { anchor: RF.br, type: 'child', q: RF.q };
  return { anchor: id, type: RLV_TYPE[RF.lv] || null, q: RF.q };
}
function relToolbar(M, p) {
  const add = relsOf(M).editable ? addBtn(`data-rel-add="${esc(p.id)}"`, 'Thêm quan hệ') : '';
  return toolbar({ id: 'relq', ph: 'Tìm trong quan hệ', val: RF.q, active: rfActive(), add: add });
}
function relSheet(M, p) {
  const sel = (k, label, opts) => `<label>${label}<select data-relf="${k}"><option value="">Tất cả</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${RF[k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  const lv = descendantLevels(relsOf(M).ix, p.id);
  const brs = [...new Set((lv[1] || []).map((x) => x.parent))].map((x) => [x, pname(M, x)]);
  return fpanel(sel('lv', 'Mức', RLV) + sel('liv', 'Tình trạng', [['song', 'Đang sống'], ['mat', 'Đã khuất']]) + sel('sex', 'Giới tính', [['m', 'Nam'], ['f', 'Nữ']])
    + (brs.length ? sel('br', 'Nhánh (con của …)', brs) : ''));
}

// Profile section, one calm list (mockup quanhe-390). Editors: the whole row opens the edit sheet. Others: the whole row
// opens the person. Groups: grandparents (Ông bà), parents, spouses, siblings (computed), children, grandchildren; then one
// tree link for each deeper side (Xem con cháu / Xem tổ tiên trên cây), shown only when that side has people beyond.
export function relSection(M, p, ctx = {}) {
  if (RF.id !== p.id) Object.assign(RF, { id: p.id, q: '', lv: '', liv: '', sex: '', br: '' });
  RLAST = { M, p, ctx };
  setUntag(relUntag);
  const note = relsOf(M).source !== 'table' ? '<p class="sub">Quan hệ của dòng họ này còn ở dạng cũ nên chưa sửa được ở đây.</p>' : '';
  return section('Quan hệ', `${ctx.links || ''}${note}
    <div id="reltb" class="stk">${relToolbar(M, p)}</div>${relSheet(M, p)}<div id="relbody">${relBody(M, p, ctx)}</div>`, { variant: 'card', label: 'Quan hệ', cls: 'relsec sec-card', level: 2 });
}
function relBody(M, p, ctx) {
  const id = p.id; const { parents, partners, kids, sibs, ix } = rowsFor(M, id);
  const rel = relsOf(M); const editable = !!ctx.editable && rel.editable;
  const href = (x) => (ctx.personHref ? ctx.personHref(x) : '#');
  // a relation row: editors edit it in place, others open the person
  const relRow = (rw, otherId, sub) => {
    const name = pname(M, otherId); const k = rowKey(rw); keyMap.set(k, rw);
    // the row opens the person's profile for everyone; editors get ⋯ beside it (Sửa quan hệ, Xem trên cây, Xóa quan hệ)
    const action = editable ? calmAct({ icon: cic('more', 20), label: `Tùy chọn cho ${name}`, attrs: `data-rel-more="${esc(k)}" data-other="${esc(otherId)}"` }) : '';
    return calmRow({ href: href(otherId), tile: surnameTile(name), title: name, subtitle: sub, action, sex: M.byId.get(otherId)?.data.sex });
  };
  const group = (title, rows) => rows ? `<h3 class="relgrp">${title}</h3><div class="relrows">${rows}</div>` : '';
  const lv = descendantLevels(ix, id);
  // the child of this person each descendant comes through (the Nhánh filter)
  const br = new Map(); for (const x of lv[1] || []) br.set(x.id, x.parent);
  for (const l of lv.slice(2)) for (const x of l) br.set(x.id, br.get(x.parent));
  const q = fold(RF.q).trim(); const filtering = !!(q || rfActive());
  const keep = (x, level) => {
    const d = M.byId.get(x)?.data || {};
    return (!RF.lv || RF.lv === level) && (!RF.liv || (RF.liv === 'mat') === isDead(d)) && (!RF.sex || d.sex === RF.sex)
      && (!RF.br || br.get(x) === RF.br) && (!q || fold(pname(M, x)).includes(q));
  };
  const pRows = parents.filter((x) => keep(x.other, 'cm')).map(({ r, other }) => relRow(r, other, `${esc(roleTo(M.byId.get(other)?.data.sex))} · ${esc(PC_LABEL[r.kind] || r.kind)}`)).join('');
  const cRows = partners.filter((x) => keep(x.other, 'vc')).map(({ r, other, order }) => {
    const sx = M.byId.get(other)?.data.sex;
    const word = spouseWord(sx) + (order && (partners.length > 1) ? ' thứ ' + order : '');
    const notes = coupleNotes(ix, id, other, (x) => pname(M, x));
    const sub = `${esc(word)} · ${esc(CP_LABEL[r.kind] || r.kind)}${r.start_year ? ' ' + r.start_year : ''}${r.end_year ? '–' + r.end_year : ''}${r.private ? ' · riêng tư' : ''}`;
    return relRow(r, other, sub + notes.map((n) => `<span class="sub relnote">${esc(n)}</span>`).join(''));
  }).join('');
  const sRows = sibs.filter((s) => keep(s.id, 'ace')).map((s) => calmRow({ href: href(s.id), tile: surnameTile(pname(M, s.id)), sex: M.byId.get(s.id)?.data.sex, title: pname(M, s.id), subtitle: `tự tính · ${s.shared === 'cha mẹ' ? 'cùng cha mẹ' : 'cùng ' + esc(s.shared)}` })).join('');
  // each child's row says how many grandchildren come through them (the whole Cháu level, by parent)
  const cháuOf = new Map(); for (const x of lv[1] || []) cháuOf.set(x.parent, (cháuOf.get(x.parent) || 0) + 1);
  const kidsF = kids.filter((x) => keep(x.other, 'con'));
  // Family setting show_children_in_law (default on): each child's spouse is listed right after the child, under Con, in the
  // same row. Display only: no parent-child link is written for an in-law. Ex-spouses (ly_hon) are left out.
  const showIL = S.familyMeta(p.fam || 'duong')?.show_children_in_law !== false;
  const inLawLabel = (child, spouse) => {
    const c = M.byId.get(child)?.data.sex; const s = M.byId.get(spouse)?.data.sex;
    return c === 'm' && s === 'f' ? 'Con dâu' : c === 'f' && s === 'm' ? 'Con rể' : 'Con dâu/rể';
  };
  let inLawN = 0;
  const kRows = kids.map(({ r, other }) => {
    const own = keep(other, 'con') ? relRow(r, other, `Con · ${esc(PC_LABEL[r.kind] || r.kind)}${r.birth_order ? ' · Thứ ' + r.birth_order : ''}${r.private ? ' · riêng tư' : ''}${cháuOf.get(other) ? ' · ' + cháuOf.get(other) + ' cháu' : ''}`) : '';
    const inLaws = showIL ? (ix.partnersOf.get(other) || []).filter((x) => x.other !== id && x.row.kind !== 'ly_hon' && keep(x.other, 'con')) : [];
    inLawN += inLaws.length;
    // no ⋯ on an in-law row: its relation to this person is not a row here; the row opens the person as the others do
    return own + inLaws.map((x) => calmRow({ href: href(x.other), tile: surnameTile(pname(M, x.other)), title: pname(M, x.other), subtitle: inLawLabel(other, x.other), sex: M.byId.get(x.other)?.data.sex })).join('');
  }).join('');
  const region = kinRegion();
  const descRow = (x, g) => { const d = { ...lineDesc(0, g, sexOf(M)(x.id)), kind: x.row?.kind === 'nuoi' ? 'adopted' : 'blood' }; return calmRow({ href: href(x.id), tile: surnameTile(pname(M, x.id)), sex: M.byId.get(x.id)?.data.sex, title: pname(M, x.id), subtitle: `${esc(kinTerm(d, { locale: 'vi', region }))} · con của ${esc(pname(M, x.parent))}` }); };
  const cháu = (lv[1] || []).filter((x) => keep(x.id, 'chau'));
  const cháuRows = cháu.map((x) => descRow(x, 2)).join('');
  // grandparents: the parents of each parent, one row per person (up to 4, in order of first appearance). A person who is a
  // grandparent on both sides (pedigree collapse) is one row with both labels ("Ông nội · Ông ngoại"): each side is read on
  // its own index (the other parent's link left out), so the label says which side the person is on.
  const anc = ancestorLevels(ix, id);
  const kin = kinOpts(M);
  const obPeople = new Map();
  for (const { other: p } of parents) {
    const side = index(ix.pc.filter((r) => !(r.child_id === id && r.parent_id !== p)), ix.cp);
    for (const r of side.parentsOf.get(p) || []) {
      const gp = r.parent_id; if (gp === id) continue;
      if (!obPeople.has(gp)) obPeople.set(gp, []);
      const label = kinTerm(kinPath(side, id, gp, kin), { locale: 'vi', region });
      if (label && !obPeople.get(gp).includes(label)) obPeople.get(gp).push(label);
    }
  }
  const obRows = [...obPeople].slice(0, 4).filter(([x]) => keep(x, 'ob')).map(([x, labels]) => calmRow({ href: href(x), tile: surnameTile(pname(M, x)), sex: M.byId.get(x)?.data.sex, title: pname(M, x), subtitle: esc(labels.join(' · ')) })).join('');
  // deeper than Cháu: one tree link, when great-grandchildren exist (lv[2]); above grandparents likewise (anc[2])
  const downN = lv.length > 2 ? lv.length - 2 : 0; const upN = anc.length > 2 ? anc.length - 2 : 0;
  const treeLink = (to, title) => `<div class="relrows">${calmRow({ href: to, title })}</div>`;
  const counted = (t, n) => `${t} · ${n} người`;
  const lvName = Object.fromEntries(RLV); const brName = RF.br ? pname(M, RF.br) : '';
  const tags = [RF.lv && ['lv', lvName[RF.lv]], RF.liv && ['liv', RF.liv === 'mat' ? 'Đã khuất' : 'Đang sống'], RF.sex && ['sex', RF.sex === 'f' ? 'Nữ' : 'Nam'], RF.br && ['br', 'Nhánh ' + brName]].filter(Boolean);
  const body = group('Ông bà', obRows) + group('Cha mẹ', pRows) + group('Vợ/chồng', cRows) + group('Anh chị em (tự tính)', sRows) + group(inLawN ? `${gTitle(1, region)} · ${kidsF.length} người · Dâu/rể · ${inLawN} người` : counted(gTitle(1, region), kidsF.length), kRows) +
    group(counted(gTitle(2, region), cháu.length), cháuRows) + (downN ? treeLink(ctx.treeHref || '#', `Xem con cháu trên cây · ${downN} đời`) : '');
  // a search that found no one: say so, and point at "+" (only when this viewer has the "+")
  const none = q && rel.editable ? `Không thấy “${esc(RF.q.trim())}”. Bấm + để thêm người này.` : filtering ? 'Không có ai khớp.' : 'Chưa ghi quan hệ nào.';
  return `${ltags(tags)}${body || `<p class="sub rel-empty">${none}</p>`}${upN ? treeLink(ctx.treeOf ? ctx.treeOf(id) : '#', `Xem tổ tiên trên cây · ${upN} đời`) : ''}`;
}

// Tổ tiên (profile Thông tin tab, a card after Quan hệ): a lineage list from the person back up to the root of the tree
// (owner 2026-11-30). Rows, top to bottom: the person (highlighted, not a link); the 3 nearest generations of the direct
// father line (cha, ông, cụ), each a link to its profile; "Hiện N đời giữa" / "Ẩn N đời giữa" (collapsed) for the middle
// generations; "Cây này" and the root (the oldest person of the line); then the clan cards (ctx.clanHtml: the nation, then
// the clan, as the Cây tab draws them). Each card is the Cây list's row (personItem variant 'tree': gender stripe, rank · name,
// the spouse row "Vợ …" under it). One indent per generation below the person. A private person shows the privacy label, a
// gray stripe and a gray year bar. No father on record: no card. If nothing would be hidden there is no toggle.
// ctx: personHref(id), subOf(person) (the second line, html), clanHtml (html of the clan cards, top first).
export function pedigreeHtml(M, id, ctx = {}) {
  const { ix } = relsOf(M);
  const line = paternalLine(ix, id, (x) => M.byId.get(x)?.data.sex || '');
  if (!line.length) return '';
  const near = line.slice(0, Math.min(3, line.length - 1)); // the root is never a nearest row
  const middle = line.slice(near.length, line.length - 1);
  const rootId = line[line.length - 1];
  const dataOf = (x) => M.byId.get(x)?.data || {};
  // a private person: no name (the label), no sex (no colour, no rank), a gray bar where the years are
  const priv = (x) => !!dataOf(x).hidden_living;
  const surOf = (x) => { const n = nameOf(dataOf(x)); return n ? surnameOf(n) : privacyLabel; };
  const row = (x, depth, self = false) => {
    const d = dataOf(x); const hid = priv(x); const p = M.byId.get(x);
    const sub = hid ? `${esc('Đời ' + (d.gen || '?'))} <span class="lin-bar" aria-hidden="true"></span>` : (ctx.subOf ? ctx.subOf(p) : '');
    const card = personItem({ rank: hid || isLabelOnly(d) ? '' : rank(d), name: d.name, sex: hid ? '' : d.sex, hidden_living: d.hidden_living }, { variant: 'tree', depth, href: self ? '' : ctx.personHref ? ctx.personHref(x) : '#', on: self, sub });
    const sp = spouseList(M, p);
    const spouses = sp.list.map((s) => spouseRow({ name: s.name, note: s.note, n: s.n, multi: sp.multi, id: s.id, href: s.id && ctx.personHref ? ctx.personHref(s.id) : '#', sex: hid ? '' : d.sex, depth })).join('');
    return `<li>${card}${spouses}</li>`;
  };
  // depth: the person is the deepest row, each older generation one step to the left, the root at 0 (the clan column)
  const N = middle.length; const depthOf = (k) => line.length - 1 - k; // k: the index in the line (0 = cha)
  const mid = N ? `<li class="lin-fold">${ghostRow({ closed: `Hiện ${N} đời giữa`, openLabel: `Ẩn ${N} đời giữa`, lead: cic('more', 16), body: `<ul class="lin">${middle.map((x, j) => row(x, depthOf(near.length + j))).join('')}</ul>` })}</li>` : '';
  const tag = '<li class="lin-tag"><div class="tgen tlk tl-dot" style="--d:0"><span>Cây này</span></div></li>';
  const clan = ctx.clanHtml ? `<li class="lin-clan">${ctx.clanHtml}</li>` : '';
  const items = [row(id, line.length, true), ...near.map((x, k) => row(x, depthOf(k))), mid, tag, row(rootId, 0), clan];
  return section('Tổ tiên', `<ul class="lin">${items.join('')}</ul>`, { variant: 'card', label: 'Tổ tiên', cls: 'relsec sec-card', level: 2 });
}

// ---------- sheets ----------
// The relation sheet is the shared sheet() (no submit: the body's own buttons act), with the rel-sheet look.
let current = null;
export function openSheet(html) {
  const d = openDialog(`<div class="rel-body">${html}</div>`, () => KEEP, { cls: 'rel-sheet' });
  d.addEventListener('close', () => { d.remove(); if (current === d) current = null; });
  current = d;
  return d;
}
const closeSheet = () => { current?.close(); };
const err = (d, msg) => { const e = d.querySelector('.err') || d.querySelector('.rel-body').appendChild(Object.assign(document.createElement('p'), { className: 'err' })); e.textContent = msg; };

async function postRel(family, body) {
  const r = await fetch('/api/relations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
async function postSuggest(family, personId, rel, name, reason) {
  const r = await retryOn428(() => fetch('/api/suggest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family, person_id: personId, changes: { _rel: rel }, by_name: name || '', reason, pledged: pledgedFlag() }) }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  if (j.id && j.receipt) S.addReceipt(j.id, j.receipt);
  return j;
}
const opId = () => 'rel-' + crypto.randomUUID();
const yearIn = (s) => { const n = parseInt(s, 10); return n >= 1 && n <= 3000 ? n : null; };

// Set by app.js: opens the unified person form (goForm) with a prefill and an afterSave callback.
let goNewPerson = null;
export function setNewPersonHandler(fn) { goNewPerson = fn; }

// A family whose relations live in the relation table (the server refuses parent / spouse fields on a person there).
export const relTable = (fam) => S.relOf(fam).source === 'table';
// Row ⋯ "Thêm con / anh chị em / cha mẹ / vợ chồng" in such a family: the person form with what is known (generation,
// family name of the line, sex for a spouse, `extra` such as the order), then the relation sheet at its last step for the
// new person; the relation sets the parent. Same path as Quan hệ "+" → Tạo người mới.
export function addNewRelated(M, anchorId, type, extra = {}) {
  const anchor = M.byId.get(anchorId); if (!anchor || !goNewPerson) return false;
  const label = { parent: 'Cha / Mẹ', spouse: 'Vợ / Chồng', child: 'Con', sibling: 'Anh chị em' }[type];
  const line = (anchor.data.spouse_of && M.byId.get(anchor.data.spouse_of)?.data) || anchor.data;
  const prefill = { ...relPrefill(type, { anchor: { ...anchor.data, gen: anchor.data.gen || line.gen }, line }), ...extra };
  goNewPerson({ kind: 'them', prefill, title: `${label} của ${anchor.data.name}`,
    afterSave: (newId) => openAdd(M, anchorId, { type, pick: newId, pickName: S.get(newId)?.data.name || '', fresh: true }) });
  return true;
}

// Add sheet: step 1 type, step 2 person (search, duplicate hint, or the person form), step 3 details.
// preset: { type, pick, pickName, fresh } when the person was just created in the form (starts at step 3).
// start: { type, q } from the Quan hệ toolbar (a level filter picks the kind: starts at step 2 with the search text).
function openAdd(M, anchorId, preset = null, start = null) {
  const st = { step: preset ? 3 : start?.type ? 2 : 1, type: preset?.type || start?.type || null, q: start?.q || '', pick: preset?.pick || null, pickName: preset?.pickName || '', fresh: !!preset?.fresh, newp: null, kind: null };
  const anchor = M.byId.get(anchorId);
  const types = [
    ['parent', 'Cha / Mẹ', 'Thêm bố hoặc mẹ'], ['spouse', 'Vợ / Chồng', 'Thêm bạn đời'],
    ['child', 'Con', 'Ruột, nuôi hoặc kế'], ['sibling', 'Anh chị em', 'Cùng cha hoặc mẹ'],
  ];
  const head = (t) => `<div class="rel-head"><div><h2>${esc(t)}</h2><p class="sub">Bước ${st.step} / 3 · ${esc(rank(anchor.data))} ${esc(anchor.data.name)}</p></div><button class="ib" type="button" data-x aria-label="Đóng">${relIcon('close')}</button></div>`;
  const cands = () => {
    const q = fold(st.q).trim(); if (q.length < 2) return [];
    return M.all.filter((p) => p.id !== anchorId && fold(p.data.name + ' ' + (p.data.alias || '')).includes(q)).slice(0, 8);
  };
  const dup = () => { const q = fold(st.q).trim(); return q.length >= 2 ? M.all.find((p) => p.id !== anchorId && fold(p.data.name) === q) : null; };
  const draw = (d) => {
    const b = d.querySelector('.rel-body');
    if (st.step === 1) {
      b.innerHTML = head('Thêm quan hệ') + `<div class="rel-types">${types.map(([k, t, s]) => `<button class="rel-type" type="button" data-type="${k}">${relIcon(k)}<b>${esc(t)}</b><span class="sub">${esc(s)}</span></button>`).join('')}</div>
        <p class="sub">Cháu: thêm con cho con của người này.</p><button class="btn ter wide" type="button" data-x>Huỷ</button>`;
    } else if (st.step === 2) {
      const list = cands();
      const d0 = dup();
      b.innerHTML = head(types.find((t) => t[0] === st.type)[1]) + `
        <label class="fld">Tìm người<input id="rel-q" value="${esc(st.q)}" autocomplete="off" placeholder="Nhập tên"></label>
        ${d0 ? `<div class="rel-dup"><b>Có thể là cùng một người: ${esc(d0.data.name)}${d0.data.born ? ' (' + esc(d0.data.born) + ')' : ''}</b><button class="btn ter sm" type="button" data-pick="${esc(d0.id)}">Dùng người này ›</button></div>` : ''}
        ${list.length ? `<p class="sub">Kết quả (${list.length})</p>` + list.map((p) => calmRow({ attrs: `data-pick="${esc(p.id)}"`, sex: p.data.sex, title: `${rank(p.data)} ${p.data.name}`, subtitle: esc([p.data.gen ? 'Đời ' + p.data.gen : '', years(p.data)].filter(Boolean).join(' · ')), dense: true })).join('') : ''}
        ${S.isEditor() ? `<div class="relrows">${calmRow({ attrs: 'data-newp', title: 'Không thấy — tạo người mới', subtitle: 'Nhập tên, giới tính, năm sinh và mất; quan hệ được ghi sau khi lưu' })}</div>` : '<p class="sub">Người mới: gửi góp ý trước (nút Sửa), thành viên dòng họ sẽ duyệt.</p>'}
        <div class="rel-foot"><button class="btn ter" type="button" data-back>Quay lại</button>${st.pick ? '<button class="btn" type="button" data-next>Tiếp</button>' : ''}</div>`;
      const qi = b.querySelector('#rel-q'); qi?.addEventListener('input', (e) => { st.q = e.target.value; draw(d); requestAnimationFrame(() => { const x = d.querySelector('#rel-q'); x?.focus(); x?.setSelectionRange(x.value.length, x.value.length); }); });
    } else {
      const other = st.pick ? M.byId.get(st.pick) : null;
      const isCp = st.type === 'spouse';
      const kinds = isCp ? CP_KINDS : PC_KINDS;
      if (!st.kind) st.kind = isCp ? 'cuoi' : 'ruot';
      const who = st.pick ? (other?.data.name || st.pickName) : '';
      b.innerHTML = head('Chi tiết') + `<p><b>${esc(who)}</b> · ${esc(types.find((t) => t[0] === st.type)[1])}</p>
        <div class="seg" role="radiogroup" aria-label="Loại">${kinds.map((k) => `<button type="button" role="radio" aria-checked="${st.kind === k}" data-kind="${k}" class="${st.kind === k ? 'on' : ''}">${esc(isCp ? CP_LABEL[k] : PC_LABEL[k])}</button>`).join('')}</div>
        ${st.type === 'spouse' ? `<div class="row"><label class="fld">Năm bắt đầu<input id="ys" inputmode="numeric" value=""></label><label class="fld">Năm kết thúc<input id="ye" inputmode="numeric" value=""></label><label class="fld">Thứ tự<input id="ord" inputmode="numeric" placeholder="1, 2…"></label></div>` : ''}
        ${st.type === 'child' ? `<label class="fld">Thứ tự tính (con thứ mấy)<input id="ord" inputmode="numeric" placeholder="để trống nếu chưa rõ" value="${nextOrder(rowsFor(M, anchorId).kids.map((k) => k.r.birth_order))}"></label>` : ''}
        ${st.type === 'child' && partnersOf(M, anchorId).length ? `<label class="fld">Cha/mẹ còn lại<select id="otherp"><option value="">Không ghi</option>${partnersOf(M, anchorId).map((x, i) => `<option value="${esc(x)}"${i === 0 ? ' selected' : ''}>${esc(pname(M, x))}</option>`).join('')}</select></label>` : ''}
        <label class="rel-tog"><input id="priv" type="checkbox"> Riêng tư (chỉ thành viên thấy)</label>
        ${moreFold(FORMS_VI.more, `<label class="fld">${esc(GOVV.reason_label)}<input id="why" maxlength="200" autocomplete="off" placeholder="${esc(GOVV.reason_ph)}"></label>`, false, { disc: true })}
        ${isMemberRole(S.roleIn(anchor.fam || 'duong')) ? '' : gopYNote(joinHrefOf(anchor.fam || 'duong'))}
        ${S.signedIn() ? '' : '<label class="fld">Tên của bạn (để người quản lý biết)<input id="byn" autocomplete="name"></label>'}
        <div class="rel-foot"><button class="btn ter" type="button" data-back>Quay lại</button><button class="btn" type="button" data-save>Lưu quan hệ</button></div>`;
      b.querySelectorAll('[data-kind]').forEach((x) => x.addEventListener('click', () => { st.kind = x.dataset.kind; draw(d); }));
    }
  };
  const d = openSheet('');
  draw(d);
  d.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.matches('[data-x]')) return closeSheet();
    if (t.dataset.type) { st.type = t.dataset.type; st.step = 2; st.q = ''; st.pick = null; st.newp = null; return draw(d); }
    if (t.matches('[data-back]')) { st.step = Math.max(1, st.step - 1); st.kind = null; return draw(d); }
    if (t.dataset.pick) { st.pick = t.dataset.pick; st.newp = null; return draw(d); }
    if (t.matches('[data-newp]')) {
      if (!goNewPerson) return err(d, 'Không mở được biểu mẫu người mới.');
      const type = st.type; const label = types.find((x) => x[0] === type)[1];
      // what is known: generation, sex, the family name of the line (or the search text when it found no one)
      const line = (anchor.data.spouse_of && M.byId.get(anchor.data.spouse_of)?.data) || anchor.data;
      // no legacy parent here: the relation saved after the form sets it (the server refuses parent edits on a person)
      const prefill = relPrefill(type, { anchor: { ...anchor.data, gen: anchor.data.gen || line.gen }, line, q: st.q, qMatched: cands().length > 0 });
      closeSheet();
      return goNewPerson({ kind: 'them', prefill, title: `${label} của ${anchor.data.name}`,
        afterSave: (newId) => openAdd(M, anchorId, { type, pick: newId, pickName: S.get(newId)?.data.name || '', fresh: true }) });
    }
    if (t.matches('[data-next]')) { st.step = 3; st.kind = null; return draw(d); }
    if (t.matches('[data-save]')) {
      try { if (!(await ensurePledge())) return; await saveAdd(M, anchorId, st, d); } catch (x) { err(d, x.message); }
    }
  });
  return d;
}

// Add: creates the new person first (editors, through /api/ops) when needed, then the relation.
async function saveAdd(M, anchorId, st, d) {
  const fam = M.byId.get(anchorId)?.fam || 'duong';
  const yr = (sel) => yearIn(d.querySelector(sel)?.value);
  const priv = !!d.querySelector('#priv')?.checked;
  const ordV = parseInt(d.querySelector('#ord')?.value, 10); const ord = ordV > 0 ? ordV : null;
  const pid = st.pick;
  if (!pid) throw new Error('Chọn người trước.');
  if (st.fresh) await S.sync(); // the person was just saved in the form: it must reach the server before the relation names it
  const why = (d.querySelector('#why')?.value || '').trim(); // G1: the reason of the relation
  const base = { op_id: opId(), person_id: anchorId, private: priv, reason: why };
  const direct = canEdit(fam);
  const body = [];
  if (st.type === 'parent') body.push({ ...base, action: 'add', kind: 'parent_child', parent_id: pid, child_id: anchorId, pc_kind: st.kind, birth_order: null });
  else if (st.type === 'child') {
    const other = d.querySelector('#otherp')?.value || '';
    // the other parent's link first: it is the child's first recorded parent when two are given
    if (other) body.push({ ...base, op_id: opId(), action: 'add', kind: 'parent_child', parent_id: other, child_id: pid, pc_kind: st.kind, birth_order: ord });
    body.push({ ...base, action: 'add', kind: 'parent_child', parent_id: anchorId, child_id: pid, pc_kind: st.kind, birth_order: ord });
  }
  else if (st.type === 'spouse') body.push({ ...base, action: 'add', kind: 'couple', a_id: anchorId, b_id: pid, cp_kind: st.kind, order_a: ord, start_year: yr('#ys'), end_year: yr('#ye'), order_b: null });
  else if (st.type === 'sibling') {
    const parents = relsOf(M).ix.parentsOf.get(anchorId) || [];
    if (!parents.length) throw new Error('Cần ghi cha hoặc mẹ của người này trước, để biết anh chị em cùng cha mẹ.');
    for (const r of parents) body.push({ ...base, op_id: opId(), action: 'add', kind: 'parent_child', parent_id: r.parent_id, child_id: pid, pc_kind: r.kind, birth_order: null });
  }
  if (direct) {
    let info = [];
    for (const b of body) info = info.concat((await postRel(fam, b)).info || []);
    await S.sync();
    return showDone(d, info);
  }
  const by = d.querySelector('#byn')?.value.trim();
  for (const b of body) await postSuggest(fam, anchorId, relPayload(b), by, why);
  return showDone(d, [`Đã gửi ${body.length} góp ý. Thành viên dòng họ sẽ duyệt.`]);
}
// The relation part of a suggestion (no op ids, no person hint).
function relPayload(b) { const { action, kind, parent_id, child_id, a_id, b_id, pc_kind, cp_kind, birth_order, order_a, order_b, start_year, end_year, private: pv } = b; return { action, kind, parent_id, child_id, a_id, b_id, pc_kind, cp_kind, birth_order, order_a, order_b, start_year, end_year, private: pv }; }
function showDone(d, notes) {
  d.querySelector('.rel-body').innerHTML = `<div class="rel-head"><div><h2>Đã lưu</h2></div></div>${notes.map((n) => `<p class="sub relnote">${esc(n)}</p>`).join('')}<button class="btn wide" type="button" data-x>Xong</button>`;
}

// Edit sheet: kind, years, order, privacy; remove (with confirm). Rows from relsOf.
function openEdit(M, rowKeyStr, opts = {}) {
  const r = keyMap.get(rowKeyStr); if (!r) return;
  const isPc = !!r.parent_id; const kinds = isPc ? PC_KINDS : CP_KINDS;
  const st = { kind: r.kind };
  const label = isPc ? `${roleTo(M.byId.get(r.parent_id)?.data.sex)} ${pname(M, r.parent_id)} → ${pname(M, r.child_id)}` : `${pname(M, r.a_id)} và ${pname(M, r.b_id)}`;
  const fam = r.fam || 'duong';
  // remove: the shared destructive confirm (row ⋯ Xóa quan hệ opens it straight away, the sheet from its danger zone)
  const removeAsk = () => confirmDanger({ title: 'Gỡ quan hệ này?', lose: label, restore: 'Không thể hoàn tác. Lịch sử thay đổi vẫn ghi lại việc gỡ.', confirm: 'Gỡ quan hệ', onConfirm: async () => {
    const rm = { op_id: opId(), action: 'remove', kind: isPc ? 'parent_child' : 'couple', id: r.id, person_id: isPc ? r.child_id : r.a_id };
    if (canEdit(fam)) { const j = await postRel(fam, rm); await S.sync(); if (j?.trash_id) undoToast('Đã gỡ quan hệ · trong Thùng rác', async () => { await restoreTrash(fam, j.trash_id); await S.sync(); }); } else await postSuggest(fam, isPc ? r.child_id : r.a_id, { action: 'remove', kind: rm.kind, id: r.id }, '');
    closeSheet();
  } });
  if (opts.confirm) return removeAsk();
  const draw = (d) => {
    const b = d.querySelector('.rel-body');
    b.innerHTML = `<div class="rel-head"><div><h2>${isPc ? 'Cha / mẹ' : 'Vợ / chồng'}</h2><p class="sub">${esc(label)}</p></div><button class="ib" type="button" data-x aria-label="Đóng">${relIcon('close')}</button></div>
      <div class="seg" role="radiogroup">${kinds.map((k) => `<button type="button" role="radio" aria-checked="${st.kind === k}" data-kind="${k}" class="${st.kind === k ? 'on' : ''}">${esc(isPc ? PC_LABEL[k] : CP_LABEL[k])}</button>`).join('')}</div>
      ${isPc ? `<label class="fld">Thứ tự tính<input id="ord" inputmode="numeric" value="${r.birth_order ?? ''}"></label>` : `<div class="row"><label class="fld">Năm bắt đầu<input id="ys" inputmode="numeric" value="${r.start_year ?? ''}"></label><label class="fld">Năm kết thúc<input id="ye" inputmode="numeric" value="${r.end_year ?? ''}"></label></div>
        <label class="fld">Thứ tự (vợ/chồng thứ mấy)<input id="ord" inputmode="numeric" value="${r.order_a ?? ''}"></label>`}
      <label class="rel-tog"><input id="priv" type="checkbox" ${r.private ? 'checked' : ''}> Riêng tư (chỉ thành viên thấy)</label>
      ${dangerZone([dangerButton('Gỡ quan hệ', 'data-askremove')], { note: 'Lịch sử thay đổi vẫn được giữ.' })}
      <div class="rel-foot"><button class="btn" type="button" data-save>Lưu</button></div>`;
    b.querySelectorAll('[data-kind]').forEach((x) => x.addEventListener('click', () => { st.kind = x.dataset.kind; draw(d); }));
  };
  const d = openSheet(''); draw(d);
  d.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    try {
      if (t.matches('[data-x]')) return closeSheet();
      if (t.matches('[data-askremove]')) return removeAsk();
      if (t.matches('[data-save]')) {
        const ord = parseInt(d.querySelector('#ord').value, 10) || null;
        const body = isPc ? { op_id: opId(), action: 'edit', kind: 'parent_child', id: r.id, pc_kind: st.kind, birth_order: ord, private: d.querySelector('#priv').checked, person_id: r.child_id }
          : { op_id: opId(), action: 'edit', kind: 'couple', id: r.id, cp_kind: st.kind, order_a: ord, start_year: yearIn(d.querySelector('#ys').value), end_year: yearIn(d.querySelector('#ye').value), private: d.querySelector('#priv').checked, person_id: r.a_id };
        if (canEdit(fam)) { await postRel(fam, body); await S.sync(); return closeSheet(); }
        const { op_id, person_id, ...pl } = body; void op_id; void person_id;
        await postSuggest(fam, isPc ? r.child_id : r.a_id, { ...pl, id: r.id }, ''); closeSheet();
      }
    } catch (x) { err(d, x.message); }
  });
}

// Wire clicks once per profile render: add and edit openers.
// getM: the model as it is at the click (the page is drawn again as the device's data arrives; the wiring stays)
export function relWire(root, getM) {
  if (root.dataset.relWired) return; root.dataset.relWired = '1';
  root.addEventListener('click', (e) => {
    const add = e.target.closest('[data-rel-add]'); if (add) { const s0 = addStart(add.dataset.relAdd); return openAdd(getM(), s0.anchor, null, s0); }
    const ed = e.target.closest('[data-rel-edit]'); if (ed) return openEdit(getM(), ed.dataset.relEdit);
    const mo = e.target.closest('[data-rel-more]');
    if (mo) {
      e.stopPropagation();
      const k = mo.dataset.relMore; const other = mo.dataset.other; const M = getM();
      const items = [['Sửa quan hệ', () => openEdit(getM(), k)],
        ...(RLAST?.ctx?.treeOf ? [['Xem trên cây', () => { location.hash = RLAST.ctx.treeOf(other).replace(/^#/, ''); }]] : []),
        dangerItem('Xóa quan hệ', () => openEdit(getM(), k, { confirm: true }))];
      return popMenu(mo, items, '', { title: pname(M, other) });
    }
  });
  // the Quan hệ search filters in place (the toolbar and its input stay, so typing keeps focus); the sheet's selects repaint both
  root.addEventListener('input', (e) => { if (e.target.id !== 'relq') return; clearTimeout(relWire.t); relWire.t = setTimeout(() => { RF.q = e.target.value; relPaint(false); }, 150); });
  root.addEventListener('change', (e) => { const s = e.target.closest?.('[data-relf]'); if (!s) return; RF[s.dataset.relf] = s.value; relPaint(true); });
}
