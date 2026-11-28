import { join, resolve } from "node:path";
import { z } from "zod";
import { findRepoRoot } from "@narrata/llm";
import { parseSecret } from "./credentials";

const SERVICES = ["cascade", "noiser", "dataer"] as const;
export type FakeService = (typeof SERVICES)[number];

/** Development-only secret; production refuses to start without CREDENTIALS_SECRET. */
const DEV_SECRET = "0".repeat(64);

const bool = (fallback: boolean) =>
  z
    .enum(["0", "1", "true", "false"])
    .optional()
    .transform((v) => (v === undefined ? fallback : v === "1" || v === "true"));

const list = z.string().transform((s) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean),
);

const Env = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().default("postgres://narrata:narrata@127.0.0.1:45432/narrata"),
  CREDENTIALS_SECRET: z.string().optional(),
  /** Salt for hashing client addresses (default: derived from CREDENTIALS_SECRET). */
  CLIENT_HASH_SALT: z.string().optional(),
  /** One origin or a comma list (e.g. the dev UI and the e2e UI). */
  CORS_ORIGIN: list.default(["http://localhost:3000"]),
  /** Behind Traefik: the client address is the last X-Forwarded-For hop Traefik appended. */
  TRUST_PROXY: bool(false),
  /** Server env keys may run jobs without BYOK headers (local development only). */
  ALLOW_ENV_KEYS: z.enum(["0", "1", "true", "false"]).optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  LLM_CACHE_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  MAX_JOBS_PER_CLIENT: z.coerce.number().int().min(1).max(20).default(2),
  /** Requests per minute per client on the whole API; expensive routes have their own lower limit. */
  RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(120),
  JOB_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(30),
  /** Read-only recorded LLM outputs shipped with the image (gallery and demo replays). */
  LLM_RECORDINGS_DIR: z.string().optional(),
  /** Services to replace with deterministic fakes (no LLM, no DuckDB): "cascade,noiser,dataer" or "all". */
  API_FAKE: z
    .string()
    .default("")
    .transform((s) =>
      (s.trim() === "all" ? [...SERVICES] : s.split(",")).map((x) => x.trim()).filter(Boolean),
    )
    .pipe(z.array(z.enum(SERVICES, { error: `must be a comma list of ${SERVICES.join(", ")} or "all"` }))),
  /** Delay per fake step in ms (UI testing: long enough to reload the page mid-run). */
  API_FAKE_DELAY_MS: z.coerce.number().int().min(0).default(400),
  /** Worker: concurrent jobs per worker process. */
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  APP_VERSION: z.string().default("dev"),
});

export interface ApiConfig {
  env: "development" | "production" | "test";
  port: number;
  databaseUrl: string;
  credentialsSecret: Buffer;
  clientHashSalt: string;
  corsOrigin: string[];
  trustProxy: boolean;
  allowEnvKeys: boolean;
  sessionTtlDays: number;
  llmCacheTtlDays: number;
  maxJobsPerClient: number;
  rateLimitPerMin: number;
  jobRateLimitPerHour: number;
  recordingsDir: string;
  /** Services served by fake ports (API_FAKE). */
  fake: FakeService[];
  fakeDelayMs: number;
  workerConcurrency: number;
  version: string;
  root: string;
  scenariosDir: string;
}

/** Validated at startup so misconfiguration fails fast with a readable message. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, root = findRepoRoot()): ApiConfig {
  const parsed = Env.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid API env:\n${z.prettifyError(parsed.error)}`);
  const e = parsed.data;
  const production = e.NODE_ENV === "production";
  if (production && !e.CREDENTIALS_SECRET)
    throw new Error("Invalid API env: CREDENTIALS_SECRET is required in production.");
  const secretRaw = e.CREDENTIALS_SECRET ?? DEV_SECRET;
  // opt-in even in development: without it a job without BYOK headers only replays recordings, so a
  // local run never spends the provider keys of a local env file by accident
  const allowEnvKeys = e.ALLOW_ENV_KEYS === "1" || e.ALLOW_ENV_KEYS === "true";
  if (production && allowEnvKeys)
    throw new Error("Invalid API env: ALLOW_ENV_KEYS must stay off in production.");
  return {
    env: e.NODE_ENV,
    port: e.API_PORT,
    databaseUrl: e.DATABASE_URL,
    credentialsSecret: parseSecret(secretRaw),
    clientHashSalt: e.CLIENT_HASH_SALT ?? `salt:${secretRaw}`,
    corsOrigin: e.CORS_ORIGIN,
    trustProxy: e.TRUST_PROXY,
    allowEnvKeys,
    sessionTtlDays: e.SESSION_TTL_DAYS,
    llmCacheTtlDays: e.LLM_CACHE_TTL_DAYS,
    maxJobsPerClient: e.MAX_JOBS_PER_CLIENT,
    rateLimitPerMin: e.RATE_LIMIT_PER_MIN,
    jobRateLimitPerHour: e.JOB_RATE_LIMIT_PER_HOUR,
    recordingsDir: e.LLM_RECORDINGS_DIR ? resolve(root, e.LLM_RECORDINGS_DIR) : join(root, ".cache", "llm"),
    fake: e.API_FAKE,
    fakeDelayMs: e.API_FAKE_DELAY_MS,
    workerConcurrency: e.WORKER_CONCURRENCY,
    version: e.APP_VERSION,
    root,
    scenariosDir: join(root, "scenarios"),
  };
}
