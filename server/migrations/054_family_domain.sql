-- App 2b: a family on its own domain. Idempotent: safe to run again.
-- custom_domain: the host name (lowercase, no scheme, port or path); unique across families, NULL = none.
-- domain_token: the owner puts it in a TXT record at _giapha.<domain> as giapha-verify=<token> (family-domain.js).
-- domain_verified_at: set when a manager's check finds the TXT record; cleared when the domain changes or the record is gone.
alter table families add column if not exists custom_domain text;
alter table families add column if not exists domain_token text;
alter table families add column if not exists domain_verified_at timestamptz;
drop index if exists families_custom_domain;
create unique index families_custom_domain on families (custom_domain) where custom_domain is not null;
alter table families drop constraint if exists families_custom_domain_fmt;
alter table families add constraint families_custom_domain_fmt check (custom_domain is null or (
  custom_domain = lower(custom_domain) and custom_domain !~ '[/:@ *\[\]]' and custom_domain like '%.%' and length(custom_domain) <= 253));
