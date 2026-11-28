# Gia phả server (genealogia) for self-hosting. Build: docker compose up -d --build (see docker/README.md).
FROM node:22-alpine

LABEL org.opencontainers.image.source="https://github.com/askreikaco/genealogia" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later" \
      org.opencontainers.image.title="giapha" \
      org.opencontainers.image.description="Family tree server (Gia phả): Express + Postgres, static web app"

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3090

# Unprivileged user; the app never runs as root.
RUN addgroup -S app && adduser -S -G app app

WORKDIR /app/server

# Dependencies first (cached layer). Dev dependencies are not needed at runtime.
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Runtime code: the server, its migrations and scripts, and the static web app it serves from ../web.
COPY server/ ./
COPY web/ /app/web/
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh

USER app

EXPOSE 3090

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" > /dev/null || exit 1

# Migrations run first (docker/entrypoint.sh), then the server replaces the shell as PID 1.
ENTRYPOINT ["sh", "/usr/local/bin/entrypoint.sh"]
