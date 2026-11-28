-- Profile claims (PR B1): "Đây là tôi" (self, a living person) and "Tôi là con cháu người này" (descendant, a deceased
-- person) use the claim engine of 045 with scope 'person'. A granted claim makes the claimant a person manager (Người
-- quản lý hồ sơ) of that one person: a self claim for good, a descendant claim for a 12-month trial (trial_until).
-- Idempotent: safe to run again. Tree claims keep scope 'tree' (the default), so nothing changes for them.
alter table tree_claims add column if not exists scope text not null default 'tree' check (scope in ('tree', 'person'));
alter table tree_claims add column if not exists person_id text;
alter table tree_claims add column if not exists kind text check (kind in ('self', 'descendant'));
create index if not exists tree_claims_person_idx on tree_claims (family_id, person_id) where scope = 'person';
-- person_managers: how the row came to be (manual = added by a family editor, as before; self or descendant = a claim),
-- when a claim's trial ends (null = no end), and the rule that granted it.
alter table person_managers add column if not exists kind text not null default 'manual';
alter table person_managers add column if not exists trial_until timestamptz;
alter table person_managers add column if not exists granted_by text not null default '';
