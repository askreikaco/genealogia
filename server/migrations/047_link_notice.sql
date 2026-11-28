-- Join links decided by community rules (PR B2). A pending link into a tree with no active owner or admin has a 30-day
-- public notice (notice_until). Signed-in members of either tree may object (link_objections). When the notice ends with
-- no objection, the link is accepted by rule 'no_objection'; with an objection it waits for a manager of the receiving
-- tree. An app admin decides nothing here. Idempotent: safe to run again.
alter table person_links add column if not exists notice_until timestamptz;
-- pending links made before this migration get a fresh 30-day notice (from the migration date, not a retroactive end)
update person_links set notice_until = now() + interval '30 days' where status = 'pending' and notice_until is null;
create table if not exists link_objections (
  id              bigserial primary key,
  link_id         integer not null references person_links (id) on delete cascade,
  objector_email  text not null,
  objector_name   text not null default '',
  reason          text not null,
  created_at      timestamptz not null default now(),
  unique (link_id, objector_email)
);
create index if not exists link_objections_link_idx on link_objections (link_id);
