-- Nhận quản lý by community rules (PR A). A claim now runs: a 90-day public notice for the whole tree; an objection
-- with evidence moves it to a stakeholder vote (30 days); a grant makes the claimant Người quản lý (role owner) for a
-- 12-month trial; a moderation removal (illegal or privacy) is the only decision an app admin makes. No app-admin approval.
-- Idempotent: safe to run again. Claims opened before this migration keep their 30-day notice_until (no retroactive change).
alter table tree_claims add column if not exists relation text not null default '';
alter table tree_claims add column if not exists relation_note text not null default '';
alter table tree_claims add column if not exists vote_until timestamptz;
alter table tree_claims add column if not exists granted_at timestamptz;
alter table tree_claims add column if not exists trial_until timestamptz;
alter table tree_claims add column if not exists granted_by text not null default '';
-- the claimant's membership before a grant, so a recall (reject or removal during the trial) can put it back
alter table tree_claims add column if not exists prior_role text;
alter table tree_claims add column if not exists prior_status text;
alter table tree_claims drop constraint if exists tree_claims_status_check;
alter table tree_claims add constraint tree_claims_status_check
  check (status in ('notice', 'voting', 'disputed', 'approved', 'rejected', 'withdrawn', 'removed'));
-- an objection: signed in, evidence (text, and an optional small file); status 'open' until withdrawn
create table if not exists claim_objections (
  id              bigserial primary key,
  claim_id        bigint not null references tree_claims (id) on delete cascade,
  objector_email  text not null,
  objector_name   text not null default '',
  evidence        text not null,
  status          text not null default 'open' check (status in ('open', 'withdrawn')),
  created_at      timestamptz not null default now()
);
create index if not exists claim_objections_claim_idx on claim_objections (claim_id);
create table if not exists claim_objection_files (
  objection_id  bigint primary key references claim_objections (id) on delete cascade,
  name          text not null,
  mime          text not null,
  size          int not null,
  data          bytea not null
);
-- one vote per stakeholder, changeable until vote_until
create table if not exists claim_votes (
  claim_id     bigint not null references tree_claims (id) on delete cascade,
  voter_email  text not null,
  choice       text not null check (choice in ('grant', 'reject')),
  created_at   timestamptz not null default now(),
  primary key (claim_id, voter_email)
);
-- every transition: who (a rule name or an account), which rule, when, and a short note
create table if not exists claim_events (
  id       bigserial primary key,
  claim_id bigint not null references tree_claims (id) on delete cascade,
  at       timestamptz not null default now(),
  by_user  text not null default '',
  rule     text not null default '',
  note     text not null default ''
);
create index if not exists claim_events_claim_idx on claim_events (claim_id, id);
