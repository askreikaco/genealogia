-- Federation F1b: follow a tree that lives on another server (subscriber side). Idempotent: safe to run again.
-- families.remote_home: the https address of the home server of a copy; read_only: a copy is never edited here.
alter table families add column if not exists remote_home text;
alter table families add column if not exists read_only boolean not null default false;

-- remote_follows: one row per followed tree and mode. cursor = the home's feed cursor (fed_changes seq, as text).
-- home_key: the home server's public key (PEM) at follow time; every page is verified with it.
-- fail_count / last_fail_at: exponential backoff for the hourly sync (fed-remote.js backoffMs).
create table if not exists remote_follows (
  id              bigserial primary key,
  local_family_id text,
  family_uid      uuid not null,
  home_url        text not null,
  home_key        text not null,
  mode            text not null check (mode in ('follow', 'mirror')),
  cursor          text not null default '0',
  added_by        text,
  created_at      timestamptz not null default now(),
  last_ok_at      timestamptz,
  last_fail_at    timestamptz,
  fail_count      int not null default 0,
  unique (family_uid, mode)
);
create index if not exists remote_follows_local_idx on remote_follows (local_family_id);

-- fed_map: the local id of every item copied from a home (remote id -> local id), per copy. Keeps ids stable across syncs.
create table if not exists fed_map (
  family_id  text not null,
  kind       text not null check (kind in ('person', 'event', 'story', 'source')),
  remote_id  text not null,
  local_id   text not null,
  primary key (family_id, kind, remote_id)
);

-- Read-only guard: every write to a persons/events/stories/sources/links row of a read-only family fails with SQLSTATE
-- GP409 (server.js maps it to 409), unless the copy's own sync sets gp.fed_apply in its transaction. Central: the app's
-- routes, imports, scripts and raw SQL are all covered.
create or replace function fed_read_only_guard() returns trigger language plpgsql as $$
declare fam text := coalesce(new.family_id, old.family_id);
begin
  if coalesce(current_setting('gp.fed_apply', true), '') = 'on' then return coalesce(new, old); end if;
  if exists (select 1 from families where id = fam and read_only) then
    raise exception 'read-only family %', fam using errcode = 'GP409';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists fed_ro_persons on persons;
create trigger fed_ro_persons before insert or update or delete on persons for each row execute function fed_read_only_guard();
drop trigger if exists fed_ro_events on events;
create trigger fed_ro_events before insert or update or delete on events for each row execute function fed_read_only_guard();
drop trigger if exists fed_ro_stories on stories;
create trigger fed_ro_stories before insert or update or delete on stories for each row execute function fed_read_only_guard();
drop trigger if exists fed_ro_sources on sources;
create trigger fed_ro_sources before insert or update or delete on sources for each row execute function fed_read_only_guard();
drop trigger if exists fed_ro_parent_child on parent_child;
create trigger fed_ro_parent_child before insert or update or delete on parent_child for each row execute function fed_read_only_guard();
drop trigger if exists fed_ro_couple on couple;
create trigger fed_ro_couple before insert or update or delete on couple for each row execute function fed_read_only_guard();

-- The family row itself: no update or delete of a read-only copy (its settings, the moved notice, the switch).
create or replace function fed_read_only_family_guard() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('gp.fed_apply', true), '') = 'on' then return coalesce(new, old); end if;
  if old.read_only then raise exception 'read-only family %', old.id using errcode = 'GP409'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists fed_ro_families on families;
create trigger fed_ro_families before update or delete on families for each row execute function fed_read_only_family_guard();
