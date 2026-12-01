-- G1 consent at account creation (owner 2026-11-30): every account agrees when it is created (sign-up, invite, system), so
-- no write is gated. Accounts created without it get the default now(); live accounts that never recorded it are backfilled
-- with their created_at, and each gets one pledge_audit row 'backfill'. Safe to re-run: the audit insert only covers accounts
-- with a null pledged_at, and the update only sets rows that are still null.
-- Existing accounts without a pledge keep pledged_at NULL (MASTER 2026-12-01: no backfilled consent); the app asks them at their next sign-in.
alter table accounts alter column pledged_at set default now();
