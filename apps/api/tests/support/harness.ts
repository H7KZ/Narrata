/**
 * Test harness: a real Postgres (TEST_DATABASE_URL, default the docker-compose.local.yml database
 * `narrata_test`) with a fresh schema per harness, fake domain ports, an in-process worker with fast
 * polling, and the HTTP app. Several harnesses may share one schema (restart / resume tests).
 */
import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { loadScenarioFixture } from "@narrata/test-utils";
import type { Scenario } from "@narrata/schema/scenario";
import { fakePorts, type FakeOptions } from "../../src/adapters/fake";
import { createApp } from "../../src/app";
import { loadConfig, type ApiConfig } from "../../src/config";
import { createDb } from "../../src/db/client";
import { migrate } from "../../src/db/migrations";
import { createListener, type Listener } from "../../src/db/notify";
import { createEventHub } from "../../src/http/eventHub";
import type { RequestContext } from "../../src/orchestrator";
import type { Ports } from "../../src/ports";
import { createRuntime, type Runtime } from "../../src/runtime";
import { startWorker, type Worker } from "../../src/worker/runner";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://narrata:narrata@127.0.0.1:45432/narrata_test";

/**
 * Kysely's migrator introspects the tables of every schema; a test file dropping its schema at the same
 * moment makes that catalog scan fail ("schema t_… does not exist"). Migrations and drops of test
 * schemas therefore take one advisory lock (held on a dedicated connection).
 */
const SCHEMA_LOCK = 482_017;
async function withSchemaLock<T>(fn: () => Promise<T>): Promise<T> {
  const admin = createDb(TEST_DATABASE_URL, { max: 1 });
  try {
    await sql`SELECT pg_advisory_lock(${SCHEMA_LOCK})`.execute(admin.db);
    return await fn();
  } finally {
    await sql`SELECT pg_advisory_unlock(${SCHEMA_LOCK})`.execute(admin.db).catch(() => undefined);
    await admin.close();
  }
}

export const CTX: RequestContext = { clientHash: "test-client", llm: { mode: "replay" } };

export const newSchema = () => `t_${randomBytes(6).toString("hex")}`;

const withSearchPath = (url: string, schema: string) =>
  `${url}${url.includes("?") ? "&" : "?"}options=${encodeURIComponent(`-c search_path=${schema}`)}`;

export interface Harness {
  cfg: ApiConfig;
  rt: Runtime;
  orch: Runtime["orchestrator"];
  app: ReturnType<typeof createApp>;
  worker: Worker | null;
  listener: Listener;
  calls: ReturnType<typeof fakePorts>["calls"];
  scenario: Scenario;
  schema: string;
  /** Resolves when the session has no queued or running job. */
  idle(sessionId: string, timeoutMs?: number): Promise<void>;
  /** Stops the worker (waits for its jobs) and closes connections. */
  close(): Promise<void>;
  /** Closes connections without waiting for running jobs (simulates a crashed process). */
  abandon(): Promise<void>;
  /** Drops the schema (call once, from the last harness on it). */
  drop(): Promise<void>;
}

export async function harness(
  opts: Omit<FakeOptions, "scenario"> & {
    schema?: string;
    worker?: boolean;
    heartbeatMs?: number;
    staleMs?: number;
    env?: Record<string, string>;
    ports?: Ports;
  } = {},
): Promise<Harness> {
  const schema = opts.schema ?? newSchema();
  const url = withSearchPath(TEST_DATABASE_URL, schema);
  await withSchemaLock(async () => {
    const admin = createDb(TEST_DATABASE_URL, { max: 1 });
    await sql.raw(`CREATE SCHEMA IF NOT EXISTS ${schema}`).execute(admin.db);
    await admin.close();
    const scoped = createDb(url, { max: 1 });
    try {
      await migrate(scoped.db as never);
    } finally {
      await scoped.close();
    }
  });
  const cfg = loadConfig({ NODE_ENV: "test", DATABASE_URL: url, MAX_JOBS_PER_CLIENT: "20", ...opts.env });
  const scenario = loadScenarioFixture("supplier_delay") as Scenario;
  const fake = fakePorts({ scenario, ...opts });
  const rt = await createRuntime(cfg, { ports: opts.ports ?? fake.ports, poolMax: 4, migrate: false });
  const listener = createListener(url);
  const hub = createEventHub(listener);
  const worker =
    opts.worker === false
      ? null
      : startWorker({
          ports: rt.ports,
          sessions: rt.sessions,
          datasets: rt.datasets,
          files: rt.files,
          jobs: rt.jobs,
          listener,
          secret: cfg.credentialsSecret,
          concurrency: 4,
          pollMs: 40,
          heartbeatMs: opts.heartbeatMs ?? 40,
          staleMs: opts.staleMs ?? 60_000,
        });
  const app = createApp(cfg, { orchestrator: rt.orchestrator, teaching: rt.teaching, hub, db: rt.handle.db });

  return {
    cfg,
    rt,
    orch: rt.orchestrator,
    app,
    worker,
    listener,
    calls: fake.calls,
    scenario,
    schema,
    async idle(sessionId, timeoutMs = 15_000) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        if (!(await rt.jobs.active(sessionId))) return;
        if (Date.now() > end)
          throw new Error(`session ${sessionId} still busy after ${String(timeoutMs)} ms`);
        await new Promise((r) => setTimeout(r, 25));
      }
    },
    async close() {
      await worker?.stop();
      hub.close();
      await listener.close();
      await rt.close();
    },
    async abandon() {
      worker?.halt();
      hub.close();
      await listener.close();
      await rt.close();
    },
    async drop() {
      await withSchemaLock(async () => {
        const a = createDb(TEST_DATABASE_URL, { max: 1 });
        await sql.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).execute(a.db);
        await a.close();
      });
    },
  };
}
