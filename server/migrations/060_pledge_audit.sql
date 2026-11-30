-- G1 consent by notice (owner 2026-11-30): a signed-in account's Honor Code is also given by proceeding with a write that
-- showed the notice (header X-GP-Pledge). The audit keeps how it was given. CREATE only, safe to re-run.
create table if not exists pledge_audit (
  id          bigserial primary key,
  account_id  uuid not null references accounts(id) on delete cascade,
  at          timestamptz not null default now(),
  note        text not null
);
create index if not exists pledge_audit_account_idx on pledge_audit (account_id, at);
