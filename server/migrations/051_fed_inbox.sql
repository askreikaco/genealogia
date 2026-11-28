-- Federation F2: góp ý across servers (signed inbox). Idempotent: safe to run again.
-- Home side: a suggestion sent by another server keeps its origin (origin_server, origin_id); unique, so a resend is ignored.
-- reply_to: where the decision goes back (the sender's /fed/inbox). reply_*: the decision and its delivery (best effort,
-- retried by the hourly tick with backoff; reply_fail_count stops the retries at 12).
alter table suggestions add column if not exists origin_server text;
alter table suggestions add column if not exists origin_id text;
alter table suggestions add column if not exists reply_to text;
alter table suggestions add column if not exists reply_status text;
alter table suggestions add column if not exists reply_note text;
alter table suggestions add column if not exists reply_pending boolean not null default false;
alter table suggestions add column if not exists reply_fail_count int not null default 0;
alter table suggestions add column if not exists reply_last_fail_at timestamptz;
alter table suggestions add column if not exists reply_sent_at timestamptz;
create unique index if not exists suggestions_origin_key on suggestions (origin_server, origin_id);

-- Copy side: does the home serve an inbox (its well-known says so, read when the tree was followed).
alter table remote_follows add column if not exists home_inbox boolean not null default false;

-- Copy side: the góp ý this copy sent to its home. origin_id: the message id the home knows. status: queued (not yet
-- delivered, retried by the tick) | sent (the home has it) | accepted | rejected (the home's decision). receipt_hash: the
-- sender's receipt (only its device can list the row, as for suggestions). body: the signed bytes, so a retry is the same message.
create table if not exists fed_outbox (
  id           bigserial primary key,
  family_id    text not null,
  home_url     text not null,
  origin_id    text not null unique,
  kind         text not null,
  summary      text not null default '',
  body         text not null,
  signature    text not null,
  receipt_hash text,
  status       text not null check (status in ('queued', 'sent', 'accepted', 'rejected')),
  attempts     int not null default 0,
  last_fail_at timestamptz,
  sent_at      timestamptz,
  result_note  text,
  result_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists fed_outbox_family_idx on fed_outbox (family_id, created_at desc);
