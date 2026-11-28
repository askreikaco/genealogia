-- Federation F1a: the home side's signed public feed. Idempotent: safe to run again.
-- allow_mirrors: a tree's managers let other servers keep a copy of its public data (default on; the feed also needs
-- visibility = 'public').
alter table families add column if not exists allow_mirrors boolean not null default true;
-- fed_changes: one row per change to a feed item, in the same transaction as the change (row triggers below, so every
-- write path is covered: the app, imports, scripts and raw SQL). seq is the feed cursor (monotonic per database).
-- kind: person (ref = persons.uid), relation source (the links of a person, see fed-feed.js), event / story / source
-- (ref = the row id). A deleted row keeps its change row: the feed turns it into a tombstone.
create table if not exists fed_changes (
  seq         bigserial primary key,
  family_id   text not null,
  kind        text not null check (kind in ('person', 'event', 'story', 'source')),
  ref         text not null,
  changed_at  timestamptz not null default now(),
  -- person rows only: the person was public (core.isDead, not deleted) BEFORE this change. A tombstone is sent for a
  -- person only when a subscriber could have had them, so a living person who never was public leaves no trace.
  was_public  boolean not null default false
);
alter table fed_changes add column if not exists was_public boolean not null default false;
create index if not exists fed_changes_family_seq_idx on fed_changes (family_id, seq);

-- The same test as core.isDead (living = 'dead', or a death date, death lunar date or gio): keep the two in step.
create or replace function fed_is_public(d jsonb, del boolean) returns boolean language sql immutable as $$
  select d is not null and not coalesce(del, false) and (
    coalesce(d->>'living', '') = 'dead' or coalesce(d->>'died', '') <> '' or coalesce(d->>'death_lunar', '') <> '' or coalesce(d->>'gio_lunar', '') <> '')
$$;

-- Persons: a change to the person, and to the people its legacy relation fields name (old and new), since their
-- relation lists change too. Only real changes count (a no-op update writes nothing).
create or replace function fed_person_change() returns trigger language plpgsql as $$
declare r record; ro jsonb; rn jsonb; keys text[] := array['parent', 'other_parent', 'spouse_of'];
        fam text; own uuid; was boolean;
begin
  if tg_op = 'UPDATE' and old.data is not distinct from new.data and old.deleted = new.deleted
     and old.self_visibility is not distinct from new.self_visibility and old.family_id = new.family_id then
    return null;
  end if;
  if tg_op = 'INSERT' then fam := new.family_id; own := new.uid; was := false;
  else fam := old.family_id; own := old.uid; was := fed_is_public(old.data, old.deleted); end if;
  insert into fed_changes (family_id, kind, ref, was_public) values (fam, 'person', own::text, was);
  ro := case when tg_op = 'INSERT' then '{}'::jsonb else coalesce(old.data, '{}'::jsonb) end;
  rn := case when tg_op = 'DELETE' then '{}'::jsonb else coalesce(new.data, '{}'::jsonb) end;
  for r in select distinct p.uid from persons p, unnest(keys) k
           where p.id in (ro->>k, rn->>k) and p.family_id = fam and p.uid <> own loop
    insert into fed_changes (family_id, kind, ref) values (fam, 'person', r.uid::text);
  end loop;
  return null;
end $$;
drop trigger if exists fed_persons_change on persons;
create trigger fed_persons_change after insert or update or delete on persons
  for each row execute function fed_person_change();

-- parent_child / couple: both people of the link, old and new.
create or replace function fed_link_change() returns trigger language plpgsql as $$
declare ro jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
        rn jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
        fam text := coalesce(rn->>'family_id', ro->>'family_id');
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return null; end if;
  insert into fed_changes (family_id, kind, ref)
    select fam, 'person', p.uid::text from persons p
    where p.family_id = fam and p.id in (ro->>'parent_id', ro->>'child_id', ro->>'a_id', ro->>'b_id',
                                         rn->>'parent_id', rn->>'child_id', rn->>'a_id', rn->>'b_id');
  return null;
end $$;
drop trigger if exists fed_parent_child_change on parent_child;
create trigger fed_parent_child_change after insert or update or delete on parent_child
  for each row execute function fed_link_change();
drop trigger if exists fed_couple_change on couple;
create trigger fed_couple_change after insert or update or delete on couple
  for each row execute function fed_link_change();

-- events, stories, sources: the row's own id.
create or replace function fed_row_change() returns trigger language plpgsql as $$
declare ro jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
        rn jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and (ro - 'updated_at') = (rn - 'updated_at') then return null; end if;
  insert into fed_changes (family_id, kind, ref)
    values (coalesce(rn->>'family_id', ro->>'family_id'), tg_argv[0], coalesce(rn->>'id', ro->>'id'));
  return null;
end $$;
drop trigger if exists fed_events_change on events;
create trigger fed_events_change after insert or update or delete on events
  for each row execute function fed_row_change('event');
drop trigger if exists fed_stories_change on stories;
create trigger fed_stories_change after insert or update or delete on stories
  for each row execute function fed_row_change('story');
drop trigger if exists fed_sources_change on sources;
create trigger fed_sources_change after insert or update or delete on sources
  for each row execute function fed_row_change('source');

-- First run only: every existing row is a change, so the first feed read carries the whole tree.
insert into fed_changes (family_id, kind, ref)
  select family_id, 'person', uid::text from persons
  where not exists (select 1 from fed_changes);
insert into fed_changes (family_id, kind, ref)
  select family_id, 'event', id from events
  where not exists (select 1 from fed_changes where kind = 'event');
insert into fed_changes (family_id, kind, ref)
  select family_id, 'story', id from stories
  where not exists (select 1 from fed_changes where kind = 'story');
insert into fed_changes (family_id, kind, ref)
  select family_id, 'source', id from sources
  where not exists (select 1 from fed_changes where kind = 'source');
