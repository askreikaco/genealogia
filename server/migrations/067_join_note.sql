-- Optional message from a join request (Lời nhắn cho ban quản trị), at most 200 characters. Idempotent.
alter table members add column if not exists join_note text;
