-- Customer ID (REIKA account, OpenID Connect): a new sign-in identity type. provider_sub = the provider's stable 'sub';
-- value_norm = the email at the last sign-in; verified_at is set only when the provider says the email is verified
-- (only verified identities count for linking by email, see customer-id.js).
alter table identities drop constraint if exists identities_type_check;
alter table identities add constraint identities_type_check
  check (type in ('email', 'phone', 'google', 'apple', 'zalo', 'facebook', 'customer_id'));
