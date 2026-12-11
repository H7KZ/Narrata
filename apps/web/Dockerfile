# Narrata web (Next.js standalone). The API is served on the same domain under /api (Traefik), so the
# image is domain-agnostic: it does not bake in the production host name. NEXT_PUBLIC_API_URL is baked
# in at build time; only docker-compose.local.yml overrides it (http://localhost:4000, no proxy locally).

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && npm install -g turbo@2.11.13 --silent

FROM base AS pruner
WORKDIR /app
COPY . .
RUN turbo prune @narrata/web --docker

FROM base AS builder
WORKDIR /app
COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/pnpm-lock.yaml /app/out/pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --ignore-scripts
COPY --from=pruner /app/out/full/ .
COPY tsconfig.base.json ./tsconfig.base.json
ARG APP_VERSION=unknown
ARG NEXT_PUBLIC_API_URL=/api
ENV NEXT_TELEMETRY_DISABLED=1 \
    BUILD_STANDALONE=1 \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_APP_VERSION=$APP_VERSION
RUN pnpm turbo run build --filter=@narrata/web

FROM node:${NODE_VERSION}-bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends wget \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system web && useradd --system --gid web --home /app web
WORKDIR /app
COPY --from=builder --chown=web:web /app/apps/web/.next/standalone ./
COPY --from=builder --chown=web:web /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=web:web /app/apps/web/public ./apps/web/public
ARG APP_VERSION=unknown
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 APP_VERSION=$APP_VERSION
USER web
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ >/dev/null || exit 1
CMD ["node", "apps/web/server.js"]
