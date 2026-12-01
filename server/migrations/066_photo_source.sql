-- The credit link of a gallery photo (the reference seed writes the Wikimedia Commons File page here). Read-only in the
-- gallery: a user edit (caption, year) never changes it. Empty for a photo without a credit link. Idempotent.
-- Numbered 066: 065 is family invites on master; 064 is in an open PR. down (manual): alter table person_photos drop column if exists source_url;
alter table person_photos add column if not exists source_url text not null default '';
