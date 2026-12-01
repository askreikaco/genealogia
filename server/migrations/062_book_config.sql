-- Book settings per family (Tùy chỉnh sách): families.book_config, shaped
-- { sections: { <section id>: { on, order } }, title, subtitle, qr }. Validated on write (book-extras.js). Idempotent.
alter table families add column if not exists book_config jsonb not null default '{}'::jsonb;
