-- Customer ID logout: the provider's id_token is kept with the server-side session (never sent to the browser) and
-- used as id_token_hint when the session ends at the provider's end_session_endpoint.
alter table sessions add column if not exists oidc_id_token text;
