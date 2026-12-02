-- Family setting: show each child's spouse (con dâu / con rể) under Con on a person's Quan hệ list. Display only; no
-- parent-child link is written for an in-law. Default on. Idempotent. down (manual): alter table families drop column if exists show_children_in_law;
alter table families add column if not exists show_children_in_law boolean not null default true;
