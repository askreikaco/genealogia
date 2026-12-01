-- Tùy chỉnh sách: a signed-in viewer's own book preset per family (autosaved). Guests keep theirs in localStorage.
-- The config has the same shape as families.book_config (book-extras.js), validated on write. Idempotent.
create table if not exists book_presets (
  account_id uuid not null references accounts(id) on delete cascade,
  family_id  text not null references families(id) on delete cascade,
  config     jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (account_id, family_id)
);
