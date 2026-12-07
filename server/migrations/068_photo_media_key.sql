-- Photos in the central media store (photo-routes.js, media-store.js): media_key = giapha/x/<yyyy>/<sha256>.webp, and then
-- bytes may be null (MEDIA_DRIVER set). Rows without a media_key keep their bytes and are served from Postgres as before.
-- Idempotent. down (manual): alter table photos drop column if exists media_key; (only once every row has bytes again)
alter table photos add column if not exists media_key text;
alter table photos alter column bytes drop not null;
