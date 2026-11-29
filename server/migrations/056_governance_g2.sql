-- Governance G2: the trusted list per profile, the family thresholds for earned privileges, and the curator role with its
-- member vote. Additive. 'curator' enters the role check; the role routes never set it (only a passed vote does).
alter table members drop constraint if exists members_role_check;
alter table members add constraint members_role_check check (role in ('owner', 'admin', 'curator', 'editor', 'member'));
alter table families add column if not exists rep_editor_at integer not null default 10;
alter table families add column if not exists rep_curator_at integer not null default 50;
-- People a profile manager (or a family owner or admin) trusts: their góp ý on that profile apply directly (shown privately).
create table if not exists person_trusted (
  family_id  text not null,
  person_id  text not null,
  email      text not null,
  added_by   text,
  created_at timestamptz not null default now(),
  primary key (person_id, email)
);
create index if not exists person_trusted_fam_idx on person_trusted (family_id, email);
-- A curator motion: grant (a member becomes Người hiệu đính) or remove (a curator is voted out). One open per member.
create table if not exists curator_motions (
  id          bigserial primary key,
  family_id   text not null,
  email       text not null,
  name        text,
  kind        text not null check (kind in ('grant', 'remove')),
  proposed_by text not null,
  status      text not null default 'voting' check (status in ('voting', 'granted', 'rejected')),
  rule        text,
  from_role   text,
  vote_until  timestamptz not null,
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists curator_motions_open on curator_motions (family_id, email) where status = 'voting';
create index if not exists curator_motions_fam_idx on curator_motions (family_id, status);
create table if not exists curator_votes (
  motion_id   bigint not null references curator_motions (id) on delete cascade,
  voter_email text not null,
  choice      text not null check (choice in ('grant', 'reject')),
  created_at  timestamptz not null default now(),
  primary key (motion_id, voter_email)
);
