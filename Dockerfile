# Tazrim: one image with the Next.js server, the Prisma migrations and the
# migrate step. The database lives on a volume at /data, never in the image.
#
#   docker compose up -d        (see docker-compose.yml and the README)

# ---- base: Debian slim + OpenSSL (Prisma picks its engine by OpenSSL version)
FROM node:22-bookworm-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1 \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1

# ---- deps: node_modules from the lockfile
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# postinstall re-applies these to node_modules (patch-package; Cal's history, ENG-91)
COPY patches ./patches
# The bank sync uses Debian's Chromium from the runtime stage (ENG-100), not puppeteer's download
ENV PUPPETEER_SKIP_DOWNLOAD=1
RUN npm ci --no-audit --no-fund

# ---- build: Prisma client + standalone Next.js server
FROM base AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The generator's binaryTarget is "native", which here (same Debian base as the
# runtime stage) is debian-openssl-3.0.x on amd64 or linux-arm64-openssl-3.0.x on arm64.
RUN npx prisma generate
RUN TAZRIM_STANDALONE=1 npx next build
# The Prisma CLI for `migrate deploy` at start, assembled from the packages `npm ci`
# already installed and verified against the lockfile (prisma and everything it depends
# on, found with `npm query`), so nothing is resolved or downloaded from the registry
# here and the CLI can't drift from the pinned versions. It lives apart so the runtime
# image doesn't carry all of node_modules. TypeScript is left out: prisma only wants it
# as an optional peer, for prisma.config.ts files we don't use.
RUN mkdir -p /opt/prisma-cli \
 && cd /app \
 && npm query '#prisma, #prisma *:not(#typescript)' \
  | node -e "for (const p of JSON.parse(require('fs').readFileSync(0))) console.log(p.location)" \
  | while read -r dir; do mkdir -p "/opt/prisma-cli/$(dirname "$dir")" && cp -a "/app/$dir" "/opt/prisma-cli/$dir"; done \
 && cd /opt/prisma-cli \
 && test -f node_modules/prisma/build/index.js \
 && rm -rf node_modules/prisma/prisma-client node_modules/.cache
# (the bundled client runtime is only for `generate`; the CLI checks for its engines at start, so they stay)
# The runtime schema reads the database location from TAZRIM_DATABASE_URL (the
# committed schema keeps file:./tazrim.db so local dev needs no setup). Fail the
# build if the datasource line ever changes and the rewrite no longer matches.
RUN sed -i 's|^\( *url *= *\)"file:./tazrim.db"|\1env("TAZRIM_DATABASE_URL")|' prisma/schema.prisma \
 && grep -q 'env("TAZRIM_DATABASE_URL")' prisma/schema.prisma

# ---- runtime
FROM base AS runtime
WORKDIR /app
# The bank sync's browser (ENG-100): Debian's Chromium, packaged for both amd64 and
# arm64 (Google publishes no arm64 Linux Chrome, so puppeteer's download is no option).
# `--version` fails the build on an architecture where it is missing or won't start.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium \
 && rm -rf /var/lib/apt/lists/* \
 && chromium --version
# TZ: dates are calendar days in Israeli time (imports store local midnight, months
# are local ranges), so the server keeps the same clock as `npm run dev` on an
# Israeli machine; in UTC a database made there shifts every month by a few hours.
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    TAZRIM_LOCAL_PORT=3001 \
    TAZRIM_LOCAL_HOST=0.0.0.0 \
    TZ=Asia/Jerusalem \
    TAZRIM_DATABASE_URL=file:/data/tazrim.db \
    TAZRIM_DEMO=0 \
    TAZRIM_IN_DOCKER=1 \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    TAZRIM_CHROMIUM_ARGS="--no-sandbox --disable-dev-shm-usage"

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# The standalone output already traces @prisma/client (only the SQLite runtime);
# the generated client and its query engine are copied whole to be sure.
COPY --from=build --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build --chown=node:node /app/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=build --chown=node:node /app/prisma/migrations ./prisma/migrations
COPY --from=build --chown=node:node /app/scripts/seed-demo.mjs ./scripts/seed-demo.mjs
# Start-up steps (ENG-95): a staged restore, and a safety copy before migrations; the app uses backup-lib too
COPY --from=build --chown=node:node /app/scripts/backup-lib.mjs /app/scripts/apply-pending-restore.mjs /app/scripts/backup-before-migrate.mjs ./scripts/
# The updater helper (ENG-98) runs from this same image: docker-compose.yml's `updater` service
COPY --from=build --chown=node:node /app/updater/*.mjs ./updater/
# What the updater needs for network isolation (ENG-133): the override file it puts in the install folder
# when isolation is turned on from the app, and the bank list (to tell "already allowed")
COPY --from=build --chown=node:node /app/docker-compose.egress.yml ./docker/docker-compose.egress.yml
COPY --from=build --chown=node:node /app/docker/squid/allowlist.json ./docker/squid/allowlist.json
COPY --from=build /opt/prisma-cli /opt/prisma-cli
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/tazrim-entrypoint

RUN mkdir -p /data && chown node:node /data
VOLUME /data
# No USER here on purpose: the entrypoint starts as root only to chown /data,
# then drops to the unprivileged "node" user (setpriv) for migrations and the
# server. Running with --user node also works, as long as /data is writable.
# 3000: the app (phones, Caddy, the updater). 3001: the "this computer" door
# (lib/local-door.ts): publish it on the host's 127.0.0.1 only, never wider
EXPOSE 3000 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=2s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

ENTRYPOINT ["tazrim-entrypoint"]
