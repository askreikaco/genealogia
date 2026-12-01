-- Family address (slug) history. Idempotent: safe to run again.
-- Each row is an address a family used to have. It keeps resolving to that family (server.js findFamily) so old links
-- keep working. slug is the primary key: one address names at most one family. A row is removed when its family takes
-- the address back, or when another family takes it after 365 days (the rule is in web/js/slug-core.js).
-- changed_at: when the family left this address. changed_by: the account email that made the change ('' for none).
create table if not exists family_slug_history (
  slug       text primary key,
  family_id  text not null references families(id) on delete cascade,
  changed_at timestamptz not null default now(),
  changed_by text
);
create index if not exists family_slug_history_family_idx on family_slug_history (family_id);

-- Short uid (the first 12 hex characters of the uid, the family's permanent address #/t/<short uid>): a new family whose
-- prefix is already taken gets a fresh uid. Existing rows are not changed; scripts/short-uid-check.sql only reports them.
create or replace function families_short_uid_guard() returns trigger language plpgsql as $$
begin
  while exists (select 1 from families f where left(replace(f.uid::text, '-', ''), 12) = left(replace(new.uid::text, '-', ''), 12)) loop
    new.uid := gen_random_uuid();
  end loop;
  return new;
end $$;
drop trigger if exists families_short_uid_guard on families;
create trigger families_short_uid_guard before insert on families for each row execute function families_short_uid_guard();
