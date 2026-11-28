/** API process: HTTP + SSE. Jobs run in the worker process (./worker.ts). */
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createListener } from "./db/notify";
import { createEventHub } from "./http/eventHub";
import { createRuntime } from "./runtime";

const cfg = loadConfig();
const rt = await createRuntime(cfg, { applicationName: "narrata-api" });
const listener = createListener(cfg.databaseUrl, (m) => {
  console.error(`[api] ${m}`);
});
const hub = createEventHub(listener);
const app = createApp(cfg, {
  orchestrator: rt.orchestrator,
  teaching: rt.teaching,
  hub,
  db: rt.handle.db,
  log: cfg.env !== "test",
});
if (cfg.fake.length) console.log(`API_FAKE: fake ${cfg.fake.join(", ")}`);

const server = serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  console.log(`api ${cfg.version} listening on :${String(info.port)}`);
});

async function shutdown(signal: string) {
  console.log(`api: ${signal}, shutting down`);
  server.close();
  hub.close();
  await listener.close();
  await rt.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
