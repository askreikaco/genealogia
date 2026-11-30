-- Reference seed (scripts/seed-reference.js): sourced stories. legacy_key = the seed's key for a row it wrote (unique per
-- person, like events.legacy_key; NULL for stories typed by people). sources = citations, the same shape as events.sources.
-- CREATE/ALTER only, safe to re-run.
alter table stories add column if not exists legacy_key text;
alter table stories add column if not exists sources jsonb not null default '[]';
create unique index if not exists stories_legacy_key_uidx on stories (person_id, legacy_key) where legacy_key is not null;
