-- Per-person invite links for a family (invite-rules.js, invites.js). The link carries a random token; only its sha256
-- is stored (token_hash, unique), so a lost link cannot be read back and a new one is made instead. role: member or
-- editor only (an invite never grants Quản trị). uses counts redemptions; max_uses caps them (1..20). Idempotent.
create table if not exists family_invites (
  id          bigserial primary key,
  family_id   text not null references families (id) on delete cascade,
  label       text not null,                 -- the name the admin gave the link ("Chú Ba"), at most 60 characters
  role        text not null default 'member' check (role in ('member', 'editor')),
  token_hash  text not null unique,          -- sha256 of the token (hex)
  created_by  text,                          -- the admin's display name at creation
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  max_uses    integer not null default 1 check (max_uses between 1 and 20),
  uses        integer not null default 0 check (uses >= 0),
  revoked_at  timestamptz,
  revoked_by  text
);
create index if not exists family_invites_family_idx on family_invites (family_id, created_at desc);
