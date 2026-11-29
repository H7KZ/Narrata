/**
 * Wiring shared by the API server, the worker and the tests: one database pool, repositories, the
 * LLM factory and the ports. Each process builds exactly one runtime.
 */
import { portsFor } from "./adapters";
import { llmFactory } from "./adapters/llm";
import type { ApiConfig } from "./config";
import { createDb, type DbHandle } from "./db/client";
import { migrate } from "./db/migrations";
import { createOrchestrator, type Orchestrator } from "./orchestrator";
import type { Ports } from "./ports";
import { datasetFiles, type DatasetFiles } from "./store/datasetFiles";
import { datasetRepo, type DatasetRepo } from "./store/datasets";
import { jobRepo, type JobRepo } from "./store/jobs";
import { pgLlmCache } from "./store/llmCache";
import { sessionRepo, type SessionRepo } from "./store/sessions";
import { teaching, type Teaching } from "./teaching";

export interface Runtime {
  handle: DbHandle;
  sessions: SessionRepo;
  jobs: JobRepo;
  datasets: DatasetRepo;
  files: DatasetFiles;
  ports: Ports;
  orchestrator: Orchestrator;
  teaching: Teaching;
  llmCache: ReturnType<typeof pgLlmCache>;
  close(): Promise<void>;
}

export async function createRuntime(
  cfg: ApiConfig,
  opts: { ports?: Ports; poolMax?: number; applicationName?: string; migrate?: boolean } = {},
): Promise<Runtime> {
  const handle = createDb(cfg.databaseUrl, {
    ...(opts.poolMax !== undefined && { max: opts.poolMax }),
    ...(opts.applicationName !== undefined && { applicationName: opts.applicationName }),
  });
  if (opts.migrate !== false) await migrate(handle.db as never);
  const sessions = sessionRepo(handle.db);
  const jobs = jobRepo(handle.db);
  const datasets = datasetRepo(handle.db);
  const llmCache = pgLlmCache(handle.db);
  const ports =
    opts.ports ?? portsFor(cfg, llmFactory({ cache: llmCache, recordingsDir: cfg.recordingsDir }));
  const files = datasetFiles(datasets, (tables, dbPath) => ports.dataer.unpack(tables, dbPath));
  const orchestrator = createOrchestrator({
    ports,
    sessions,
    jobs,
    datasets,
    files,
    secret: cfg.credentialsSecret,
    sessionTtlDays: cfg.sessionTtlDays,
    maxJobsPerClient: cfg.maxJobsPerClient,
  });
  return {
    teaching: teaching({ db: handle.db, ports, sessions, datasets, files }),
    handle,
    sessions,
    jobs,
    datasets,
    files,
    ports,
    orchestrator,
    llmCache,
    async close() {
      files.clear();
      await handle.close();
    },
  };
}
