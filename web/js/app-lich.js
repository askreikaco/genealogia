// Lazy chunk of app.js (loaded on first use, see CHUNKS in app.js). Moved as is; it reads the app's shared helpers
// and state from app.js (live bindings).
import * as S from './store.js';
import { nameOf } from './hidden.js';
import * as NW from './news.js';
import { mergeLich, dayMs } from './lich-merge.js';
import { rank, gioOf, esc } from './model.js';
import { nextAnniversary } from './lunar.js';
import { emptyState, iconButton, toolbar, addBtn, ltags, fpanel, setUntag, deviceNote, tag, card } from './ui.js';
import { personItem } from './person-item.js';
import { $, M, famChipIf, famSelect, fold, follows, hf, inLaw, isFollow, main, multiFam, ph, render, route, soonBanner } from './app.js';

export const setGioAll = (v) => { S.setPrefs({ filters: { ...S.getPrefs().filters, gio_all: v } }); render(); };
export function gio() {
  const now = new Date();
  const f = follows(); const mine = f.length && S.getPrefs().filters?.gio_all !== '1';
  const fam = S.curFamily(); const feed = !S.isAll() && S.isMember();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const items = M.all.map((p) => { const g = gioOf(p.data); if (!g) return null; const at = nextAnniversary(g.d, g.m, now); return at ? { id: p.id, p, g, at: at.getTime(), day: at } : null; })
    .filter(Boolean).filter((x) => !mine || f.includes(x.p.id));
  const posts = feed ? (NW.cached(fam)?.posts || []) : [];
  const gath = posts.filter((p) => p.kind === 'gathering' && p.starts_at && dayMs(p.starts_at) >= today).map((p) => ({ id: p.id, at: dayMs(p.starts_at), p }));
  const rows = mergeLich(items, gath, 'all');
  const kind = NW.kindNow();
  const days = (t) => Math.round((t - today) / 864e5);
  const fmt = (t) => t.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' });
  setUntag(() => setGioAll('1'));
  main.innerHTML = `<h1>Lịch</h1>${soonBanner()}
  ${feed ? NW.topCardsHtml(fam, hf, S.getPrefs) : ''}
  ${toolbar({ id: 'gq', ph: 'Tìm tên hoặc ngày (ví dụ 3/8)', active: mine ? 1 : 0, quick: `<select id="gallq" aria-label="Hiển thị"><option value="0" ${mine ? 'selected' : ''} ${f.length ? '' : 'disabled'}>★ Người tôi theo dõi (${f.length})</option><option value="1" ${mine ? '' : 'selected'}>Cả họ</option></select>`, add: addBtn('data-add="gio"', 'Thêm người đã khuất') })}
  ${NW.chipsHtml()}
  ${ltags(mine ? [['mine', '★ Người tôi theo dõi (' + f.length + ')']] : [])}
  ${fpanel(`<fieldset class="fset"><legend>Hiển thị</legend><label class="radio"><input type="radio" name="gall" data-gioall="0" ${mine ? 'checked' : ''} ${f.length ? '' : 'disabled'}> ★ Người tôi theo dõi (${f.length})</label><label class="radio"><input type="radio" name="gall" data-gioall="1" ${mine ? '' : 'checked'}> Cả họ</label></fieldset>`)}
  <p class="sub">☆ Theo dõi để nhận nhắc giỗ. Ngày âm lịch tự đổi theo từng năm.</p>
  ${S.signedIn() ? '' : deviceNote(S.myAccount().google)}
  ${feed ? '<div id="calcard"></div>' : ''}
  ${items[0] ? `${card(`<div class="sub">Gần nhất · còn ${days(items[0].at)} ngày</div><h2><a class="plink" href="${ph(items[0].p, `person/${items[0].p.id}`)}">Giỗ ${esc(rank(items[0].p.data))} ${esc(items[0].p.data.name)}</a></h2><div class="sub">${items[0].g.label} âm lịch · ${fmt(items[0].day)}</div><div class="row wrap"><button class="btn sm" id="ics">Thêm vào lịch</button><button class="btn ter sm" id="share">Gửi cả họ</button></div>`, { cls: 'hl' })}` : ''}
  ${card(`${rows.map((r) => (r.k === 'gath' ? NW.gatheringRow(r.p, hf, today, kind !== 'all' && kind !== 'gath')
    : `<div class="gior" data-k="gio"${kind !== 'all' && kind !== 'gio' ? ' hidden' : ''} data-q="${esc(fold(rank(r.p.data) + ' ' + r.p.data.name + ' ' + r.g.label + ' ' + (r.p.data.spouse_of ? 'dau re' : '')))}"><a class="li gio" href="${ph(r.p, `person/${r.p.id}`)}"><span class="date"><b>${r.g.label}</b><span>ÂL</span></span><span class="grow"><b>${esc(rank(r.p.data))} ${esc(r.p.data.name)}</b> ${tag(`Giỗ`, { sm: true })}${famChipIf(r.p)}<span class="sub">${r.p.data.spouse_of ? esc(inLaw(r.p)) : 'Đời ' + r.p.data.gen} · ${fmt(r.day)} · còn ${days(r.at)} ngày</span></span></a>${iconButton({ icon: isFollow(r.p.id) ? 'starOn' : 'star', label: `${isFollow(r.p.id) ? 'Bỏ theo dõi' : 'Theo dõi'} giỗ ${r.p.data.name}`, size: 22, attrs: `data-follow="${r.p.id}" aria-pressed="${isFollow(r.p.id)}"` })}</div>`)).join('')}`)}`;
  $('#gallq')?.addEventListener('change', (e) => setGioAll(e.target.value));
  if (feed) NW.fillCalCard(main, fam, f);
  if (feed && !NW.cached(fam)) NW.loadPosts(fam).then(() => { if (route().view === 'lich') render(); }, () => {});
}

// ---------- needs info ----------
export function verify() {
  const rows = M.all.filter((p) => p.data.verify);
  const kind = (v) => /tên/i.test(v) ? 'ten' : /con cháu/i.test(v) ? 'con' : /thông tin/i.test(v) ? 'tt' : 'khac';
  const K = [['ten', 'Thiếu tên'], ['tt', 'Thiếu thông tin'], ['con', 'Thiếu con cháu'], ['khac', 'Khác']];
  const st = verify.st || (verify.st = { k: '', q: '', fam: '' });
  const show = rows.filter((p) => (!st.fam || p.fam === st.fam) && (!st.k || kind(p.data.verify) === st.k) && (!st.q || fold(rank(p.data) + ' ' + p.data.name + ' ' + p.data.verify).includes(st.q)));
  const setKind = (k) => { st.k = k; render(); };
  const quick = `<select id="vkq" aria-label="Loại">${[['', 'Tất cả loại'], ...K].map(([k, l]) => `<option value="${k}" ${st.k === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  main.innerHTML = `<h1>Cần bổ sung</h1>${toolbar({ id: 'vq', ph: 'Tìm tên hoặc nội dung cần bổ sung', val: st.qRaw || '', active: (st.k ? 1 : 0) + (st.fam ? 1 : 0), quick: quick + (multiFam() ? famSelect('vfam', st.fam) : '') })}
  ${ltags([st.fam && ['fam', 'Dòng họ: ' + S.familyLabel(st.fam)], st.k && ['k', K.find((x) => x[0] === st.k)[1]]].filter(Boolean))}
  <p class="sub lcount">${show.length}${show.length !== rows.length ? ' / ' + rows.length : ''} chỗ còn thiếu</p>
  ${fpanel(`<fieldset class="fset"><legend>Loại</legend>${[['', 'Tất cả'], ...K].map(([k, l]) => `<label class="radio"><input type="radio" name="vk" value="${k}" ${st.k === k ? 'checked' : ''}> ${l} (${rows.filter((p) => !k || kind(p.data.verify) === k).length})</label>`).join('')}</fieldset>`)}
  ${card(`${show.map((p) => personItem({ rank: rank(p.data), name: nameOf(p.data), sex: p.data.sex }, { href: ph(p, `person/${p.id}`), badge: famChipIf(p), sub: esc(p.data.verify) })).join('') || emptyState('Không có mục nào.')}`)}`;
  $('#vq').oninput = (e) => { clearTimeout(verify.t); verify.t = setTimeout(() => { st.qRaw = e.target.value; st.q = fold(e.target.value).trim(); render(); const i = $('#vq'); i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); }, 200); };
  $('#vkq')?.addEventListener('change', (e) => setKind(e.target.value));
  $('#vfam')?.addEventListener('change', (e) => { st.fam = e.target.value; render(); });
  main.querySelectorAll('input[name=vk]').forEach((r) => { r.onchange = () => setKind(r.value); });
  setUntag((k) => { if (k === 'fam') st.fam = ''; else if (k === '*') { st.fam = ''; st.k = ''; } else st.k = ''; render(); });
}
