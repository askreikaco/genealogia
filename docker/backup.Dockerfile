# Backup job image: the official Postgres image (pg_dump, pg_isready) plus docker/backup.sh.
FROM postgres:16-alpine
COPY backup.sh /usr/local/bin/backup.sh
