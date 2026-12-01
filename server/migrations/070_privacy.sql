-- Privacy (privacy-routes.js, retention.js): the day an account asked to be deleted. The purge runs 30 days later
-- (retention.js); cancelling clears it. Idempotent: the migration runs on every deploy.
alter table accounts add column if not exists delete_requested_at timestamptz;
create index if not exists accounts_delete_requested_idx on accounts (delete_requested_at) where delete_requested_at is not null;
