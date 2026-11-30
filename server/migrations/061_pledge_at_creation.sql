-- G1 consent at account creation (owner 2026-11-30): every account agrees when it is created (sign-up, invite, system), so
-- no write is gated. Accounts created without it get the default now(); live accounts that never recorded it are backfilled
-- with their created_at, and each gets one pledge_audit row 'backfill'. Safe to re-run: the audit insert only covers accounts
-- with a null pledged_at, and the update only sets rows that are still null.
alter table accounts alter column pledged_at set default now();
insert into pledge_audit (account_id, at, note)
  select a.id, coalesce(a.created_at, now()), 'đồng ý cam kết qua backfill' from accounts a
  where a.pledged_at is null and not exists (select 1 from pledge_audit pa where pa.account_id = a.id);
update accounts set pledged_at = coalesce(created_at, now()) where pledged_at is null;
