-- Governance G1: the Honor Code pledge (signed-in accounts keep the time; guests' suggestions keep the flag), the reason
-- of a change (history and suggestions; suggestions.reason already holds the rejection reason, so this is change_reason),
-- and watching a profile (person_watches; a change makes one notice per watcher per person per day, gov-routes.js).
alter table accounts add column if not exists pledged_at timestamptz;
alter table history add column if not exists reason text;
alter table suggestions add column if not exists change_reason text;
alter table suggestions add column if not exists pledged boolean not null default false;
create table if not exists person_watches (
  email      text not null,
  person_id  text not null,
  family_id  text not null,
  created_at timestamptz not null default now(),
  primary key (email, person_id)
);
create index if not exists person_watches_person_idx on person_watches (person_id);
