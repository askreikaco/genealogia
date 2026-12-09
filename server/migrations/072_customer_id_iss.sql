-- Customer ID identity key = (iss, sub) (contract section 3): the issuer is stored with each provider identity, and the
-- unique index covers both, so the same 'sub' from another issuer is another identity. Other types keep (type, sub).
alter table identities add column if not exists iss text;
drop index if exists identities_provider_uq;
create unique index if not exists identities_provider_uq on identities (type, provider_sub) where provider_sub is not null and type <> 'customer_id';
create unique index if not exists identities_customer_iss_sub_uq on identities (iss, provider_sub) where type = 'customer_id' and provider_sub is not null;
