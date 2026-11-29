# Hackathon archive: the UI exactly as presented at the 4FIS hackathon (27.–28. 11. 2026), plus the
# archive banner from overlay/ (hackathon date, link to the demos). Build context: a checkout of the hackathon commit (default a3f748f) with
# this folder copied to ./hackathon-archive. No API and no LLM: the recorded demos replay from
# services/frontend/public/demo. Built and deployed by .github/workflows/hackathon.yml.
FROM node:22-alpine AS build
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @s2d/frontend...
# Overlay: standalone output and the banner above every page.
RUN cp hackathon-archive/overlay/ArchiveBanner.tsx services/frontend/components/ArchiveBanner.tsx \
 && sed -i 's|outputFileTracingRoot: root,|output: "standalone",\n  outputFileTracingRoot: root,|' services/frontend/next.config.ts \
 && sed -i 's|import { Footer } from "../components/Footer";|import { ArchiveBanner } from "../components/ArchiveBanner";\nimport { Footer } from "../components/Footer";|' services/frontend/app/layout.tsx \
 && sed -i 's|<Providers>|<Providers>\n          <ArchiveBanner />|' services/frontend/app/layout.tsx \
 && grep -q standalone services/frontend/next.config.ts && grep -q "<ArchiveBanner />" services/frontend/app/layout.tsx
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_API_URL=/api-unavailable
RUN pnpm --filter @s2d/frontend build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /src/services/frontend/.next/standalone ./
COPY --from=build --chown=node:node /src/services/frontend/.next/static ./services/frontend/.next/static
COPY --from=build --chown=node:node /src/services/frontend/public ./services/frontend/public
USER node
EXPOSE 3000
CMD ["node", "services/frontend/server.js"]
