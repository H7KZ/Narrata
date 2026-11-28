/** Worker process: runs queued jobs (LLM cascade, generation, detective) and the retention sweep. */
import { loadConfig } from "./config";
import { createListener } from "./db/notify";
import { createRuntime } from "./runtime";
import { seedGallery } from "./gallery";
import { startWorker } from "./worker/runner";

const cfg = loadConfig();
const rt = await createRuntime(cfg, { applicationName: "narrata-worker", poolMax: 6 });
const log = (m: string) => {
  console.log(`[worker] ${m}`);
};
const listener = createListener(cfg.databaseUrl, log);
const worker = startWorker({
  ports: rt.ports,
  sessions: rt.sessions,
  datasets: rt.datasets,
  files: rt.files,
  jobs: rt.jobs,
  listener,
  secret: cfg.credentialsSecret,
  concurrency: cfg.workerConcurrency,
  log,
});

/** Hourly: expired sessions (cascades to their data) and old LLM cache entries. */
async function sweep() {
  try {
    const sessions = await rt.sessions.deleteExpired();
    const cache = await rt.llmCache.prune(cfg.llmCacheTtlDays);
    if (sessions || cache)
      log(`retention: ${String(sessions)} sessions, ${String(cache)} cache entries removed`);
  } catch (err) {
    log(`retention failed: ${String(err)}`);
  }
}
void sweep();
// the gallery needs no LLM: a fresh deployment has explorable examples before anyone enters a key
void seedGallery(rt, cfg.scenariosDir, log).catch((err: unknown) => {
  log(`gallery seed failed: ${err instanceof Error ? err.message : String(err)}`);
});
const sweepTimer = setInterval(() => void sweep(), 3_600_000);
log(`started (concurrency ${String(cfg.workerConcurrency)})`);

async function shutdown(signal: string) {
  log(`${signal}: finishing running jobs`);
  clearInterval(sweepTimer);
  await worker.stop();
  await listener.close();
  await rt.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
