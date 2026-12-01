-- G1 consent at account creation (owner 2026-11-30): every account agrees when it is created (sign-up, invite, system), so
-- a new account gets the default now() and one pledge_audit row (accounts.js). Safe to re-run: it only sets the default.
-- Existing accounts without a pledge keep pledged_at NULL (MASTER 2026-12-01: no backfilled consent); the app asks them at
-- their next sign-in (POST /api/me/pledge writes pledged_at and a pledge_audit row), and until then their writes get 428.
alter table accounts alter column pledged_at set default now();
