// Nhận quản lý rule engine: every transition of a tree claim (grant, reject, moderation removal, trial end) and the
// sweep that applies the due ones. Pure decisions are in claim-rules.js; this file writes. Each transition writes
// claim_events (who, rule, when), family_history (field 'quan_ly') and in-app notices; mails go out after commit.
// Rows are locked with `for update skip locked`, so two sweeps (the hourly timer, a lazy read) never apply one claim twice.
'use strict';
const { famPath } = require('./fam-url');
const CR = require('./claim-rules');
const PM = require('./person-managers');
const FG = require('./fed-grace'); // F1c: a granted claim on an orphaned copy makes it editable
const FL = require('./fed-links'); // F3: a link with a side on another server (remote-aware acceptance, the answer back)

const num = (v) => (v == null ? null : Number(v));
// A claim row with its timestamps as epoch ms (null when unset).
const SELECT_CLAIM = `*, (extract(epoch from notice_until) * 1000)::float8 as notice_ms, (extract(epoch from vote_until) * 1000)::float8 as vote_ms,
  (extract(epoch from trial_until) * 1000)::float8 as trial_ms, (extract(epoch from granted_at) * 1000)::float8 as granted_ms`;
// SQL for an epoch-ms instant (numbers only, from the server clock).
const at = (ms) => `to_timestamp(${Number(ms)}::float8 / 1000.0)`;
const normRow = (c) => c && ({ ...c, notice_ms: num(c.notice_ms), vote_ms: num(c.vote_ms), trial_ms: num(c.trial_ms), granted_ms: num(c.granted_ms) });

function create({ pool, mail, T, publicUrl }) {
  const histRow = (q, famId, field, oldV, newV, by) => q.query(
    'insert into family_history (family_id, field, old_value, new_value, by_user) values ($1,$2,$3,$4,$5)', [famId, field, oldV, newV, by]);
  const event = (q, claimId, by, rule, note) => q.query('insert into claim_events (claim_id, by_user, rule, note) values ($1,$2,$3,$4)', [claimId, by, rule, note]);

  // In-app notices are written inside the transaction; mails are returned and sent after commit (sendAfter).
  async function notify(q, famId, emails, body) {
    for (const e of emails) await q.query('insert into notices (email, family_id, kind, body) values ($1,$2,$3,$4)', [e, famId, 'claim', body]);
  }
  async function sendAfter(after) {
    if (!after) return;
    for (const m of after) await mail.send(pool, { familyId: m.familyId, kind: 'tree_claim', to: m.to, subject: m.subject, html: m.html, text: m.text }).catch(() => {});
  }

  // Put the claimant's membership back as it was before the grant (a recall or a removal).
  async function revert(q, c, by) {
    if (c.scope === 'person') { // a profile claim: the manager row goes (a row that was there before the claim stays)
      if (c.prior_status !== 'kept') await q.query('delete from person_managers where family_id = $1 and person_id = $2 and email = $3', [c.family_id, c.person_id, c.claimant_email]);
      return;
    }
    const rev = CR.revertChange({ role: c.prior_role, status: c.prior_status });
    if (rev.role) await q.query("update members set role = $3, status = $4 where family_id = $1 and email = $2", [c.family_id, c.claimant_email, rev.role, rev.status]);
    else await q.query("update members set status = 'removed' where family_id = $1 and email = $2", [c.family_id, c.claimant_email]);
    await histRow(q, c.family_id, 'quan_ly', 'owner', rev.role || 'bỏ', by);
  }
  const ownerMails = async (q, famId, exclude) => (await q.query(
    "select email from members where family_id = $1 and role = 'owner' and status = 'active' and email not like '%.invalid' and email <> $2", [famId, exclude])).rows.map((r) => r.email);

  // A grant: the claimant becomes an owner (Người quản lý) for the trial. Once only: a grant after a vote held during
  // the trial keeps the membership it already has and just records the vote.
  async function grant(q, c, rule, note) {
    if (c.scope === 'person') return grantPerson(q, c, rule, note);
    await FG.unlockForClaim(q, c.family_id);
    const by = `rule:${rule}`;
    const fam = (await q.query('select id, uid, slug, name from families where id = $1', [c.family_id])).rows[0];
    const who = c.claimant_name || c.claimant_email;
    const after = [];
    if (c.granted_ms == null) {
      const existing = (await q.query('select id, role, status from members where family_id = $1 and email = $2 for update', [c.family_id, c.claimant_email])).rows[0] || null;
      const ch = CR.grantChange(existing);
      if (existing) await q.query("update members set role = 'owner', status = 'active', approved_by = $2, approved_at = now() where id = $1", [existing.id, by]);
      else await q.query("insert into members (email, name, family_id, role, status, approved_by, approved_at) values ($1,$2,$3,'owner','active',$4,now())",
        [c.claimant_email, c.claimant_name || null, c.family_id, by]);
      await q.query('update tree_claims set prior_role = $2, prior_status = $3 where id = $1', [c.id, existing ? existing.role : null, existing ? existing.status : null]);
      await histRow(q, c.family_id, 'quan_ly', ch.from ? ch.from.role : null, `người quản lý: ${who}`, by);
    }
    await q.query(`update tree_claims set status = 'approved', granted_at = coalesce(granted_at, ${at(Date.now())}), granted_by = $2,
      decided_at = now(), decided_by = $3, trial_until = coalesce(trial_until, ${at(Date.now() + CR.TRIAL_MS)}) where id = $1`, [c.id, rule, by]);
    await event(q, c.id, by, rule, note || '');
    if (c.granted_ms == null) {
      const url = famPath(publicUrl(), fam, 'tree');
      const m = T.treeClaimDecided({ family: fam.name, approved: true, url });
      await notify(q, c.family_id, [c.claimant_email], m.subject);
      after.push({ familyId: c.family_id, to: c.claimant_email, subject: m.subject, html: m.html, text: m.text });
      const om = T.treeOwnerAdded({ family: fam.name, name: who, url });
      const others = (await ownerMails(q, c.family_id, c.claimant_email)).filter((e) => e !== c.claimant_email);
      await notify(q, c.family_id, others, om.subject);
      for (const o of others) after.push({ familyId: c.family_id, to: o, subject: om.subject, html: om.html, text: om.text });
    }
    return after;
  }

  const personLabel = async (q, c) => ((await q.query('select data->>\'name\' as name from persons where id = $1', [c.person_id])).rows[0] || {}).name || c.person_id;
  // A profile claim granted: the claimant manages that person (person_managers). A self claim is for good; a descendant
  // claim is a 12-month trial (trial_until on the row, which ends the row's rights). A manager row that was already
  // there (added by an editor) is kept as it is and the claim records that, so a recall does not remove it.
  async function grantPerson(q, c, rule, note) {
    await FG.unlockForClaim(q, c.family_id);
    const by = `rule:${rule}`;
    const nowMs = Date.now();
    const fam = (await q.query('select id, uid, slug, name from families where id = $1', [c.family_id])).rows[0];
    const trialMs = CR.personTrialUntil(c.kind, nowMs); // null for a self claim
    const trialSql = trialMs == null ? 'null' : `coalesce(trial_until, ${at(trialMs)})`;
    if (c.granted_ms == null) {
      const cur = (await q.query(`select kind, (trial_until is null or trial_until > now()) as active from person_managers
        where family_id = $1 and person_id = $2 and email = $3 for update`, [c.family_id, c.person_id, c.claimant_email])).rows[0];
      if (cur && cur.kind === 'manual' && cur.active) await q.query('update tree_claims set prior_status = $2 where id = $1', [c.id, 'kept']);
      else await q.query(`insert into person_managers (family_id, person_id, email, added_by, kind, trial_until, granted_by) values ($1,$2,$3,$4,$5,${trialMs == null ? 'null' : at(trialMs)},$6)
        on conflict (family_id, person_id, email) do update set kind = excluded.kind, trial_until = excluded.trial_until, granted_by = excluded.granted_by, added_by = excluded.added_by`,
        [c.family_id, c.person_id, c.claimant_email, by, c.kind, by]);
    }
    await q.query(`update tree_claims set status = 'approved', granted_at = coalesce(granted_at, ${at(nowMs)}), granted_by = $2,
      decided_at = now(), decided_by = $3, trial_until = ${trialSql} where id = $1`, [c.id, rule, by]);
    await event(q, c.id, by, rule, note || '');
    const after = [];
    if (c.granted_ms == null) {
      const m = T.personClaimDecided({ person: await personLabel(q, c), approved: true, url: famPath(publicUrl(), fam, `person/${c.person_id}`) });
      await notify(q, c.family_id, [c.claimant_email], m.subject);
      after.push({ familyId: c.family_id, to: c.claimant_email, subject: m.subject, html: m.html, text: m.text });
    }
    return after;
  }

  // A rejection: a claim that was in its trial takes the membership back; the claim is closed (rejected).
  async function reject(q, c, rule, note) {
    const by = `rule:${rule}`;
    const fam = (await q.query('select id, uid, slug, name from families where id = $1', [c.family_id])).rows[0];
    if (c.granted_ms != null) await revert(q, c, by);
    await q.query(`update tree_claims set status = 'rejected', decided_at = now(), decided_by = $2, decision_note = $3, trial_until = null where id = $1`, [c.id, by, note || '']);
    await event(q, c.id, by, rule, note || '');
    const m = c.scope === 'person'
      ? T.personClaimDecided({ person: await personLabel(q, c), approved: false, reason: note || '', url: famPath(publicUrl(), fam, 'tree') })
      : T.treeClaimDecided({ family: fam.name, approved: false, reason: note || '', url: famPath(publicUrl(), fam, 'tree') });
    await notify(q, c.family_id, [c.claimant_email], m.subject);
    return [{ familyId: c.family_id, to: c.claimant_email, subject: m.subject, html: m.html, text: m.text }];
  }

  // Count the vote: only votes of people who are stakeholders now (active members, the claimant, the objectors).
  async function tally(q, c) {
    const members = (await q.query("select email from members where family_id = $1 and status = 'active'", [c.family_id])).rows.map((r) => r.email);
    if (c.scope === 'person') members.push(...(await PM.activeOf(q, c.family_id, c.person_id)).map((m) => m.email)); // the person's managers vote too
    const objectors = (await q.query("select objector_email from claim_objections where claim_id = $1 and status = 'open'", [c.id])).rows.map((r) => r.objector_email);
    const votes = (await q.query('select voter_email, choice from claim_votes where claim_id = $1', [c.id])).rows;
    const eligible = votes.filter((v) => CR.eligibleVoter({ email: v.voter_email, claimant: c.claimant_email, objectors, members }));
    return CR.tally(eligible.map((v) => v.choice));
  }

  // A moderation removal (app admin; illegal or privacy). A granted claim also loses its membership. Not a vote.
  async function remove(admin, id, reason, note, nowMs = Date.now()) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const c = normRow((await client.query(`select ${SELECT_CLAIM} from tree_claims where id = $1 for update`, [id])).rows[0]);
      const bad = CR.removeBlock({ claim: c, reason });
      if (bad) throw Object.assign(new Error(bad), { status: c ? 409 : 404 });
      if (c.granted_ms != null) await revert(client, c, `admin:${admin}`);
      await client.query(`update tree_claims set status = 'removed', decided_at = ${at(nowMs)}, decided_by = $2, decision_note = $3, trial_until = null where id = $1`, [id, admin, reason]);
      await event(client, id, admin, 'moderation', note || '');
      await client.query('commit');
      return { ok: true, claim: c };
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }

  // Apply every due transition. Returns counts. Safe to run again at any time, and in parallel.
  async function settleClaims(nowMs = Date.now()) {
    const out = { granted: 0, rejected: 0, trial_ended: 0 };
    const ids = (await pool.query(`select id from tree_claims where
      (status = 'notice' and notice_until <= ${at(nowMs)}) or (status = 'voting' and vote_until <= ${at(nowMs)})
      or (status = 'approved' and trial_until <= ${at(nowMs)}) order by id limit 200`)).rows.map((r) => Number(r.id));
    for (const id of ids) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const c = normRow((await client.query(`select ${SELECT_CLAIM} from tree_claims where id = $1 for update skip locked`, [id])).rows[0]);
        const due = c && CR.dueKind(c, nowMs);
        if (!due) { await client.query('rollback'); continue; }
        let after = [];
        if (due.kind === 'grant') {
          after = await grant(client, c, due.rule, 'không ai góp ý trong thời gian góp ý công khai');
          out.granted++;
        } else if (due.kind === 'tally') {
          const t = await tally(client, c);
          const note = `đồng ý ${t.grant}, không đồng ý ${t.reject}`;
          if (t.outcome === 'grant') { after = await grant(client, c, t.rule, note); out.granted++; }
          else { after = await reject(client, c, t.rule, note); out.rejected++; }
        } else {
          await client.query('update tree_claims set trial_until = null where id = $1', [id]);
          await event(client, id, 'system', 'trial_end', 'hết thời gian quản lý thử');
          out.trial_ended++;
        }
        await client.query('commit');
        await sendAfter(after);
      } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
    }
    return out;
  }

  return { settleClaims, grant, reject, remove, tally, revert, ownerMails, histRow, event, SELECT_CLAIM, normRow, at, sendAfter, notify };
}

// ---- join links (person_links, PR B2): the same engine settles them. A pending link into a tree with no active owner or
// admin is accepted by rule 'no_objection' when its 30-day notice ends with no objection (links-rules linkStage).
const LR = require('./links-rules');
// A manager of a tree: an active owner or admin (a system account is never one).
const hasManager = async (q, famId) => (await q.query(
  "select 1 from members where family_id = $1 and role in ('owner', 'admin') and status = 'active' and email not like '%.invalid' limit 1", [famId])).rowCount > 0;
// The history row of a link, on the person (field 'lien_ket'), as the link routes always wrote it.
const linkHist = (q, personId, label, oldV, newV, by) => q.query(
  "insert into history (person_id, field, old_value, new_value, by_user) values ($1,'lien_ket',$2,$3,$4)",
  [personId, oldV ? JSON.stringify(label) : null, newV ? JSON.stringify(label) : null, by]);
// Accept a pending link (lk: a person_links row) and write the history on both persons. Caller holds the transaction.
async function acceptLink(q, lk, by) {
  await q.query("update person_links set status = 'accepted', accepted_by = $2, decided_at = now() where id = $1", [lk.id, by]);
  if (FL.isRemote(lk)) return FL.onAccepted(q, lk, by); // F3: the history line, and the answer to the other server
  const person = async (id) => (await q.query('select data from persons where id = $1', [id])).rows[0]?.data || {};
  const fam = async (id) => (await q.query('select short_name, name from families where id = $1', [id])).rows[0] || {};
  const pa = await person(lk.a_person); const pb = await person(lk.b_person);
  const fA = await fam(lk.a_family); const fB = await fam(lk.b_family);
  await linkHist(q, lk.a_person, `Cùng một người với ${pb.name || ''} (${fB.short_name || fB.name})`, null, true, by);
  await linkHist(q, lk.b_person, `Cùng một người với ${pa.name || ''} (${fA.short_name || fA.name})`, null, true, by);
}
// Apply every due link transition now. Safe to run again, and in parallel (rows locked with skip locked).
async function settleLinks(pool, nowMs = Date.now()) {
  const out = { accepted: 0 };
  const ids = (await pool.query(`select id from person_links l where status = 'pending' and notice_until <= ${at(nowMs)}
    and not exists (select 1 from link_objections o where o.link_id = l.id) order by id limit 200`)).rows.map((r) => Number(r.id));
  for (const id of ids) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const lk = (await client.query("select * from person_links where id = $1 for update skip locked", [id])).rows[0];
      if (!lk) { await client.query('rollback'); continue; }
      const objections = (await client.query('select count(*)::int n from link_objections where link_id = $1', [id])).rows[0].n;
      const stage = LR.linkStage({ status: lk.status, hasManager: await hasManager(client, lk.b_family),
        noticeEndMs: lk.notice_until ? new Date(lk.notice_until).getTime() : null, objections, nowMs });
      if (stage !== 'due') { await client.query('rollback'); continue; }
      await acceptLink(client, lk, 'rule:no_objection');
      await client.query('commit');
      out.accepted++;
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }
  if (out.accepted) await FL.sendQueued(pool).catch((e) => console.error('links answer failed:', e.message)); // F3
  return out;
}

module.exports = { create, normRow, SELECT_CLAIM, at, hasManager, linkHist, acceptLink, settleLinks };
