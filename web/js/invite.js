// Per-person invite links. Thành viên & quyền: "Tạo liên kết mời" (the result sheet with the link, a QR and share), the
// "Liên kết mời" list with Thu hồi, grouped by family. The page #/moi/<token>: a guest sees who is invited where, signs in
// with Google, and the token is redeemed after the sign-in (kept in sessionStorage across the redirect, never in a URL
// query). The server does the rules (server/invite-rules.js, server/invites.js); this file shows them.
import * as S from './store.js';
import { sheet, KEEP, toast, emptyState, card, tag, fmtDate, familyCrest } from './ui.js';
import { confirmDanger } from './danger.js';
import { esc } from './model.js';

const ROLE_NAME = { member: 'Thành viên', editor: 'Biên tập viên' };
const STATUS_TONE = { active: 'green', expired: 'gray', revoked: 'red', used: 'yellow' };
const NOTE = 'Liên kết chỉ hiện một lần. Ai có liên kết đều vào được — chỉ gửi riêng cho người này.';
const GONE = 'Liên kết mời đã hết hạn hoặc bị thu hồi — xin ban quản trị gửi liên kết mới.';
const KEY = 'gp-invite-token';
const DAYS = [7, 30, 90];

// ---- Thành viên & quyền: create ----
// fams: [{ id, name }] the families the admin can pick from; def: the one selected first; onDone: after a link is made.
export function createInviteSheet({ fams, def, onDone }) {
  if (!fams.length) return;
  const pick = fams.find((f) => f.id === def) || fams[0];
  const famField = fams.length > 1 ? `<label class="fld">Dòng họ<select name="fam">${fams.map((f) => `<option value="${esc(f.id)}" ${f.id === pick.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>` : '';
  sheet(`<h2>Tạo liên kết mời</h2>
    <p class="sub">Dành cho một người cụ thể. Đặt tên gợi nhớ để biết liên kết này gửi cho ai.</p>
    ${famField}
    <label class="fld">Tên gợi nhớ<input name="label" required maxlength="60" autocomplete="off" placeholder="Ví dụ: Chú Ba"></label>
    <label class="fld">Vai trò<select name="role"><option value="member" selected>Thành viên</option><option value="editor">Biên tập viên</option></select></label>
    <fieldset class="fset"><legend>Hết hạn sau</legend>${DAYS.map((d) => `<label class="radio"><input type="radio" name="days" value="${d}" ${d === 30 ? 'checked' : ''}> ${d} ngày</label>`).join('')}</fieldset>
    <label class="fld">Số lần dùng (tối đa 20, ví dụ cho buổi họ)<input name="max_uses" type="number" inputmode="numeric" min="1" max="20" step="1" value="1" required></label>
    <div class="row end"><button type="button" class="btn gh" data-cancel>Hủy</button><button class="btn">Tạo liên kết</button></div>`,
  async (f, d) => {
    const famId = String(f.get('fam') || pick.id);
    const fam = fams.find((x) => x.id === famId) || pick;
    const body = { label: String(f.get('label') || '').trim(), role: String(f.get('role') || 'member'), days: Number(f.get('days') || 30), max_uses: Number(f.get('max_uses')) };
    const j = await S.createInvite(body, fam.id);
    showResult(d, j, body, fam.name);
    onDone?.();
    return KEEP;
  });
}

// The result: the link (shown once), the QR from the server, Sao chép and Chia sẻ.
function showResult(d, j, body, famName) {
  const form = d.querySelector('form');
  const url = j.url;
  form.innerHTML = `<h2>Liên kết mời</h2>
    <p class="sub">${esc(body.label)} · ${esc(ROLE_NAME[body.role])} · dùng tối đa ${body.max_uses} lần · hết hạn ${esc(fmtDate(j.invite.expires_at))}</p>
    <p class="sub inv-note"><b>${esc(NOTE)}</b></p>
    <label class="fld">Liên kết<input id="inv-link" readonly value="${esc(url)}" aria-label="Liên kết mời"></label>
    <div class="inv-qr" role="img" aria-label="Mã QR của liên kết mời">${j.qr_svg}</div>
    <p class="err" id="inv-err" hidden></p>
    <div class="row end">
      <button type="button" class="btn ter" id="inv-copy">Sao chép</button>
      ${typeof navigator.share === 'function' ? '<button type="button" class="btn ter" id="inv-share">Chia sẻ</button>' : ''}
      <button type="button" class="btn" id="inv-done">Xong</button>
    </div>`;
  const err = (m) => { const p = form.querySelector('#inv-err'); p.hidden = false; p.textContent = m; };
  form.querySelector('#inv-done').addEventListener('click', () => { d.close(); d.remove(); });
  form.querySelector('#inv-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(url); toast('Đã sao chép liên kết'); }
    catch { const i = form.querySelector('#inv-link'); i.select(); if (document.execCommand?.('copy')) toast('Đã sao chép liên kết'); else err('Chưa sao chép được. Chọn và sao chép liên kết ở trên.'); }
  });
  form.querySelector('#inv-share')?.addEventListener('click', async () => {
    try { await navigator.share({ title: `Lời mời vào ${famName}`, text: `${body.label}: mời bạn vào ${famName}`, url }); }
    catch (x) { if (x?.name !== 'AbortError') err('Chưa chia sẻ được. Dùng Sao chép.'); }
  });
}

// ---- Thành viên & quyền: the list ----
export function invitesHtml(items, famId = '') {
  if (!items.length) return emptyState('Chưa có liên kết mời nào.');
  return items.map((x) => card(`<div class="pq-h"><div class="grow"><span class="mname">${esc(x.label)}</span>
      <span class="sub">${esc(ROLE_NAME[x.role] || x.role)} · tạo bởi ${esc(x.created_by || '')} · ${esc(fmtDate(x.created_at))}</span></div>
      ${tag(esc(x.status_label), { tone: STATUS_TONE[x.status] || '' })}</div>
    <p class="sub">Đã dùng ${Number(x.uses)}/${Number(x.max_uses)} · hết hạn ${esc(fmtDate(x.expires_at))}${x.revoked_at ? ` · thu hồi ${esc(fmtDate(x.revoked_at))}` : ''}</p>
    ${x.status === 'active' ? `<div class="row end"><button class="btn ter sm" type="button" data-inv-revoke="${Number(x.id)}" data-inv-fam="${esc(famId)}" data-label="${esc(x.label)}">Thu hồi</button></div>` : ''}`, { tag: 'article', cls: 'hl pq' })).join('');
}
// Loads the lists into `box`: one family (its heading), or every family given, one group each. Revoke asks first.
// The link itself is never shown again.
export async function loadInvites(box, fams) {
  if (!box) return;
  const group = (f) => `<section class="stack inv-group" data-fam="${esc(f.id)}"><h2 class="keep">Liên kết mời · ${esc(f.name)}</h2><div class="inv-list"><p class="sub">Đang tải…</p></div></section>`;
  box.innerHTML = `<p class="sub">Liên kết chỉ hiện một lần khi tạo. Cần gửi lại thì tạo liên kết mới.</p>${fams.map(group).join('')}`;
  const paint = async () => {
    await Promise.all(fams.map(async (f) => {
      const list = box.querySelector(`.inv-group[data-fam="${CSS.escape(f.id)}"] .inv-list`); if (!list) return;
      try { const j = await S.listInvites(f.id); list.innerHTML = invitesHtml(j.items || [], f.id); }
      catch (e) { list.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    }));
  };
  box.onclick = (e) => {
    const b = e.target.closest('[data-inv-revoke]'); if (!b) return;
    confirmDanger({ title: `Thu hồi liên kết “${b.dataset.label}”?`, lose: 'Ai đang giữ liên kết này sẽ không vào được nữa.', restore: 'Có thể tạo liên kết mới sau.', confirm: 'Thu hồi',
      onConfirm: async () => { try { await S.revokeInvite(Number(b.dataset.invRevoke), b.dataset.invFam); toast('Đã thu hồi liên kết'); } catch (x) { toast(x.message); } paint(); } });
  };
  await paint();
}

// ---- #/moi/<token>: the guest page ----
// The link is kept in sessionStorage only while the Google sign-in is away (set on the button's click, read on the
// return to #moi, removed once it is used or refused). Storage can be unavailable (a private window): then the page
// asks for the sign-in again with the link, which is the same thing the person sees anyway.
const readToken = () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
const dropToken = () => { try { sessionStorage.removeItem(KEY); } catch { /* nothing kept */ } };
const keepToken = (t) => { try { sessionStorage.setItem(KEY, t); } catch { /* private window: the sign-in returns without the link */ } };
// The family header: its crest and name, as on the private landing.
const famHead = (f) => `<div class="inv-head">${familyCrest({ id: f.fam, name: f.family, han: f.han, has_emblem: f.has_emblem, emblem_v: f.emblem_v }, 'md')}<span class="inv-fam">${esc(f.family)}</span></div>`;
const gonePage = (join, msg = GONE) => `<h1 class="keep">Liên kết mời không dùng được</h1><p class="sub">${esc(msg)}</p>
  ${join ? `<p><a class="btn inv-go" href="${esc(join)}">Xin tham gia</a></p>` : ''}`;
// What the page shows is kept, so the app can repaint it (it shows its own skeleton while it loads).
const paint = (main, view) => { main.innerHTML = `<div class="succ-page inv-page">${view.html}</div>`; view.bind?.(main); };

// One decision per link on screen: a repeated call (the app re-renders on its own requests) repaints the same view,
// it does not ask the server again and does not take a stored link twice.
let shown = null; // { tok, main, fromStorage, view, p }
export function invitePage(main, token, { googleUrl, famHref }) {
  const tok = token || readToken();
  if (shown && shown.main === main && (shown.tok === tok || (!token && shown.fromStorage))) {
    if (shown.view) paint(main, shown.view); else paint(main, { html: '<h1 class="keep">Lời mời vào dòng họ</h1><p class="sub">Đang mở…</p>' });
    return shown.p;
  }
  const st = { tok, main, fromStorage: !token, view: null };
  shown = st;
  st.p = decide(st, tok, !token, { googleUrl, famHref });
  return st.p;
}
function show(st, view) { st.view = view; paint(st.main, view); }
async function decide(st, tok, fromStorage, { googleUrl, famHref }) {
  paint(st.main, { html: '<h1 class="keep">Lời mời vào dòng họ</h1><p class="sub">Đang mở…</p>' });
  if (!tok) return show(st, { html: gonePage('') });
  let info;
  try { info = await S.peekInvite(tok); } catch { dropToken(); return show(st, { html: gonePage('') }); }
  const join = famHref(info.fam, 'join');
  if (info.status !== 'active') { dropToken(); return show(st, { html: gonePage(join) }); }
  const who = `<p><b>${esc(info.label)}</b> được mời vào <b>${esc(info.family)}</b> với vai trò <b>${esc(ROLE_NAME[info.role] || info.role)}</b>.</p>`;
  if (!S.signedIn()) {
    return show(st, { html: `${famHead(info)}<h1 class="keep">Lời mời vào dòng họ</h1>${who}
      <p><a class="btn inv-go" id="inv-login" href="${esc(googleUrl('moi'))}">Đăng nhập để nhận lời mời</a></p>`,
    bind: (m) => m.querySelector('#inv-login')?.addEventListener('click', () => keepToken(tok)) });
  }
  // Signed in: the link that came back from the sign-in is redeemed at once; a direct visit waits for the button.
  if (fromStorage) { dropToken(); return redeem(st, tok, info, famHref); }
  return show(st, { html: `${famHead(info)}<h1 class="keep">Lời mời vào dòng họ</h1>${who}<p><button class="btn inv-go" type="button" id="inv-take">Nhận lời mời</button></p>`,
    bind: (m) => m.querySelector('#inv-take')?.addEventListener('click', () => redeem(st, tok, info, famHref)) });
}
async function redeem(st, tok, info, famHref) {
  let r;
  try { r = await S.redeemInvite(tok); dropToken(); }
  catch (x) { dropToken(); return show(st, { html: gonePage(famHref(info.fam, 'join'), x.message || GONE) }); }
  const to = `<p><a class="btn inv-go" href="${esc(famHref(r.fam, 'tree'))}">Mở ${esc(r.family)}</a></p>`;
  if (r.already) return show(st, { html: `<h1 class="keep">Bạn đã là thành viên</h1><p>Bạn đã là thành viên của ${esc(r.family)}. Không có gì thay đổi.</p>${to}` });
  return show(st, { html: `<h1 class="keep">Chào mừng bạn</h1><p>Bạn đã vào ${esc(r.family)} với vai trò ${esc(ROLE_NAME[r.role] || r.role)}.</p>${to}` });
}
