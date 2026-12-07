FROM node:22-bookworm-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --config prisma7.config.ts
RUN npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script --config prisma7.config.ts > schema.sql
RUN npm run build
RUN npm prune --omit=dev
RUN rm -rf /app/node_modules/prisma /app/node_modules/@prisma/config /app/node_modules/effect

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 DATABASE_PATH=/data/ledgerguard.db
ENV DOCUMENTS_PATH=/data/documents SETTINGS_PATH=/data/settings
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist/worker.mjs ./worker.mjs
COPY --from=builder --chown=node:node /app/prisma/migrations ./prisma/migrations
COPY --chown=node:node scripts/migrate-db.mjs ./scripts/migrate-db.mjs
COPY --chown=node:node scripts/verify-migration.mjs ./scripts/verify-migration.mjs
COPY --chown=node:node scripts/fixtures ./scripts/fixtures
COPY --chown=node:node lib/finding-identity.mjs ./lib/finding-identity.mjs
COPY --from=builder --chown=node:node /app/schema.sql ./schema.sql
COPY --chown=node:node scripts/container-start.mjs ./container-start.mjs
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:3000/api/dashboard').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "container-start.mjs"]
