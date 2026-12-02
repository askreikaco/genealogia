// Data checks as system contributions, shown in Góp ý › Hệ thống (#/<fam>/gop-y?tab=he-thong&loai=…). Three kinds:
//  - mau-thuan: rule issues (contradictions, duplicates, missing sex; editors). The verify_note rule is left out: those
//    people are listed once, under xac-minh. Bỏ qua hides one; the hidden ones sit under a toggle.
//  - con-thieu: people missing a birth year (or a death year when known dead), with the live estimate (members).
//  - xac-minh: the verify notes of people (every viewer; the list is built by app.js and passed in as `verify`).
// Rows (dqRow): one dense calm row, a small crest, one line of detail (ellipsis; the full text is the row's title), and
// the trailing ghost buttons: Bỏ qua (rule issues only; the API has no skip for the other two) and Sửa (opens the form).
// The toolbar filters by name and detail text (q) and by generation (gen). The chip counts use the same filter.
// Every visible string comes from consistency-vi.js (VI) and needs-vi.js (NEEDS_VI).
import { esc } from './model.js';
import { toast, section, emptyState, tag, toolbar, fpanel, calmRow, surnameTileOf, surnameOf, cic } from './ui.js';
import * as S from './store.js';
import { VI } from './consistency-vi.js';
import { NEEDS_VI } from './needs-vi.js';
import { estLabel, estRange } from './est-years.js';

const CV = { ...VI, ...NEEDS_VI };
export const SYS_KINDS = ['mau-thuan', 'con-thieu', 'xac-minh'];
const fold = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/đ/g, 'd');
const kindLabel = { 'con-thieu': VI.tab_needs, 'xac-minh': VI.tab_verify, 'mau-thuan': VI.tab_conflicts };
const ruleLabel = (r) => CV['rule_' + r] || r;

// Module state: kept across the panel's own re-renders (a filter or a toggle does not reload the data).
let showIgn = false; // the hidden issues are shown
let sysQ = ''; // the search text (raw)
let sysGen = ''; // the generation filter ('' = every generation)
let lastCount = null; // the open count of the last load (the Góp ý tab label reads it before the next load)
let cache = null; // { key, items, errs }: the last load; cleared when an action changes the data
export const systemCount = () => lastCount;

async function api(method, url, body) {
  const r = await fetch(url, { method, cache: 'no-store', headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'request_failed ' + r.status); e.status = r.status; throw e; }
  return j;
}

// One dense row. href opens the person; action is the trailing buttons (raw html, after the row).
export function dqRow({ href = '', name, rank = '', sex = '', detail = '', action = '' }) {
  const title = (rank ? rank + ' ' : '') + name;
  return calmRow({
    href, dense: true, action, sex, title,
    tile: surnameTileOf(surnameOf(name), { size: 'sm' }),
    subtitle: detail ? `<span class="cs-one">${esc(detail)}</span>` : '',
    attrs: detail ? `title="${esc(title + ' · ' + detail)}"` : '',
    trailing: href ? 'chevron' : 'none',
  });
}
const actBtn = (svg, label, attrs) => `<button type="button" class="calm-act cs-act" aria-label="${esc(label)}" title="${esc(label)}" ${attrs}>${svg}</button>`;

// Loads the three kinds for the families on screen: editFams (issues), memFams (needs) and the verify items (from app.js).
async function load({ editFams, memFams, verify }) {
  const items = [];
  const errs = [];
  const issues = await Promise.all(editFams.map((f) => api('GET', `/api/trees/${encodeURIComponent(f)}/consistency`).then((j) => ({ f, j }), (x) => { errs.push(x.message); return null; })));
  for (const r of issues) {
    if (!r) continue;
    const add = (i, ignored) => {
      if (i.rule === 'verify_note') return; // listed under Cần xác minh (the same people), once
      const ppl = i.personIds.map((id) => { const d = (S.get(id, r.f) || {}); const x = d.data || d; return { id, name: x.name || '', sex: x.sex || '', gen: x.gen || '' }; });
      items.push({ kind: 'mau-thuan', rule: i.rule, severity: i.severity, fam: r.f, ppl, detail: (NEEDS_VI.basis + ': ') + (i.detail || []).join('; '), ignored });
    };
    (r.j.issues || []).forEach((i) => add(i, false));
    (r.j.ignored || []).forEach((i) => add(i, true));
  }
  const needs = await Promise.all(memFams.map((f) => api('GET', `/api/trees/${encodeURIComponent(f)}/needs`).then((j) => ({ f, rows: j.rows || [] }), (x) => { errs.push(x.message); return null; })));
  for (const r of needs) {
    if (!r) continue;
    for (const n of r.rows) {
      const missing = n.need.map((k) => (k === 'born' ? NEEDS_VI.need_born : NEEDS_VI.need_died)).join(' · ');
      const est = n.est ? `${estLabel({ kind: n.est.kind, range: estRange(n.est.lo, n.est.hi) })} · ${NEEDS_VI.est_label}` : NEEDS_VI.need_no_estimate;
      items.push({ kind: 'con-thieu', fam: r.f, ppl: [{ id: n.id, name: n.name, sex: n.sex, gen: n.gen || '' }], rank: n.sex === 'f' ? 'Bà' : n.sex === 'm' ? 'Ông' : '', detail: [n.gen ? `${NEEDS_VI.gen_label} ${n.gen}` : '', missing, est].filter(Boolean).join(' · ') });
    }
  }
  for (const v of verify) items.push({ kind: 'xac-minh', fam: v.fam, ppl: v.ppl, rank: v.rank || '', detail: v.detail });
  return { items, errs };
}

// The rows that pass the filters: kind, search text (name or detail) and generation. Hidden issues only when shown.
function visible(items, kind, multi) {
  const q = fold(sysQ).trim();
  return items.filter((it) => (!kind || it.kind === kind) && (!it.ignored || showIgn)
    && (!q || fold(it.ppl.map((x) => x.name).join(' ') + ' ' + it.detail).includes(q))
    && (!sysGen || it.ppl.some((x) => String(x.gen) === sysGen)));
}

// The Hệ thống tab body in box. p: { loai, hf, editFams, memFams, verify, multi, fix(item), refresh(), setTabCount(n) }.
export async function systemPanel(box, p) {
  const { hf, editFams, memFams, verify, multi } = p;
  const allowed = (k) => (k === 'mau-thuan' ? editFams.length > 0 : k === 'con-thieu' ? memFams.length > 0 : true);
  const loai = SYS_KINDS.includes(p.loai) && allowed(p.loai) ? p.loai : '';
  const key = [editFams.join(','), memFams.join(','), verify.map((v) => v.fam + ':' + v.ppl[0].id).join(',')].join('|');
  if (!cache || cache.key !== key) {
    box.innerHTML = '<p class="sub pad">Đang tải…</p>';
    cache = { key, ...(await load({ editFams, memFams, verify })) };
  }
  const { items, errs } = cache;
  lastCount = items.filter((i) => !i.ignored).length;
  p.setTabCount?.(lastCount);

  // the generations on screen, for the filter
  const gens = [...new Set(items.flatMap((i) => i.ppl.map((x) => x.gen)).filter((g) => g))].sort((a, b) => a - b);
  const genOpts = `<option value="">${esc(NEEDS_VI.gen_all)}</option>${gens.map((g) => `<option value="${g}" ${sysGen === String(g) ? 'selected' : ''}>${esc(NEEDS_VI.gen_label)} ${g}</option>`).join('')}`;
  const genSel = `<select id="sgen" aria-label="${esc(NEEDS_VI.gen_label)}">${genOpts}</select>`;
  // the generation is in the quick select (wide) and in the filter sheet (phone): the two stay in step (onchange)
  box.innerHTML = `${toolbar({ id: 'sq', ph: NEEDS_VI.search_ph, val: sysQ, active: sysGen ? 1 : 0, quick: genSel })}
    ${fpanel(`<fieldset class="fset"><legend>${esc(NEEDS_VI.gen_label)}</legend><select id="sgenp" aria-label="${esc(NEEDS_VI.gen_label)}">${genOpts}</select></fieldset>`)}
    <nav class="chips cs-chips" id="syschips" role="group" aria-label="${esc(VI.page_title)}"></nav>
    ${errs.length ? `<p class="err">${esc(errs[0])}</p>` : ''}
    <div id="sysrows"></div>`;

  const idx = new Map(items.map((it, n) => [it, n]));
  const rowOf = (it) => {
    const n = idx.get(it);
    const first = it.ppl[0] || { id: '', name: '' };
    const who = it.ppl.length > 1 ? it.ppl.map((x) => x.name).join(' · ') : first.name;
    const sex = it.ppl.length === 1 ? first.sex : '';
    const detail = [multi ? S.familyLabel(it.fam) : '', it.detail].filter(Boolean).join(' · ');
    const label = it.kind === 'mau-thuan' ? ruleLabel(it.rule) : kindLabel[it.kind];
    const skip = it.kind === 'mau-thuan' && editFams.includes(it.fam) ? actBtn(cic(it.ignored ? 'check' : 'close', 20), `${it.ignored ? VI.unignore : VI.ignore}: ${who} – ${label}`, `data-sys="${it.ignored ? 'restore' : 'skip'}" data-n="${n}"`) : '';
    const fix = actBtn(cic('pencil', 20), `${NEEDS_VI.suggest}: ${who} – ${label}`, `data-sys="fix" data-n="${n}"`);
    return dqRow({ href: first.id ? S.famHash(it.fam, `person/${first.id}`) : '', name: who, rank: it.rank || '', sex, detail, action: skip + fix });
  };
  // the chips show what their list would hold under the current search and filters
  const paintList = () => {
    const shown = visible(items, loai, multi);
    const chips = [['', VI.tab_all], ...SYS_KINDS.filter(allowed).map((k) => [k, kindLabel[k]])];
    box.querySelector('#syschips').innerHTML = chips.map(([k, l]) => tag(`${esc(l)} <span class="sub">${visible(items, k, multi).length}</span>`, { kind: 'chip', on: loai === k, href: hf(`gop-y?tab=he-thong${k ? `&loai=${k}` : ''}`) })).join('');
    const html = [];
    const open = shown.filter((i) => !i.ignored);
    const groups = new Map();
    for (const it of open) { const g = it.kind === 'mau-thuan' ? it.rule : it.kind; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it); }
    for (const [g, list] of groups) {
      const title = g === 'con-thieu' || g === 'xac-minh' ? kindLabel[g] : ruleLabel(g);
      html.push(section(`${esc(title)} · ${list.length}`, list.map(rowOf).join(''), { level: 2 }));
    }
    const ign = shown.filter((i) => i.ignored);
    const hidden = items.filter((i) => i.ignored && (!loai || i.kind === loai));
    if (hidden.length) html.push(`<p><button type="button" class="btn ter sm" data-sys="toggle" aria-pressed="${showIgn}">${esc(VI.show_ignored)} (${hidden.length})</button></p>`);
    if (showIgn && ign.length) html.push(section(VI.show_ignored, ign.map(rowOf).join(''), { level: 2 }));
    box.querySelector('#sysrows').innerHTML = !items.length ? emptyState(NEEDS_VI.needs_empty)
      : !shown.length ? emptyState(NEEDS_VI.needs_no_match) : html.join('');
  };
  paintList();

  // search and generation: only the rows and the chip counts change (the field keeps its focus)
  let t = null;
  box.oninput = (e) => {
    if (e.target.id !== 'sq') return;
    clearTimeout(t); t = setTimeout(() => { sysQ = e.target.value; paintList(); }, 150);
  };
  box.onchange = (e) => {
    if (e.target.id !== 'sgen' && e.target.id !== 'sgenp') return;
    sysGen = e.target.value;
    box.querySelectorAll('#sgen,#sgenp').forEach((x) => { x.value = sysGen; });
    paintList();
  };
  box.onclick = async (e) => {
    const b = e.target.closest('[data-sys]'); if (!b) return;
    const act = b.dataset.sys;
    if (act === 'toggle') { showIgn = !showIgn; return paintList(); }
    const it = items[Number(b.dataset.n)];
    if (act === 'fix') return p.fix(it);
    b.disabled = true;
    try {
      await api(act === 'restore' ? 'DELETE' : 'POST', `/api/trees/${encodeURIComponent(it.fam)}/consistency/ignore`, { rule: it.rule, person_ids: it.ppl.map((x) => x.id) });
      cache = null; p.refresh();
    } catch (x) { b.disabled = false; toast(x.message); }
  };
}
