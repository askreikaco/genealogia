-- Federation F0: permanent ids, the server's key, the "moved" notice. Idempotent: safe to run again.
-- uid: a uuid that never changes for a family or a person, also across servers (a package keeps it on import when it is
-- free there). Existing rows get one here; a new row gets one from the default.
alter table families add column if not exists uid uuid default gen_random_uuid();
update families set uid = gen_random_uuid() where uid is null;
alter table families alter column uid set default gen_random_uuid();
alter table families alter column uid set not null;
create unique index if not exists families_uid_key on families (uid);
alter table persons add column if not exists uid uuid default gen_random_uuid();
update persons set uid = gen_random_uuid() where uid is null;
alter table persons alter column uid set default gen_random_uuid();
alter table persons alter column uid set not null;
create unique index if not exists persons_uid_key on persons (uid);
-- moved_to: the https address of the family's new home (set by a manager). Everyone sees the notice; editing stays on here.
alter table families add column if not exists moved_to text;
alter table families add column if not exists moved_at timestamptz;
-- The server's Ed25519 key pair (one row). The private key stays in this table: no route, package, export or log reads it.
create table if not exists server_keys (
  id          smallint primary key default 1 check (id = 1),
  public_key  text not null,
  private_key text not null,
  created_at  timestamptz not null default now()
);
