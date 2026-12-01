// Life events and stories: browser markup (timeline "Dòng đời", the event editor, the summary). Rules in events.js.
// Plain ES module, no build step. Imported by app.js. Styles: app.css ("Dòng đời").
import { esc } from './model.js';
import { searchPeople } from './fuzzy.js';
import { sourcesAreaHtml, readCites, wireSources } from './sources-ui.js';
import { SRC_VI } from './sources-vi.js';
import { STORIES_VI } from './stories-vi.js';
import { nameOf } from './hidden.js';
import { toolbar, ltags, fpanel, fsheet, cic, lockSvg, addBtn, tag, card, emptyState, moreFold, discWire } from './ui.js';
import { EVENT_TYPES, EVENT_TYPE_KEYS, formatEventDate, sortEvents, eventDays, yearOfDays,
  birthIso, ageAt, stageOf, STAGES, autoSummary, eventTitle } from './events.js';
import { EVT_VI } from './ev-title-vi.js';
import { PRIVACY_NOTICE_VI as PRIV_VI } from './privacy-notice-vi.js';
import { dateFieldHtml, wireDateField, readDateField } from './date-field.js';
import { FORMS_VI } from './forms-vi.js';
import { discHasValue } from './disc-rules.js';
import { GOV_VI as GOVV } from './gov-vi.js'; // G1: Lý do / nguồn
// The date help: a native details (tap to show, as the "Cách tính" help does), beside Thời gian. The example stays the placeholder.
const DATE_HELP = 'Nhập năm, tháng/năm, hoặc “khoảng 1980”, “trước 1975”, “sau 1990”, “1980–1985”.';

const P = (d) => `<path d="${d}"/>`;
// 24-unit stroke icons for the event types (one per type icon key in events.js).
const EVI = {
  sprout: P('M12 21v-9') + P('M12 13c0-4 3-6 7-6 0 4-3 6-7 6z') + P('M12 15c0-3-2-5-6-5 0 3 2 5 6 5z'),
  rings: '<circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/>',
  split: P('M6 3v7a6 6 0 0 0 12 0V3') + P('M12 16v5'),
  house: P('M3 11l9-7 9 7') + P('M5 10v10h14V10'),
  cap: P('M2 9l10-5 10 5-10 5z') + P('M6 11v4c0 1 3 3 6 3s6-2 6-3v-4'),
  case: '<rect x="3" y="7" width="18" height="13" rx="2"/>' + P('M9 7V4h6v3'),
  shield: P('M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z'),
  star: P('M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z'),
  lotus: P('M12 19c-4 0-6-3-6-6 3 0 6 2 6 6z') + P('M12 19c4 0 6-3 6-6-3 0-6 2-6 6z') + P('M12 13c-2-3-2-7 0-9 2 2 2 6 0 9z'),
  candle: '<rect x="8.5" y="11" width="7" height="10" rx="1"/>' + P('M12 8.9v2.1') + P('M12 2c-1.6 2.1-2.4 3.4-2.4 4.5a2.4 2.4 0 0 0 4.8 0C14.4 5.4 13.6 4.1 12 2z'),
  grave: P('M7 21V10a5 5 0 0 1 10 0v11') + P('M4 21h16'),
  dot: '<circle cx="12" cy="12" r="3"/>',
  pin: P('M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z') + '<circle cx="12" cy="10" r="2"/>',
  doc: P('M7 3h8l4 4v14H7z') + P('M15 3v4h4'),
  photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/>' + P('M21 17l-5-5-9 9'),
  fam: P('M4 20v-2a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v2') + '<circle cx="10" cy="8" r="3"/>' + P('M16 11a3 3 0 1 0 0-6'),
};
export const evIcon = (key, size = 16) => `<svg class="evi" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${EVI[key] || EVI.dot}</svg>`;
export const typeIcon = (type, size) => evIcon(EVENT_TYPES[type]?.icon || 'dot', size);
export const typeLabel = (type) => EVENT_TYPES[type]?.label || type;

// Headline of a card: the type and the place ("Sinh ở Củ Chi"). Derived family events use their own label.
const HEAD = {
  sinh: (e) => (e.place ? `Sinh ở ${e.place}` : 'Sinh'), cuoi: (e) => (e.place ? `Kết hôn ở ${e.place}` : 'Kết hôn'),
  ly_hon: () => 'Ly hôn', chuyen_nha: (e) => (e.place ? `Chuyển đến ${e.place}` : 'Chuyển nhà'),
  hoc: (e) => (e.place ? `Học tại ${e.place}` : 'Học hành'), nghe: (e) => (e.place ? `Làm việc tại ${e.place}` : 'Nghề nghiệp'),
  quan_ngu: (e) => (e.place ? `Nhập ngũ tại ${e.place}` : 'Quân ngũ'), thanh_tich: () => 'Thành tích',
  ton_giao: () => 'Tôn giáo', mat: (e) => (e.place ? `Mất ở ${e.place}` : 'Mất'), an_tang: (e) => (e.place ? `An táng ở ${e.place}` : 'An táng'),
  khac: (e) => eventTitle(e) || (e.description ? e.description.split('\n')[0].slice(0, 80) : 'Sự kiện'),
};
export const headline = (e) => (e.derived ? e.label : (HEAD[e.type] ? HEAD[e.type](e) : typeLabel(e.type)));
// Card heading (Dòng đời): the event's own title when it has one ("Cấp bậc: Đại tướng"), else the headline above.
export const cardTitle = (e) => (!e.derived && typeof e.title === 'string' && e.title.trim() ? e.title.trim() : headline(e));
// Who a story is credited to: system actors get a human label, never the internal id.
export const SYSTEM_ACTORS = { 'seed-reference': 'Trích từ Wikipedia' };
export const actorLabel = (name) => SYSTEM_ACTORS[name] || name;
const firstLine = (s) => String(s || '').split('\n')[0];

// ---- timeline: filters (per device), rows, markup ----
// Automatic rows by group: self (birth, death, marriage), fam (parents, spouse, younger siblings), desc (children,
// grandchildren), hist (eras, reigns, wars); all on by default, each switch remembered per device).
export const TL_DEFAULT = { q: '', types: [], self: true, fam: true, desc: true, hist: true, stages: [], photo: false, source: false };
const GROUP = { self: ['self', 'Bản thân'], family: ['fam', 'Gia đình'], desc: ['desc', 'Con cháu'], hist: ['hist', 'Lịch sử'] };
const TL_KEY = 'gp_tl';
export function tlLoad() { try { return { ...TL_DEFAULT, ...JSON.parse(localStorage.getItem(TL_KEY) || '{}') }; } catch { return { ...TL_DEFAULT }; } }
export function tlSave(f) { try { localStorage.setItem(TL_KEY, JSON.stringify(f)); } catch {} }
const fold = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/đ/g, 'd');

// Entries of the timeline before filtering: stored events, plus derived family events when the family switch is on.
// Each entry: { id, e (event), derived, days, age (object|null), stage (string|null) }.
export function tlEntries({ events, derived, birth }) {
  const all = [...events.map((e) => ({ e, derived: false })), ...derived.map((e) => ({ e, derived: true }))];
  const rows = all.map(({ e, derived: isD }) => {
    const days = eventDays(e);
    const age = birth ? ageAt(birth, e) : null;
    return { id: e.id, e: { ...e, derived: isD }, derived: isD, days, age, stage: age ? stageOf(age.years) : null };
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return sortEvents(rows.map((r) => r.e), { lifeAnchors: true }).map((e) => byId.get(e.id));
}

// The filter of one entry. nameOf(id) gives a person's name (for search).
export function tlMatch(row, f, nameOf = () => '') {
  if (row.derived && !f[(GROUP[row.e.group] || GROUP.family)[0]]) return false;
  if (f.types.length && !f.types.includes(row.e.type)) return false;
  if (f.stages.length && (!row.stage || !f.stages.includes(row.stage))) return false;
  if (f.source && !(row.e.sources || []).length) return false;
  if (f.photo && !(row.e.photos || []).length) return false; // derived rows carry no photos
  const q = fold(f.q).trim();
  if (q) {
    const hay = fold([headline(row.e), row.e.description, row.e.place, row.e.place_new, ...(row.e.people || []).map(nameOf)].join(' '));
    if (!hay.includes(q)) return false;
  }
  return true;
}

// Chips for the active filters (removable). Keys are what the untag handler understands.
export function tlTags(f) {
  const tags = [];
  if (f.q.trim()) tags.push(['q', `“${f.q.trim()}”`]);
  for (const t of f.types) tags.push([`type:${t}`, typeLabel(t)]);
  for (const s of f.stages) tags.push([`stage:${s}`, s]);
  if (!f.self) tags.push(['self', 'Ẩn bản thân']);
  if (!f.fam) tags.push(['fam', 'Ẩn gia đình']);
  if (!f.desc) tags.push(['desc', 'Ẩn con cháu']);
  if (!f.hist) tags.push(['hist', 'Ẩn lịch sử']);
  if (f.source) tags.push(['source', 'Có nguồn']);
  if (f.photo) tags.push(['photo', 'Có ảnh']);
  return tags;
}
export function tlApplyUntag(f, key) {
  const g = { ...f, types: [...f.types], stages: [...f.stages] };
  if (key === '*') return { ...TL_DEFAULT };
  if (key === 'q') g.q = '';
  else if (key === 'fam' || key === 'self' || key === 'desc') g[key] = true;
  else if (key === 'hist') g.hist = true;
  else if (key === 'source') g.source = false;
  else if (key === 'photo') g.photo = false;
  else if (key.startsWith('type:')) g.types = g.types.filter((x) => x !== key.slice(5));
  else if (key.startsWith('stage:')) g.stages = g.stages.filter((x) => x !== key.slice(6));
  return g;
}

// The ListToolbar of the timeline: search, the filter button, the primary switches inline on desktop (tags and count follow the bar).
export function tlToolbar(f, wide) {
  const active = tlTags(f).length;
  const quick = tag('Gia đình', { kind: 'chip', on: !!f.fam, attrs: 'data-tl-f="fam"' })
    + tag('Con cháu', { kind: 'chip', on: !!f.desc, attrs: 'data-tl-f="desc"' })
    + tag('Lịch sử', { kind: 'chip', on: !!f.hist, attrs: 'data-tl-f="hist"' })
    + tag('Có nguồn', { kind: 'chip', on: !!f.source, attrs: 'data-tl-f="source"' });
  return toolbar({ id: 'tlq', ph: 'Tìm trong dòng đời', val: f.q, active: active, quick: wide ? quick : '', add: addBtn('data-ev-add', 'Thêm sự kiện') });
}
// The one compact approximate value: "~" on screen, "khoảng …" for screen readers (role img + aria-label).
export const approxHtml = (text, aria) => `<span role="img" aria-label="${esc(aria)}">~${esc(text)}</span>`;
export const tlCount = (n, hist = 0, est = '') => `<p class="tl-count" role="status" aria-live="polite">${n} sự kiện${hist ? ` · ${hist} mốc lịch sử` : ''}${est ? ` · theo năm ước tính ${approxHtml(est, `khoảng ${est}`)}` : ''}</p>`;

// Filter sheet body: event types, life stages, the automatic groups (all on by default), photo and source.
export function tlSheet(f) {
  const types = EVENT_TYPE_KEYS.map((k) => `<label class="chk"><input type="checkbox" data-tl-type="${k}" ${f.types.includes(k) ? 'checked' : ''}> ${esc(typeLabel(k))}</label>`).join('');
  const stages = STAGES.map(([, , s]) => `<label class="chk"><input type="checkbox" data-tl-stage="${esc(s)}" ${f.stages.includes(s) ? 'checked' : ''}> ${esc(s)}</label>`).join('');
  return `<fieldset class="fp-field"><legend>Loại sự kiện</legend><div class="chkg">${types}</div></fieldset>`
    + `<fieldset class="fp-field"><legend>Giai đoạn</legend><div class="chkg">${stages}</div></fieldset>`
    + `<fieldset class="fp-field"><legend>Tự động từ cây</legend>`
    + `<label class="swt"><input type="checkbox" data-tl-f="self" ${f.self ? 'checked' : ''}> <span>Bản thân <span class="sub">(sinh, mất, kết hôn)</span></span></label>`
    + `<label class="swt"><input type="checkbox" data-tl-f="fam" ${f.fam ? 'checked' : ''}> <span>Gia đình <span class="sub">(cha mẹ, vợ chồng, em ra đời)</span></span></label>`
    + `<label class="swt"><input type="checkbox" data-tl-f="desc" ${f.desc ? 'checked' : ''}> <span>Con cháu <span class="sub">(con, cháu ra đời; con kết hôn, mất)</span></span></label>`
    + `<label class="swt"><input type="checkbox" data-tl-f="hist" ${f.hist ? 'checked' : ''}> <span>Lịch sử <span class="sub">(triều đại, đời vua, chiến tranh, sự kiện)</span></span></label></fieldset>`
    + `<label class="swt"><input type="checkbox" data-tl-f="photo" ${f.photo ? 'checked' : ''}> <span>Có ảnh</span></label>`
    + `<label class="swt"><input type="checkbox" data-tl-f="source" ${f.source ? 'checked' : ''}> <span>Có nguồn</span></label>`;
}
export const tlSheetDialog = (f) => fpanel(tlSheet(f));

// One card (or a calm derived row). canEdit: show the edit button (members suggest, editors edit).
const HIST_TAG = `${tag('Lịch sử', { tone: 'gray', sm: true })} `;
// A person's name inside an event label, as a link to their profile (first occurrence only).
const linkName = (text, id, name, href) => {
  const t = esc(text); const n = esc(name || '');
  return href && id && n && t.includes(n) ? t.replace(n, `<a class="tl-pp" href="${esc(href(id))}">${n}</a>`) : t;
};
// An estimated life row (estimate-graph.js): a dashed card, the range, "Cách tính" (tap to open the basis) and, for
// editors, "Lưu thành sự kiện" (the timeline asks for confirmation and stores it as an event of range 'between').
function estCardHtml(row, { estSave }) {
  const e = row.e;
  // plain lines, not <li>: .tl2 li is the timeline's grid and would squeeze them into a narrow column
  const basis = (e.basis || []).map((b) => `<span class="est-line">${esc(b)}</span>`).join('') || '<span class="est-line">Chưa có căn cứ.</span>';
  return `<li class="rel est"><div class="dt"><b class="tl-approx">~${esc(e.mid)}</b></div>`
    + `<div class="rail"><span class="dot"></span></div>`
    + `<div class="card"><span class="kind">${typeIcon(e.type, 16)}${esc(e.label)} ${tag(`tự động`, { tone: 'gray', sm: true })} ${tag(`ước tính`, { tone: 'gray', sm: true })}</span>`
    + `<p class="est-range">khoảng ${esc(e.range)}</p>`
    + `<details class="est-basis"><summary>Cách tính</summary><div class="est-lines">${basis}</div></details>`
    + (estSave ? `<button type="button" class="btn sm gh" data-est-save="${esc(row.id)}">Lưu thành sự kiện</button>` : '')
    + `</div></li>`;
}
// A hidden person's birth (privacy card): the usual label, no name or details; the notice in the app's copy. priv:
// { signedIn, joinHref, loginHref } from the page. Signed out: "Đăng nhập" links to sign-in; signed in: "Xin tham gia".
function privCardHtml(row, { signedIn, joinHref, loginHref }) {
  const e = row.e; const ph = PRIV_VI;
  // the year cell: a redaction bar while the year is private (no digits; the card's aria-label gives the notice)
  const dt = e.date_from ? `<b>${esc(String(e.date_from).slice(0, 4))}</b>` : `<b><span class="redact redact-yr" aria-hidden="true"></span></b>`;
  // The name's place is a redaction bar: a fixed width, a lock, no text in the DOM; its aria-label is the notice.
  const notice = signedIn ? ph.priv_in : ph.priv_out;
  const bar = `<span class="redact" role="img" aria-label="${esc(notice)}">${lockSvg(14)}</span>`;
  const note = signedIn ? '' : `<p class="priv-txt">${esc(ph.priv_out).replace(esc(ph.priv_login), `<a class="priv-cta" href="${esc(loginHref)}">${esc(ph.priv_login)}</a>`)}</p>`;
  const line = signedIn ? `<p class="priv-txt">${esc(ph.priv_in)} <a class="priv-cta" href="${esc(joinHref)}">${esc(ph.priv_join)}</a></p>` : note;
  return `<li class="rel priv"><div class="dt">${dt}</div><div class="rail"><span class="dot"></span></div>`
    + `<div class="card"><span class="kind">${esc(GROUP.desc[1])} ${tag('tự động', { tone: 'gray', sm: true })}</span>`
    + `<h3>${esc(e.label)}</h3>${bar}${line}</div></li>`;
}
// A birth with no recorded year (members see it too, so the counts agree with a guest's privacy card): undated, the usual
// label, "Chưa rõ năm sinh".
function undatedBirthCardHtml(row) {
  const e = row.e;
  return `<li class="rel undated"><div class="dt"><b></b></div><div class="rail"><span class="dot"></span></div>`
    + `<div class="card"><span class="kind">${esc(GROUP.desc[1])} ${tag('tự động', { tone: 'gray', sm: true })}</span>`
    + `<h3>${esc(e.label)}</h3><p class="sub">Chưa rõ năm sinh</p></div></li>`;
}
function cardHtml(row, { ageLabel, canEdit, nameOf, editLbl, personHref = null, selfId = null }) {
  const e = row.e; const d = row.derived;
  const yr = yearOfLabel(row); const when = formatEventDate(e) || 'chưa rõ năm';
  const yrCell = e.date_kind === 'about' && yr ? approxHtml(yr, `khoảng ${yr}`) : esc(yr);
  const age = ageLabel ? `<span class="tl-age">${ageLabel}</span>` : '';
  const reign = !e.date_cal && e.date_text && /[^\d\s/~–-]/.test(e.date_text) && !/^(khoảng|khoang|trước|truoc|sau|chừng)\b/i.test(e.date_text) ? e.date_text : '';
  const whenLine = reign ? `<span class="sub">≈${esc(yr)} · ${esc(reign)}</span>` : when !== yr && when !== 'chưa rõ năm' ? `<span class="sub">${esc(when)}</span>` : '';
  const people = (e.people || []).map(nameOf).filter(Boolean);
  const nsrc = (e.sources || []).length; const photos = e.photos ? e.photos.length : 0;
  const cnt = !d && (nsrc || photos) ? `<span class="cnt">${nsrc ? `<span>${evIcon('doc', 14)}${nsrc}</span>` : ''}${photos ? `<span>${evIcon('photo', 14)}${photos}</span>` : ''}</span>` : '';
  const grp = GROUP[e.group] || GROUP.family;
  const kind = d ? `<span class="kind">${e.group === 'hist' ? '' : evIcon('fam', 16)}${esc(grp[1])}${e.group === 'hist' ? '' : ' ' + tag('tự động', { tone: 'gray', sm: true })}</span>`
    : `<span class="kind">${typeIcon(e.type, 16)}${esc(typeLabel(e.type))}</span>`;
  const src = e.group === 'hist' && e.source ? `<a class="sub" href="${esc(e.source)}" target="_blank" rel="noopener">Nguồn ›</a>` : '';
  // the first citation (title, then its page) and how many more: one short line, cut at the card's edge
  const cites = (e.sources || []).filter((c) => c.title);
  const citeLine = !d && cites.length ? `<span class="sub src-line">${esc(cites[0].title)}${cites[0].page ? ` · ${esc(cites[0].page)}` : ''}${cites.length > 1 ? ` · ${esc(SRC_VI.cite_more.replace('{n}', cites.length - 1))}` : ''}</span>` : '';
  const peopleHtml = (e.people || []).filter((pid) => nameOf(pid)).map((pid) => (personHref ? `<a class="tl-pp" href="${esc(personHref(pid))}">${esc(nameOf(pid))}</a>` : esc(nameOf(pid)))).join(' · ');
  const meta = e.place_new ? `Nay: ${e.place_new}` : '';
  const heading = cardTitle(e);
  const title = d && e.person_id && e.person_id !== selfId ? linkName(headline(e), e.person_id, nameOf(e.person_id), personHref) : esc(heading);
  const edit = canEdit && !d && !e.pending ? `<button type="button" class="ib tl-edit" data-ev-edit="${esc(row.id)}" aria-label="${esc(editLbl)}" title="${esc(editLbl)}">${cic('pencil', 16)}</button>` : '';
  // reign bands and every other history row share one quiet style (grey strip), below personal and family cards
  if (e.band || e.group === 'hist') return `<li class="band${e.group === 'hist' && !e.band ? ' hist' : ''}"><div class="dt"><b>${yrCell}</b>${e.band ? '' : age}</div><div class="rail"></div>`
    + (e.source ? `<a class="tl-band" href="${esc(e.source)}" target="_blank" rel="noopener" aria-label="${esc(e.label)} (mở nguồn trong thẻ mới)">${HIST_TAG}${esc(e.label)}</a>` : `<p class="tl-band">${HIST_TAG}${esc(e.label)}</p>`) + '</li>';
  const pend = e.pending ? ` ${tag('Chưa gửi', { tone: 'gray', sm: true })}` : '';
  return `<li class="${d ? (e.group === 'hist' ? 'rel hist' : 'rel') : ''}"><div class="dt"><b>${yrCell}</b>${age}</div>`
    + `<div class="rail"><span class="dot"></span></div>`
    + `<div class="card">${kind}${pend}<h3>${title}</h3>`
    + whenLine
    + (e.description && !d ? `<p class="tl-desc">${esc(firstLine(e.description))}${e.description.includes('\n') || e.description.length > 90 ? '…' : ''}</p>` : '')
    + citeLine + (meta || peopleHtml ? `<span class="pl">${[meta ? esc(meta) : '', peopleHtml].filter(Boolean).join(' · ')}</span>` : '')
    + (e.grouped && e.names && e.names.length ? `<details class="tl-why"><summary>Xem tên ›</summary><p class="sub tl-why-body">${esc(e.names.join(', '))}</p></details>` : '')
    + (!d && (e.photos || []).length ? `<div class="ev-ph">${e.photos.map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</div>` : '')
    + `<div class="ft">${cnt}${src}${edit}</div></div></li>`;
}
const yearOfLabel = (row) => (row.days === null ? '' : String(yearOfDays(row.days)));

// The list: rows with a year, an age and a card; life-stage headers when the life spans 70 years of age.
export function tlList(rows, { nameOf, canEdit, editLbl = 'Sửa', span = false, personHref = null, selfId = null, estSave = false, priv = null }) {
  let out = ''; let last = null;
  for (const row of rows) {
    if (span && row.stage && row.stage !== last) {
      out += `<li class="stg"><p class="tl-lbl">${esc(row.stage)}</p></li>`; last = row.stage;
    }
    const ageLabel = row.age && !row.e.band && !(row.e.group === 'self' && row.e.type === 'sinh') ? (row.age.approx ? approxHtml(`${row.age.years} tuổi`, `khoảng ${row.age.years} tuổi`) : esc(`lúc ${row.age.years} tuổi`)) : '';
    out += row.e.estimated ? estCardHtml(row, { estSave: estSave && row.e.person_id === selfId }) : row.e.priv && priv ? privCardHtml(row, priv) : row.e.nobirth ? undatedBirthCardHtml(row) : cardHtml(row, { ageLabel, canEdit, nameOf, editLbl, personHref, selfId });
  }
  return `<ol class="tl2">${out}</ol>`;
}

// ---- Câu chuyện tab: the shared list toolbar (search · Bộ lọc · +), the summary (never filtered), then the stories ----
// Filter state per device (like Dòng đời's gp_tl): q (search text) and who: all | about (this person's stories) |
// tagged (stories that mention this person) | mine (stories I told; signed in only).
export const ST_DEFAULT = { q: '', who: 'all' };
const ST_KEY = 'gp_st'; const ST_WHO = ['all', 'about', 'tagged', 'mine'];
export function stLoad() { try { return { ...ST_DEFAULT, ...JSON.parse(localStorage.getItem(ST_KEY) || '{}') }; } catch { return { ...ST_DEFAULT }; } }
export function stSave(f) { try { localStorage.setItem(ST_KEY, JSON.stringify(f)); } catch {} }
// The teller as shown (a living teller hidden from the viewer is shown as the private label, so it is not searched by name).
const stTeller = (s) => (s.created_by_hidden ? '' : (s.created_by || ''));
// One story against the filter. selfId: the profile's person; personName: id -> name; me: the signed-in teller name.
export function stMatch(s, f, { selfId = '', personName = () => '', me = '' } = {}) {
  if (f.who === 'about' && s.person_id !== selfId) return false;
  if (f.who === 'tagged' && !(s.people || []).includes(selfId)) return false;
  if (f.who === 'mine' && (!me || s.created_by !== me)) return false;
  const q = fold(f.q).trim();
  if (q) {
    const hay = fold([s.title, s.body, stTeller(s), ...[s.person_id, ...(s.people || [])].map((x) => personName(x) || '')].join(' '));
    if (!hay.includes(q)) return false;
  }
  return true;
}
// Chips for the active filters (removable): the same shape as tlTags.
export function stTags(f) {
  const t = [];
  if (f.q.trim()) t.push(['q', `“${f.q.trim()}”`]);
  if (f.who !== 'all') t.push(['who', STORIES_VI[`who_${f.who}`]]);
  return t;
}
export function stApplyUntag(f, key) {
  if (key === '*') return { ...ST_DEFAULT };
  if (key === 'q') return { ...f, q: '' };
  if (key === 'who') return { ...f, who: 'all' };
  return f;
}
// The toolbar: the search box (live), the filter button (with the count of active filters), and "+" for members.
export function stBarHtml(f, { canAdd }) {
  return toolbar({ id: 'stq', ph: STORIES_VI.search_ph, val: f.q, active: stTags(f).length, add: canAdd ? addBtn('data-st-add', STORIES_VI.add_title) : '' });
}
// The filter sheet: one choice of who the stories are about or by. "Do tôi kể" only when signed in.
export function stSheetDialog(f, { me = '' } = {}) {
  const opts = ST_WHO.filter((k) => k !== 'mine' || me).map((k) => `<label class="chk"><input type="radio" name="st-who" data-st-who="${k}" ${f.who === k ? 'checked' : ''}> ${esc(STORIES_VI[`who_${k}`])}</label>`).join('');
  return fsheet(STORIES_VI.filter_title, `<fieldset class="fp-field"><legend>${esc(STORIES_VI.who_legend)}</legend><div class="chkg">${opts}</div></fieldset>`,
    '<button type="button" class="btn ter fp-reset" data-untag="*">Xóa tất cả</button>');
}
// The story text. On the Câu chuyện tab (full) every story shows whole, line breaks kept, no "Đọc tiếp". A preview
// clamps to 3 lines with "Đọc tiếp" only when the text is long: over STORY_LONG characters, which leaves more than two
// lines hidden at phone and tablet widths. A short text, or one whose hidden part is two lines or fewer, shows in full.
const STORY_LONG = 600;
export function storyTextHtml(text, { full = false } = {}) {
  const clamp = !full && text.length > STORY_LONG;
  return `<p${clamp ? ' class="rv-clamp"' : ''}>${esc(text)}</p>${clamp ? '<button type="button" class="btn gh sm" data-st-more>Đọc tiếp</button>' : ''}`;
}
// The list part: the summary (saved, or auto from the events), the active filter chips, then the stories that match
// (newest first, 2 show and "Xem tất cả N"). full: the Câu chuyện tab, every text whole. Empty: '' when there is
// neither summary nor story; "no match" when the filter hides every story.
const STORY_SHOW = 2;
export function storiesBodyHtml({ name, events, summary, stories, canEdit, selfId = '', personName = () => '', personHref = () => '#', f, me = '', nameOf = () => '', full = false }) {
  const all = stories.filter((s) => s.kind !== 'tom_tat');
  const list = all.filter((s) => stMatch(s, f, { selfId, personName, me }))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const body = summary ? summary.body : autoSummary(name, events);
  const sumCard = body ? `${card(`<div class="lshead"><h3 class="lsh">Câu chuyện đời${summary ? '' : ' ' + tag('tự tạo', { tone: 'gray' })}</h3>`
    + (canEdit ? `<button type="button" class="ib" data-sum-edit aria-label="Sửa" title="Sửa">${cic('pencil', 16)}</button>` : '') + `</div>`
    + `${storyTextHtml(body, { full })}`, { tag: 'section', cls: 'lifestory', attrs: `aria-label="Câu chuyện đời"` })}` : '';
  const storyCard = (s) => {
    const photos = (s.photos || []).length ? `<div class="stry-ph">${s.photos.map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</div>` : '';
    const teller = s.created_by_hidden ? nameOf({ hidden_living: true }) : actorLabel(s.created_by || '');
    const others = [s.person_id, ...(s.people || [])].filter((x, i, a) => x && x !== selfId && a.indexOf(x) === i);
    const withLine = others.length ? others.map((x) => `<a href="${esc(personHref(x))}">${esc(personName(x) || '')}</a>`).join(', ') : '';
    const by = teller || withLine ? `<p class="sub stry-by">${teller ? `${esc(STORIES_VI.told_by)} ${esc(teller)}` : ''}${teller && withLine ? ' · ' : ''}${withLine ? `${esc(STORIES_VI.with)} ${withLine}` : ''}</p>` : '';
    return `${card(`<h3>${esc(s.title || 'Câu chuyện')}</h3>${by}${photos}${storyTextHtml(s.body || '', { full })}`, { tag: 'article', cls: 'stry' })}`;
  };
  const folded = list.length > STORY_SHOW;
  const cards = list.slice(0, STORY_SHOW).map(storyCard).join('');
  const rest = folded ? `<button type="button" class="btn ter sm" data-st-all>Xem tất cả ${list.length} câu chuyện</button><div class="stry-more" hidden>${list.slice(STORY_SHOW).map(storyCard).join('')}</div>` : '';
  const none = !list.length && all.length ? emptyState(STORIES_VI.no_match) : '';
  if (!sumCard && !all.length) return '';
  return `${sumCard}${ltags(stTags(f))}<div class="stories lifeblock">${cards}${rest}${none}</div>`;
}

// ---- event editor (dialog on the timeline, and inline in the person form). Values live in data-f attributes. ----
export function evEditorHtml(item = {}, { people = [], persons = [], id = '', page = false } = {}) {
  const v = { type: 'sinh', date_text: '', place: '', place_new: '', description: '', lunar: '', title: '', date_cal: '', ...item };
  if (item.date_kind && !v.date_text) v.date_text = formatEventDate(item);
  const chips = people.map((pid) => personChip(pid, persons)).join('');
  const photos = (item.photos || []).map((u) => photoRow(u)).join('');
  const dtId = `evx-dt-${id || 'new'}`;
  return `<div class="evx" data-evx data-id="${esc(id)}">
    <label class="fld">Loại sự kiện<select data-f="type">${EVENT_TYPE_KEYS.map((k) => `<option value="${k}" ${k === v.type ? 'selected' : ''}>${esc(typeLabel(k))}</option>`).join('')}</select></label>
    <div class="evx-title" data-tt-wrap${v.type === 'khac' ? '' : ' hidden'}>
      <label class="fld">${EVT_VI.title_label}<input data-f="title" value="${esc(v.title || '')}" maxlength="80" autocomplete="off" placeholder="${esc(EVT_VI.title_ph)}" data-tt-q></label>
      <div class="pk-res" data-tt-res></div></div>
    ${dateFieldHtml({ id: dtId, label: 'Thời gian', text: v.date_text, cal: v.date_cal || '', year: v.date_kind === 'about' && v.date_cal === 'text' ? v.date_from || '' : '', help: `<details class="evx-help"><summary aria-label="${esc(FORMS_VI.date_help_label)}">ⓘ</summary><p class="sub">${esc(DATE_HELP)}</p></details>` })}
    <label class="fld">Địa điểm<input data-f="place" value="${esc(v.place)}" autocomplete="off"></label>
    <label class="fld">Mô tả<textarea data-f="description" rows="3" maxlength="2000">${esc(v.description)}</textarea></label>
    ${moreFold(FORMS_VI.more, `${v.lunar ? `<label class="fld" data-disc-part="${esc(FORMS_VI.lunar)}">Âm lịch (tuỳ chọn)<input data-f="lunar" value="${esc(v.lunar)}" autocomplete="off"></label>` : ''}
      <label class="fld" data-disc-part="${esc(FORMS_VI.new_name)}">Tên mới (sau 2025), nếu khác<input data-f="place_new" value="${esc(v.place_new)}" autocomplete="off"></label>
      <div class="evx-people" data-disc-count="[data-pid]" data-disc-unit="${esc(FORMS_VI.unit_person)}"><span class="sub">Người liên quan</span><div class="chips" data-chips>${chips}</div>
        <input class="pk-q" type="search" placeholder="Tìm người…" autocomplete="off" aria-label="Tìm người liên quan" data-pk-q>
        <div class="pk-res" data-pk-res></div></div>
      <div class="evx-ph" data-disc-count="[data-ph]" data-disc-unit="${esc(FORMS_VI.unit_photo)}"><span class="sub">Ảnh (tối đa 10)</span><div class="evx-phs" data-phs>${photos}</div>
        <label class="btn ter sm">+ Thêm ảnh<input type="file" accept="image/*" hidden data-evx-photo></label><span class="sub" data-evx-photomsg aria-live="polite"></span></div>
      <div data-disc-count="[data-src]" data-disc-unit="${esc(FORMS_VI.unit_source)}">${sourcesAreaHtml(item.sources || [])}</div>
      <label class="fld">${esc(GOVV.reason_label)}<input data-reason maxlength="200" autocomplete="off" placeholder="${esc(GOVV.reason_ph)}"></label>`,
      discHasValue([v.lunar, v.place_new, people, item.photos || [], item.sources || []]), { disc: true })}
    <p class="err" data-evx-err role="alert" hidden></p>
    <div class="row end evx-acts${page ? ' fp-bar' : ''}"><button type="button" class="btn gh" data-evx-cancel>Hủy</button><button type="button" class="btn" data-evx-save>Lưu sự kiện</button></div>
  </div>`;
}
const personChip = (pid, persons) => { const p = persons.find((x) => x.id === pid); return tag(esc(p ? p.name : pid), { kind: 'person', x: true, attrs: `data-pid="${esc(pid)}"` }); };
// One photo of an event: a thumbnail and a remove button (the link is kept on the element).
// Uploaded photos not saved yet are shown from the device (the server serves a photo only with its record).
export const PHOTO_PREVIEW = new Map();
const photoRow = (u, preview = '') => `<div class="evx-ph1" data-ph="${esc(u)}"><img src="${esc(preview || PHOTO_PREVIEW.get(u) || u)}" alt="" loading="lazy"><button type="button" class="linkbtn" data-ph-del aria-label="Ảnh này: gỡ khỏi sự kiện">×</button></div>`;
export { photoRow };

// Reads the editor's values: { item, error }. Dates are parsed here (the server checks them again).
export function readEvx(root) {
  const g = (k) => (root.querySelector(`[data-f="${k}"]`)?.value ?? '').trim();
  const df = readDateField(root);
  if (df.error) return { error: df.error, field: df.field || 'date_text' };
  const people = [...root.querySelectorAll('[data-chips] [data-pid]')].map((el) => el.dataset.pid);
  const sources = readCites(root);
  const type = g('type');
  const item = { type, title: type === 'khac' ? g('title') : '', ...df,
    lunar: g('lunar'), place: g('place'), place_new: g('place_new'), description: root.querySelector('[data-f="description"]').value.trim(),
    people, sources, photos: [...root.querySelectorAll('[data-ph]')].map((el) => el.dataset.ph), is_preferred: true };
  return { item, reason: (root.querySelector('[data-reason]')?.value ?? '').trim() };
}

// Wires a rendered editor: chips, people picker, sources. persons: [{id, name, years}]; opts: { fam } (the family whose
// sources the picker offers: sources-ui.js).
// The family's custom names (Khác) with their use counts, most used first; [] when offline or refused.
async function titlesOf(fam) {
  try {
    const r = await fetch(`/api/events/titles?family=${encodeURIComponent(fam)}`, { cache: 'no-store' });
    if (!r.ok) return [];
    return (await r.json()).titles || [];
  } catch { return []; }
}
// Name suggestions under the field "Tên sự kiện": the names already used in the family, filtered by what is typed.
// Shown when the field is focused or typed in; a tap fills the field. Only for type Khác (the field is hidden otherwise).
function wireTitles(root, fam) {
  const wrap = root.querySelector('[data-tt-wrap]'); const q = root.querySelector('[data-tt-q]'); const res = root.querySelector('[data-tt-res]');
  const typeSel = root.querySelector('[data-f="type"]');
  let all = [];
  const paint = () => {
    const term = fold(q.value.trim()); const hits = all.filter((t) => !term || fold(t.title).includes(term)).slice(0, 8);
    res.innerHTML = hits.length ? `<p class="sub">${esc(EVT_VI.title_used)}</p>` + hits.map((t) => `<button type="button" class="pk-opt" data-tt-pick="${esc(t.title)}">${esc(t.title)}</button>`).join('') : '';
  };
  q.addEventListener('input', paint);
  q.addEventListener('focus', paint);
  q.addEventListener('blur', () => setTimeout(() => { res.innerHTML = ''; }, 150));
  res.addEventListener('mousedown', (e) => e.preventDefault()); // keep the field focused when a suggestion is tapped
  res.addEventListener('click', (e) => { const b = e.target.closest('[data-tt-pick]'); if (!b) return; q.value = b.dataset.ttPick; res.innerHTML = ''; q.focus(); });
  typeSel?.addEventListener('change', () => { wrap.hidden = typeSel.value !== 'khac'; if (!wrap.hidden) q.focus(); });
  if (fam) titlesOf(fam).then((list) => { all = list; if (document.activeElement === q) paint(); });
}
export function wireEvx(root, persons, opts = {}) {
  const res = root.querySelector('[data-pk-res]'); const q = root.querySelector('[data-pk-q]');
  const chips = root.querySelector('[data-chips]');
  if (root.querySelector('[data-tt-wrap]')) wireTitles(root, opts.fam);
  wireDateField(root);
  discWire(root);
  const paint = () => {
    const term = q.value.trim(); const have = new Set([...chips.querySelectorAll('[data-pid]')].map((x) => x.dataset.pid));
    const hits = term ? searchPeople(persons.filter((p) => !have.has(p.id)), term, { limit: 8 }) : [];
    res.innerHTML = hits.map((p) => `<button type="button" class="pk-opt" data-pick="${esc(p.id)}">${esc(p.name)}${p.years ? ` <span class="sub">${esc(p.years)}</span>` : ''}</button>`).join('')
      + (term && !hits.length ? '<p class="sub">Không thấy người nào khớp.</p>' : '');
  };
  q.addEventListener('input', paint);
  if (opts.fam) wireSources(root, { fam: opts.fam });
  root.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) { chips.insertAdjacentHTML('beforeend', personChip(pick.dataset.pick, persons)); q.value = ''; paint(); q.focus(); return; }
    const x = e.target.closest('[data-pchip-x]'); if (x) { x.closest('[data-pid]').remove(); paint(); return; }
    const pdel = e.target.closest('[data-ph-del]'); if (pdel) { pdel.closest('[data-ph]').remove(); }
  });
}

// Story editor (title, body, photo links one per line). The summary edit uses the same markup with body only.
// persons: the family's people to pick from ({id, name, years}); people: the ids already tagged. A summary tags nobody.
export function storyEditorHtml(s = {}, { summary = false, persons = [], people = [], photos = true } = {}) {
  const chips = summary ? '' : people.map((pid) => personChip(pid, persons)).join('');
  const tags = summary ? '' : `<div class="evx-people"><span class="sub">${esc(STORIES_VI.tag_label)}</span><div class="chips" data-chips>${chips}</div>
      <input class="pk-q" type="search" placeholder="Tìm người…" autocomplete="off" aria-label="${esc(STORIES_VI.tag_label)}" data-pk-q>
      <div class="pk-res" data-pk-res></div><p class="sub">${esc(STORIES_VI.tag_hint)}</p></div>`;
  return `<div class="evx" data-stx data-kind="${summary ? 'tom_tat' : 'chuyen'}">`
    + (summary ? '' : `<label class="fld">Tiêu đề<input data-s="title" value="${esc(s.title || '')}" maxlength="300" autocomplete="off"></label>`)
    + `<label class="fld">Nội dung<textarea data-s="body" rows="${summary ? 8 : 6}" maxlength="20000">${esc(s.body || '')}</textarea></label>`
    + tags
    + (summary || !photos ? '' : `<label class="fld">Link ảnh (mỗi dòng một link)<textarea data-s="photos" rows="2">${esc((s.photos || []).join('\n'))}</textarea></label>`)
    + (summary ? '' : moreFold(FORMS_VI.more, `<label class="fld">${esc(GOVV.reason_label)}<input data-s="reason" maxlength="200" autocomplete="off" placeholder="${esc(GOVV.reason_ph)}"></label>`, false, { disc: true }))
    + `<p class="err" data-evx-err role="alert" hidden></p><div class="row end evx-acts"><button type="button" class="btn gh" data-evx-cancel>Hủy</button><button type="button" class="btn" data-stx-save>Lưu</button></div></div>`;
}
export function readStx(root) {
  const body = root.querySelector('[data-s="body"]').value.trim();
  const titleEl = root.querySelector('[data-s="title"]'); const photosEl = root.querySelector('[data-s="photos"]');
  const people = [...root.querySelectorAll('[data-chips] [data-pid]')].map((el) => el.dataset.pid);
  return { kind: root.dataset.kind === 'tom_tat' ? 'tom_tat' : 'chuyen', title: titleEl ? titleEl.value.trim() : 'Câu chuyện đời', body,
    photos: photosEl ? photosEl.value.split('\n').map((x) => x.trim()).filter(Boolean) : [], people, reason: (root.querySelector('[data-s="reason"]')?.value ?? '').trim() };
}

