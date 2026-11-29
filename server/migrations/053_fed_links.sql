-- Federation F3: "same person" links across servers. Idempotent: safe to run again.
-- A link has two sides. A side is either local (family + person) or remote (a person URI on another server, https://host/p/<uid>).
-- Proposer's row: a = local, b = remote (b_remote_uri). Receiver's row: a = remote (a_remote_uri), b = local.
-- remote_key: the id of the proposal message (both rows share it); remote_origin: the other server's address; remote_name:
-- the other person's public name as the other server showed it (the receiver fetched it when the proposal came in).
alter table person_links alter column a_family drop not null;
alter table person_links alter column a_person drop not null;
alter table person_links alter column b_family drop not null;
alter table person_links alter column b_person drop not null;
alter table person_links add column if not exists a_remote_uri text;
alter table person_links add column if not exists b_remote_uri text;
alter table person_links add column if not exists remote_key text;
alter table person_links add column if not exists remote_origin text;
alter table person_links add column if not exists remote_name text not null default '';
alter table person_links drop constraint if exists person_links_sides;
alter table person_links add constraint person_links_sides check (
  ((a_family is not null and a_person is not null and a_remote_uri is null) or (a_family is null and a_person is null and a_remote_uri is not null))
  and ((b_family is not null and b_person is not null and b_remote_uri is null) or (b_family is null and b_person is null and b_remote_uri is not null)));
create unique index if not exists person_links_remote_key on person_links (remote_key, remote_origin) where remote_key is not null;
-- One link per pair of people, local or remote. The old index (019) used least/greatest of local ids only: with a NULL side
-- (a remote person) least() ignores the NULL and every link of one person would collide, so it is replaced.
drop index if exists person_links_pair;
create unique index if not exists person_links_pair_v2 on person_links
  (least(coalesce(a_family || ':' || a_person, a_remote_uri), coalesce(b_family || ':' || b_person, b_remote_uri)),
   greatest(coalesce(a_family || ':' || a_person, a_remote_uri), coalesce(b_family || ':' || b_person, b_remote_uri)));
