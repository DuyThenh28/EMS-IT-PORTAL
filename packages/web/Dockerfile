FROM node:20-slim AS builder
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

RUN echo "shamefully-hoist=true" >> .npmrc
RUN n=0; until pnpm install --frozen-lockfile; do \
  n=$((n+1)); [ $n -ge 4 ] && exit 1; sleep $((n*5)); \
  done

COPY --chown=node:node packages/web ./packages/web

WORKDIR /app/packages/web
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS="--max-old-space-size=2048"
# next build runs with NODE_ENV=production internally, which trips the
# runtime check in src/lib/auth.ts requiring INTERNAL_API_SECRET. This is a
# build-time-only placeholder — the real value is injected at container
# start via env_file (packages/web/.env.dev / .env.production), not baked
# into the image.
ARG INTERNAL_API_SECRET=build-time-placeholder
ENV INTERNAL_API_SECRET=$INTERNAL_API_SECRET
# NEXT_PUBLIC_* vars are inlined into the static JS bundle at build time —
# setting them in .env.production at container start (like other vars) has
# no effect on already-built pages. Must be passed as --build-arg.
ARG NEXT_PUBLIC_ENABLE_TEST_AUTH=false
ENV NEXT_PUBLIC_ENABLE_TEST_AUTH=$NEXT_PUBLIC_ENABLE_TEST_AUTH
# Chế độ "chỉ Đồng phục" theo tên máy truy cập (lib/uniform-only.ts) — chỉ đặt cho bản chạy trên máy dev.
ARG NEXT_PUBLIC_UNIFORM_ONLY_HOSTS=
ENV NEXT_PUBLIC_UNIFORM_ONLY_HOSTS=$NEXT_PUBLIC_UNIFORM_ONLY_HOSTS
RUN /app/node_modules/.bin/next build

FROM node:20-slim AS runner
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
ENV NEXT_TELEMETRY_DISABLED=1

COPY --chown=1001:1001 --from=builder /app/pnpm-workspace.yaml /app/pnpm-lock.yaml /app/package.json ./
COPY --chown=1001:1001 --from=builder /app/node_modules ./node_modules
COPY --chown=1001:1001 --from=builder /app/packages/api/package.json ./packages/api/package.json
COPY --chown=1001:1001 --from=builder /app/packages/web ./packages/web
COPY --chown=1001:1001 --from=builder /app/packages/web/public ./packages/web/public
COPY --chown=1001:1001 --from=builder /app/packages/web/.next/standalone ./
COPY --chown=1001:1001 --from=builder /app/packages/web/.next/static ./packages/web/.next/static
USER 1001:1001
WORKDIR /app/packages/web
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "/app/packages/web/server.js"]
