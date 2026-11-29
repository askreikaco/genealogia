-- Federation F1c: the 90-day grace. Idempotent: safe to run again.
-- families.orphaned_at: set when the home of a copy has not answered for FED_GRACE_DAYS (default 90; the time since the
-- last successful sync, or since the follow when there was none). The copy is then community-held: tree and profile
-- claims are open to anyone who has the evidence (claim-rules). A granted claim makes the copy editable (read_only =
-- false, orphaned_at stays). When the home answers again, orphaned_at is cleared (fed-grace.js homeBack).
alter table families add column if not exists orphaned_at timestamptz;
