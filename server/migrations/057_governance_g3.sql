-- Governance G3: a profile "Đã xác minh" by a member vote, a field lock after three flips in seven days, discussion
-- threads on a profile (or on a góp ý, a vote, a lock), and community mediators. Additive, idempotent.
-- person_verified: the profile's status (a passed grant vote adds the row, a passed remove vote deletes it).
create table if not exists person_verified (
  family_id   text not null,
  person_id   text not null,
  verified_at timestamptz not null default now(),
  verified_by text,
  primary key (family_id, person_id)
);
-- A field locked for 14 days (locked_until). unlocked_at marks a manager's unlock: flips before it no longer count.
create table if not exists person_field_locks (
  family_id    text not null,
  person_id    text not null,
  field        text not null,
  locked_until timestamptz not null,
  unlocked_at  timestamptz,
  created_at   timestamptz not null default now(),
  primary key (person_id, field)
);
-- A verify motion: grant (Đã xác minh) or remove. 14-day vote; the vote engine is gov-g2-rules.js (quorum 3, majority).
create table if not exists verify_motions (
  id          bigserial primary key,
  family_id   text not null,
  person_id   text not null,
  kind        text not null check (kind in ('grant', 'remove')),
  proposed_by text not null,
  status      text not null default 'voting' check (status in ('voting', 'granted', 'removed', 'rejected')),
  rule        text,
  vote_until  timestamptz not null,
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists verify_motions_person_idx on verify_motions (family_id, person_id);
create table if not exists verify_votes (
  motion_id   bigint not null references verify_motions (id) on delete cascade,
  voter_email text not null,
  choice      text not null check (choice in ('grant', 'reject')),
  created_at  timestamptz not null default now(),
  primary key (motion_id, voter_email)
);
-- A discussion thread on one profile. thread_key: 'profile', 'lock:<field>', 'sug:<id>' or 'verify:<id>'.
-- owner_email: the one who made the item (a góp ý's sender, a verify motion's proposer), who may join in.
create table if not exists discuss_threads (
  id          bigserial primary key,
  family_id   text not null,
  person_id   text not null,
  thread_key  text not null,
  title       text not null,
  owner_email text,
  auto        boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (family_id, thread_key)
);
create table if not exists thread_comments (
  id           bigserial primary key,
  thread_id    bigint not null references discuss_threads (id) on delete cascade,
  author_email text not null,
  author_name  text,
  body         text not null,
  created_at   timestamptz not null default now(),
  edited_at    timestamptz,
  withdrawn_at timestamptz,
  hidden_at    timestamptz,
  hidden_by    text,
  hidden_reason text
);
create index if not exists thread_comments_thread_idx on thread_comments (thread_id, id);
create index if not exists thread_comments_author_idx on thread_comments (author_email, created_at);
-- Mediators invited to one thread (at most two per thread). They comment with a badge; they decide nothing.
create table if not exists thread_mediators (
  thread_id  bigint not null references discuss_threads (id) on delete cascade,
  email      text not null,
  invited_by text,
  created_at timestamptz not null default now(),
  primary key (thread_id, email)
);
-- Community volunteers (signed-in people who opted in on the Cài đặt page).
create table if not exists mediator_volunteers (
  email      text primary key,
  name       text,
  created_at timestamptz not null default now()
);
