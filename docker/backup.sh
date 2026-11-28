#!/bin/sh
# One logical backup of the database, custom format (restore with pg_restore). Run daily by the backup service.
# Reads PGHOST, PGUSER, PGPASSWORD, PGDATABASE (set by compose.yml). Keeps the newest BACKUP_KEEP dumps (default 14).
set -eu
BACKUP_DIR="${BACKUP_DIR:-/backups}"
KEEP="${BACKUP_KEEP:-14}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/giapha-$STAMP.dump"
# write to a temp name first: a half-written dump never looks like a good one
pg_dump -Fc -f "$OUT.tmp"
mv "$OUT.tmp" "$OUT"
# prune: everything older than the newest KEEP dumps
ls -1t "$BACKUP_DIR"/giapha-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while IFS= read -r old; do rm -f -- "$old"; done
echo "backup ok: $OUT"
