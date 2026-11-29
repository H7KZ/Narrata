import { defineConfig } from "@playwright/test";

/**
 * E2E: `pnpm test:e2e` (first run: `pnpm --filter @narrata/web exec playwright install chromium`).
 * Own ports (API 4310, UI 3310) so a dev server on 4000/3000 is never reused by mistake.
 * The API (+ worker, one process) runs with fake domain services (API_FAKE=all: no LLM, no DuckDB)
 * against TEST_DATABASE_URL (docker-compose.local.yml `narrata_test`, or the CI Postgres service).
 * `E2E_UI=start` serves a production build instead of `next dev` (one dev server per folder).
 * Screenshots for visual review: <repo>/out/e2e-screens/.
 */
const API_PORT = Number(process.env.E2E_API_PORT ?? 4310);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3310);
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://narrata:narrata@127.0.0.1:45432/narrata_test";
const ui =
  process.env.E2E_UI === "start"
    ? `pnpm exec next build && pnpm exec next start --port ${String(WEB_PORT)}`
    : `pnpm exec next dev --port ${String(WEB_PORT)}`;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${String(WEB_PORT)}`,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    locale: "cs-CZ",
  },
  webServer: [
    {
      command: "pnpm --filter @narrata/api start:all",
      env: {
        API_PORT: String(API_PORT),
        CORS_ORIGIN: `http://localhost:${String(WEB_PORT)}`,
        API_FAKE: process.env.API_FAKE ?? "all",
        API_FAKE_DELAY_MS: "250",
        DATABASE_URL,
        MAX_JOBS_PER_CLIENT: "20",
        JOB_RATE_LIMIT_PER_HOUR: "500",
        RATE_LIMIT_PER_MIN: "2000",
      },
      url: `http://localhost:${String(API_PORT)}/ready`,
      reuseExistingServer: false,
      cwd: "../..",
      timeout: 120_000,
    },
    {
      command: ui,
      // gallery cases open instantly in e2e; the paced replay has its own test (?replay=1)
      env: { NEXT_PUBLIC_API_URL: `http://localhost:${String(API_PORT)}`, NEXT_PUBLIC_REPLAY: "0" },
      url: `http://localhost:${String(WEB_PORT)}`,
      reuseExistingServer: false,
      timeout: 400_000,
    },
  ],
});
