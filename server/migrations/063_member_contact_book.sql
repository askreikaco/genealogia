-- Per account, per family: show my contact in the book (Hiện liên hệ trong sách gia phả). Default off. Idempotent.
alter table members add column if not exists show_contact_in_book boolean not null default false;
