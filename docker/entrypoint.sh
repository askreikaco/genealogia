#!/bin/sh
# Container start: bring the database schema up to date, then run the server.
# Every migration is idempotent, so this is safe on each start and after each update.
set -e
cd /app/server
node scripts/migrate.js
exec node server.js
