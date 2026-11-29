// App 2b: a family on its own domain. Managers set the domain; the card then shows the exact DNS TXT record to add and a
// "Kiểm tra" button (POST /api/families/:ref/domain/verify). The server is the authority; this card only asks it.
// Copy: domain-vi.js (generated from the copy JSON). Routing the domain on the server is a separate, operator step.
import { DOMAIN_VI as V } from './domain-vi.js';
import { esc } from './model.js';
import { section, toast } from './ui.js';

const when = (iso) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const statusOf = (f) => (f.domain_verified_at ? V.status_ok.replace('{t}', when(f.domain_verified_at)) : V.status_none);

// The card for Cài đặt dòng họ. admin: a manager (owner or admin) sees the form, the record and the check.
export function domainCard(f, admin) {
  const dom = f.custom_domain || '';
  const body = admin
    ? `<form id="fdomain" class="form-stack">
        <label class="fld">${esc(V.label)}<input name="domain" value="${esc(dom)}" maxlength="253" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="giaphadoan.vn"></label>
        <p class="sub">${esc(V.help)}</p>
        <p class="sub">${esc(V.example)}</p>
        <div class="row end"><button class="btn">${esc(V.save)}</button></div><p class="err" hidden></p></form>
      ${dom && f.domain_token ? `<div class="dom-rec">
        <p><b>${esc(V.record_title)}</b></p>
        <dl>
          <dt>${esc(V.record_type)}</dt><dd>TXT</dd>
          <dt>${esc(V.record_name)}</dt><dd><code>${esc('_giapha.' + dom)}</code></dd>
          <dt>${esc(V.record_value)}</dt><dd><code>${esc('giapha-verify=' + f.domain_token)}</code></dd>
        </dl>
        <p class="sub">${esc(V.route_hint)}</p>
        <p class="sub">${esc(V.operator_note)}</p>
        <div class="row end"><button type="button" class="btn sm" id="dom-check">${esc(V.check)}</button></div>
      </div>` : ''}
      ${dom ? `<p class="sub" id="dom-status">${esc(statusOf(f))}</p>` : ''}`
    : `${dom ? `<p><code>${esc(dom)}</code></p><p class="sub">${esc(statusOf(f))}</p>` : `<p class="sub">${esc(V.no_domain)}</p>`}
      <p class="sub">${esc(V.only_managers)}</p>`;
  return section(V.label, body, { variant: 'card', attrs: 'id="fdom"' });
}

// patch(slug, body) saves (store.patchFamily); reload() fetches the family again and redraws.
export function wireDomain(main, slug, { patch, reload }) {
  const form = main.querySelector('#fdomain');
  if (form) form.onsubmit = async (e) => {
    e.preventDefault(); const fd = new FormData(form); const err = form.querySelector('.err');
    const v = String(fd.get('domain') || '').trim();
    try { await patch(slug, { custom_domain: v }); toast(v ? V.saved : V.cleared); await reload(); }
    catch (x) { err.hidden = false; err.textContent = x.message; }
  };
  const btn = main.querySelector('#dom-check');
  if (btn) btn.onclick = async () => {
    btn.disabled = true; toast(V.checking);
    try {
      const r = await fetch(`/api/families/${encodeURIComponent(slug)}/domain/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || V.error);
      toast(j.verified ? V.ok : (V[j.reason] || V.error));
      await reload();
    } catch (x) { toast(x.message); btn.disabled = false; }
  };
}
