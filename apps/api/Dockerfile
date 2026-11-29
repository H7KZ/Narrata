# Narrata API + worker image (one image, two commands).
#   api:    node --import tsx src/server.ts   (default CMD)
#   worker: node --import tsx src/worker.ts
# TypeScript runs through tsx at runtime, as the engine's worker thread already requires.
# Debian slim, not Alpine: DuckDB ships glibc binaries.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && npm install -g turbo@2.11.13 --silent

FROM base AS pruner
WORKDIR /app
COPY . .
RUN turbo prune @narrata/api --docker

FROM base AS installer
WORKDIR /app
COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/pnpm-lock.yaml /app/out/pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --ignore-scripts
COPY --from=pruner /app/out/full/ .
COPY tsconfig.base.json ./tsconfig.base.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter=@narrata/api --prod deploy --legacy /app/deploy

FROM node:${NODE_VERSION}-bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends wget ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system narrata && useradd --system --gid narrata --home /app narrata
WORKDIR /app
COPY --from=installer --chown=narrata:narrata /app/deploy .
# curated gallery cases and the recorded LLM outputs the gallery / demo replay from (read-only)
COPY --chown=narrata:narrata scenarios ./scenarios
COPY --chown=narrata:narrata .cache/llm ./recordings
ARG APP_VERSION=unknown
ARG GIT_SHA=unknown
ENV NODE_ENV=production \
    APP_VERSION=$APP_VERSION \
    GIT_SHA=$GIT_SHA \
    API_PORT=4000 \
    LLM_RECORDINGS_DIR=/app/recordings \
    TMPDIR=/tmp
USER narrata
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/ready >/dev/null || exit 1
CMD ["node", "--import", "tsx", "src/server.ts"]
