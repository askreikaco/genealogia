// Federation F1a: the public feed of one family (the home side). feedPage() reads the change cursor (fed_changes,
// migrations/049) and answers with the CURRENT public state of every changed item, so a repeated or late read is harmless.
//
// Public = the guest view and nothing more: a person is published only when dead (core.isDead: a living or unknown-status
// person never leaves the home server, not even as a placeholder). Their data is core.publicView (contacts, full dates
// and the relation keys stripped). Events and stories follow their person (privacy by person); their photos and the
// author's name stay home. Relations are sent per person as the whole list of that person's links between published
// people, so a removed link needs no tombstone. A deleted or no longer public item gets {kind, uid|id, deleted: true}.
//
// Items, in cursor order:
//   person    {uid, data}                         relation {uid, links:[{type:'parent_child', parent, child, kind, birth_order}
//   event     {id, person_uid, type, title, date_text, date_kind, date_from, date_to, lunar, date_cal, place, place_new,       | {type:'couple', a, b, kind, order_a, order_b, start_year, end_year}]}
//             description, people:[uid], sources, is_preferred, alt_of}
//   story     {id, person_uid, story_kind, title, body, people:[uid]}
//   source    {id, title, source_kind, author, year, url, note}
// The cursor is the seq of the last change of the page. Changes younger than FED_SETTLE_S seconds (default 5) are left
// for the next read: a change row is written in its own transaction, so a row with a lower seq can still be uncommitted
// for a moment after a higher one is visible.
'use strict';
const core = require('./core');
const { readRel, LEGACY } = require('./relations');

const settleSec = () => { const v = Number(process.env.FED_SETTLE_S); return Number.isFinite(v) && v >= 0 ? v : 5; };
const pub = (p) => !!p && !p.deleted && core.isDead(p.data || {});
const EV_COLS = 'id, person_id, type, title, date_text, date_kind, date_from, date_to, lunar, date_cal, place, place_new, description, people, sources, is_preferred, alt_of';

// fam: { id, uid, slug, name }. since: cursor (number). limit: change rows (1..200).
async function feedPage(pool, fam, { since, limit, home }) {
  const { rows: ch } = await pool.query(
    `select seq, kind, ref, was_public from fed_changes where family_id = $1 and seq > $2
       and changed_at <= now() - ($3::float8 * interval '1 second') order by seq limit $4`,
    [fam.id, since, settleSec(), limit]);
  const family = { uid: fam.uid, slug: fam.slug, name: fam.name, home: home ?? null };
  if (!ch.length) return { family, items: [], next: null };
  const next = String(ch[ch.length - 1].seq);

  const { rows: persons } = await pool.query('select id, uid, data, deleted from persons where family_id = $1', [fam.id]);
  const byId = new Map(persons.map((p) => [p.id, p]));
  const byUid = new Map(persons.map((p) => [p.uid, p]));
  const uidOf = (id) => byId.get(id)?.uid ?? null;
  const pubIdOf = (id) => (pub(byId.get(id)) ? id : null); // a published person's internal id (null otherwise)

  // Batch reads for the page: the people's events and stories, and the rows named by their own change.
  const refs = (k) => ch.filter((c) => c.kind === k).map((c) => c.ref);
  const personRows = refs('person').map((u) => byUid.get(u)).filter(Boolean);
  const personIds = personRows.map((p) => p.id);
  const evRefs = refs('event'); const stRefs = refs('story'); const srcRefs = refs('source');
  const { rows: evs } = await pool.query(`select ${EV_COLS} from events where family_id = $1 and (person_id = any($2::text[]) or id = any($3::text[]))`,
    [fam.id, personIds, evRefs]);
  const { rows: sts } = await pool.query('select id, person_id, kind, title, body, people from stories where family_id = $1 and (person_id = any($2::text[]) or id = any($3::text[]))',
    [fam.id, personIds, stRefs]);
  const { rows: srcs } = await pool.query('select id, title, kind, author, year, url, note, deleted_at from sources where family_id = $1 and id = any($2::text[])', [fam.id, srcRefs]);
  const evById = new Map(evs.map((e) => [e.id, e])); const stById = new Map(sts.map((s) => [s.id, s]));
  const srcById = new Map(srcs.map((s) => [s.id, s]));
  const evsOf = new Map(); const stsOf = new Map();
  for (const e of evs) { if (!evsOf.has(e.person_id)) evsOf.set(e.person_id, []); evsOf.get(e.person_id).push(e); }
  for (const s of sts) { if (!stsOf.has(s.person_id)) stsOf.set(s.person_id, []); stsOf.get(s.person_id).push(s); }

  // Relations: the family's links as the guest sees them (private rows out), kept only between published people.
  let links = null;
  const allLinks = async () => {
    if (links) return links;
    const rel = await readRel(pool, fam.id, false);
    links = [];
    for (const r of rel.pc) {
      const a = pubIdOf(r.parent_id), b = pubIdOf(r.child_id);
      if (a && b) links.push({ type: 'parent_child', parent: a, child: b, kind: r.kind, birth_order: r.birth_order ?? null });
    }
    for (const r of rel.cp) {
      const a = pubIdOf(r.a_id), b = pubIdOf(r.b_id);
      if (a && b) links.push({ type: 'couple', a, b, kind: r.kind, order_a: r.order_a ?? null, order_b: r.order_b ?? null,
        start_year: r.start_year ?? null, end_year: r.end_year ?? null });
    }
    return links;
  };
  const linkUid = (l) => ({ ...l, parent: l.parent && uidOf(l.parent), child: l.child && uidOf(l.child), a: l.a && uidOf(l.a), b: l.b && uidOf(l.b) });
  const relationItem = async (uid) => {
    const row = byUid.get(uid);
    const mine = !row || !pub(row) ? [] : (await allLinks()).filter((l) => l.parent === row.id || l.child === row.id || l.a === row.id || l.b === row.id).map(linkUid);
    return { kind: 'relation', uid, links: mine };
  };

  const publicPeople = (ids) => (Array.isArray(ids) ? ids : []).map((id) => (pubIdOf(id) ? uidOf(id) : null)).filter(Boolean);
  const eventItem = (e) => ({ kind: 'event', id: e.id, person_uid: uidOf(e.person_id), type: e.type, title: e.title || '', date_text: e.date_text || '',
    date_kind: e.date_kind || null, date_from: e.date_from || null, date_to: e.date_to || null, lunar: e.lunar || '', date_cal: e.date_cal || '',
    place: e.place || '', place_new: e.place_new || '', description: e.description || '', people: publicPeople(e.people),
    sources: e.sources || [], is_preferred: e.is_preferred !== false, alt_of: e.alt_of || null });
  const storyItem = (s) => ({ kind: 'story', id: s.id, person_uid: uidOf(s.person_id), story_kind: s.kind, title: s.title || '', body: s.body || '',
    people: publicPeople(s.people) });
  const sourceItem = (s) => ({ kind: 'source', id: s.id, title: s.title, source_kind: s.kind, author: s.author || null, year: s.year ?? null, url: s.url || null, note: s.note || null });
  const tomb = (kind, key) => ({ kind, [kind === 'person' ? 'uid' : 'id']: key, deleted: true });

  const wasPublic = new Set(ch.filter((c) => c.kind === 'person' && c.was_public).map((c) => c.ref));
  const out = []; const seen = new Set();
  const add = (key, make) => { if (!seen.has(key)) { seen.add(key); out.push(make()); } };

  for (const c of ch) {
    if (c.kind === 'person') {
      // A person who is not public now gets a tombstone only when a subscriber could have had them (was_public on a
      // change row of this page). Otherwise nothing is sent: not even the uid of a living person.
      const row = byUid.get(c.ref);
      if (pub(row)) {
        add(`person:${c.ref}`, () => ({ kind: 'person', uid: c.ref, data: stripLegacy(core.publicView(row.data, { living: 'private' })) }));
        for (const e of evsOf.get(row.id) || []) add(`event:${e.id}`, () => eventItem(e));
        for (const s of stsOf.get(row.id) || []) add(`story:${s.id}`, () => storyItem(s));
        if (!seen.has(`rel:${c.ref}`)) { seen.add(`rel:${c.ref}`); out.push(await relationItem(c.ref)); }
      } else if (wasPublic.has(c.ref)) {
        add(`person:${c.ref}`, () => tomb('person', c.ref));
        for (const e of row ? evsOf.get(row.id) || [] : []) add(`event:${e.id}`, () => tomb('event', e.id));
        for (const s of row ? stsOf.get(row.id) || [] : []) add(`story:${s.id}`, () => tomb('story', s.id));
      }
    } else if (c.kind === 'event') {
      const e = evById.get(c.ref);
      add(`event:${c.ref}`, () => (e && pub(byId.get(e.person_id)) ? eventItem(e) : tomb('event', c.ref)));
    } else if (c.kind === 'story') {
      const s = stById.get(c.ref);
      add(`story:${c.ref}`, () => (s && pub(byId.get(s.person_id)) ? storyItem(s) : tomb('story', c.ref)));
    } else if (c.kind === 'source') {
      const s = srcById.get(c.ref);
      add(`source:${c.ref}`, () => (s && !s.deleted_at ? sourceItem(s) : tomb('source', c.ref)));
    }
  }
  return { family, items: out, next };
}

// Relation keys stay out of the person's data: the links travel in the relation items (ids here are this server's).
function stripLegacy(d) {
  const o = { ...d };
  for (const k of LEGACY) delete o[k];
  return o;
}

module.exports = { feedPage, settleSec, stripLegacy };
