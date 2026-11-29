/**
 * The HTTP API. Routes call the domain packages as plain functions; long work is queued for the
 * worker. `AppType` is imported (type-only) by the frontend for a typed REST client.
 */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { sql } from "kysely";
import type { Health } from "@narrata/schema/api";
import type { ApiConfig } from "./config";
import type { Db } from "./db/client";
import { clientIdentity, rateLimit } from "./http/client";
import type { EventHub } from "./http/eventHub";
import { openApiDocument } from "./openapi";
import type { Orchestrator } from "./orchestrator";
import { assignmentRoutes } from "./routes/assignments";
import { scenarioRoutes } from "./routes/scenarios";
import type { Teaching } from "./teaching";
import { sessionRoutes } from "./routes/sessions";

export const API_VERSION = "1.0.0";

export interface AppDeps {
  orchestrator: Orchestrator;
  teaching: Teaching;
  hub: EventHub;
  db: Db;
  log?: boolean;
}

export function createApp(cfg: ApiConfig, deps: AppDeps) {
  const app = new Hono();
  app.use("*", secureHeaders({ crossOriginResourcePolicy: "cross-origin" }));
  app.use("*", cors({ origin: cfg.corsOrigin, exposeHeaders: ["Retry-After", "Content-Disposition"] }));
  if (deps.log) app.use("*", logger());
  // the largest legitimate body is an edited scenario (a few hundred kB)
  app.use(
    "*",
    bodyLimit({
      maxSize: 2 * 1024 * 1024,
      onError: (c) => c.json({ error: "Požadavek je příliš velký." }, 413),
    }),
  );
  app.use("*", clientIdentity({ trustProxy: cfg.trustProxy, salt: cfg.clientHashSalt }));
  app.use("/sessions/*", rateLimit({ bucket: "all", limit: cfg.rateLimitPerMin, windowMs: 60_000 }));
  // starting LLM work: a much lower limit per client (each job may cost the user money)
  const jobLimit = rateLimit({ bucket: "jobs", limit: cfg.jobRateLimitPerHour, windowMs: 3_600_000 });
  app.on("POST", ["/sessions", "/sessions/:id/commands"], jobLimit);
  app.on("PUT", "/sessions/:id/artifacts/:name", jobLimit);
  app.use("/assignments/*", rateLimit({ bucket: "all", limit: cfg.rateLimitPerMin, windowMs: 60_000 }));
  // creating assignments and submitting answers: bounded per client like job starts
  app.on("POST", ["/assignments", "/assignments/:id/submissions"], jobLimit);

  const routes = app
    .get("/health", (c) => c.json({ status: "ok", version: cfg.version } satisfies Health))
    // readiness: the database answers (Docker healthcheck and the deploy health gate)
    .get("/ready", async (c) => {
      try {
        await sql`SELECT 1`.execute(deps.db);
        return c.json({ status: "ok", version: cfg.version } satisfies Health);
      } catch {
        return c.json({ error: "database unavailable" }, 503);
      }
    })
    .get("/openapi.json", (c) => c.json(openApiDocument(cfg.version)))
    .get("/gallery", async (c) => c.json({ items: await deps.orchestrator.gallery() }))
    .route("/scenarios", scenarioRoutes(cfg))
    .route("/assignments", assignmentRoutes(deps.teaching))
    .route("/sessions", sessionRoutes(deps.orchestrator, deps.hub, { allowEnvKeys: cfg.allowEnvKeys }));

  app.notFound((c) => c.json({ error: "Not found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    // never leak internals (paths, stack) to the client; details are in the server log
    return c.json({ error: "Internal server error" }, 500);
  });

  return routes;
}

export type AppType = ReturnType<typeof createApp>;
