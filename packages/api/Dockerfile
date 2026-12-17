FROM node:20-slim AS builder
# Some hosts only allow outbound HTTPS (443), not plain HTTP (80) — Debian's
# default apt sources use http:// and hang/timeout on those networks. The
# base image has no system CA store yet, so apt can't verify the https
# handshake until ca-certificates itself is installed (chicken-and-egg) —
# bypass TLS peer verification for this one bootstrap step only. Package
# integrity is still checked via Debian's GPG-signed Release files.
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources 2>/dev/null; \
    sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list 2>/dev/null; \
    apt-get -o Acquire::https::Verify-Peer=false update && \
    apt-get -o Acquire::https::Verify-Peer=false install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*
RUN corepack enable
# Retry: this network occasionally resets HTTPS connections mid-download.
RUN n=0; until corepack prepare pnpm@9.12.0 --activate; do \
      n=$((n+1)); [ $n -ge 4 ] && exit 1; sleep $((n*5)); \
    done

WORKDIR /app
RUN chown -R node:node /app
USER node

COPY --chown=node:node pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY --chown=node:node packages/api/package.json ./packages/api/package.json
COPY --chown=node:node packages/web/package.json ./packages/web/package.json

# shamefully-hoist puts bins directly in node_modules/.bin (no symlink issues)
RUN echo "shamefully-hoist=true" >> .npmrc
RUN n=0; until pnpm install --frozen-lockfile; do \
      n=$((n+1)); [ $n -ge 4 ] && exit 1; sleep $((n*5)); \
    done

COPY --chown=node:node packages/api ./packages/api
RUN node_modules/.bin/prisma generate --schema=packages/api/prisma/schema.prisma
RUN node_modules/.bin/tsc --project packages/api/tsconfig.json
# Compile the seed script too — the runner image has no npm/npx/ts-node
# (stripped for size/security), so `prisma db seed` (which shells out to
# ts-node) can't run there. Compiling it here lets `node dist/prisma/seed.js`
# run directly instead.
RUN node_modules/.bin/tsc --project packages/api/tsconfig.seed.json
RUN pnpm --filter @ctd/api deploy --prod /app/api-deploy && \
    cp -r /app/node_modules/.pnpm/@prisma+client@5.22.0_prisma@5.22.0/node_modules/.prisma \
          /app/api-deploy/node_modules/.pnpm/@prisma+client@5.22.0_prisma@5.22.0/node_modules/.prisma

FROM node:20-slim AS runner
# See builder stage above for why https + Verify-Peer=false is needed here.
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources 2>/dev/null; \
    sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list 2>/dev/null; \
    apt-get -o Acquire::https::Verify-Peer=false update && \
    apt-get -o Acquire::https::Verify-Peer=false install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*
RUN corepack enable
RUN n=0; until corepack prepare pnpm@9.12.0 --activate; do \
      n=$((n+1)); [ $n -ge 4 ] && exit 1; sleep $((n*5)); \
    done
WORKDIR /app
ENV NODE_ENV=production

COPY --chown=1001:1001 --from=builder /app/api-deploy .
COPY --chown=1001:1001 --from=builder /app/packages/api/prisma ./prisma
COPY --chown=1001:1001 --from=builder /app/packages/api/dist ./dist
COPY --chown=1001:1001 --from=builder /app/packages/api/src ./src
COPY --chown=1001:1001 --from=builder /app/packages/api/scripts ./scripts
COPY --chown=1001:1001 --from=builder /app/packages/api/tsconfig.json ./tsconfig.json
COPY --chown=1001:1001 --from=builder /app/node_modules ./node_modules
COPY --chown=1001:1001 --from=builder /app/packages/api/package.json ./package.json

RUN mkdir -p /app/uploads && chown -R 1001:1001 /app/uploads
USER 1001:1001

# Migrate + start (seed chỉ dùng cho dev/test, chạy thủ công khi cần)
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy --schema=./prisma/schema.prisma && node dist/index.js"]
