/**
 * Worker loop: claims queued jobs (woken by NOTIFY, with a slow poll as a safety net), keeps a
 * heartbeat, honours cancel requests, and turns errors into readable session errors. Jobs of a worker
 * that died are reaped by whichever worker notices the missing heartbeat.
 */
import { hostname } from "node:os";
import type { CompileError } from "@narrata/schema/api";
import { unseal, type JobLlm } from "../credentials";
import { CHANNELS, type Listener } from "../db/notify";
import type { JobRepo } from "../store/jobs";
import { runJob, type JobDeps } from "./jobs";

export interface WorkerOptions extends JobDeps {
  jobs: JobRepo;
  listener: Listener;
  secret: Buffer;
  concurrency: number;
  log?: (msg: string) => void;
  heartbeatMs?: number;
  staleMs?: number;
  pollMs?: number;
}

export interface Worker {
  /** Resolves when every running job has finished (after `stop`). */
  stop(): Promise<void>;
  /** Claims jobs until the queue is empty or concurrency is full (tests call it directly). */
  tick(): Promise<void>;
  running(): number;
  /** Stops polling and listening at once, without waiting for running jobs (crash simulation). */
  halt(): void;
}

/** User-facing message for a failed job: domain messages pass, internals do not. */
export function jobErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return "Úloha selhala.";
  const known = [
    "CascadeStepError",
    "LlmCacheMiss",
    "LlmOutputInvalid",
    "EngineError",
    "WhatIfFailed",
    "QueryTimeout",
  ];
  if (known.includes(err.name) || (err as { errors?: unknown }).errors) return err.message;
  if (/API key|api key|401|Unauthorized|invalid x-api-key|authentication/i.test(err.message))
    return "Poskytovatel LLM odmítl klíč. Zkontroluj klíč a model v Nastavení.";
  if (/429|rate limit|quota|insufficient/i.test(err.message))
    return "Poskytovatel LLM hlásí limit nebo nedostatek kreditu. Zkus to později nebo jiný model.";
  if (/did not answer within|timeout/i.test(err.message)) return err.message;
  return "Úloha selhala na neočekávané chybě. Zkus to znovu; když se to opakuje, dej nám vědět.";
}

export function startWorker(opts: WorkerOptions): Worker {
  const id = `${hostname()}-${String(process.pid)}`;
  const log = opts.log ?? (() => undefined);
  const active = new Map<string, { abort: AbortController; done: Promise<void> }>();
  let stopped = false;
  let ticking: Promise<void> | undefined;

  async function execute(
    jobId: string,
    sessionId: string,
    spec: Parameters<typeof runJob>[2],
    abort: AbortController,
  ) {
    const heartbeat = setInterval(() => {
      void opts.jobs
        .heartbeat(jobId)
        .then(async (alive) => {
          if (!alive || (await opts.jobs.cancelRequested(jobId))) abort.abort(new Error("cancelled"));
        })
        .catch((err: unknown) => {
          log(`heartbeat ${jobId}: ${String(err)}`);
        });
    }, opts.heartbeatMs ?? 10_000);
    heartbeat.unref();
    let llm: JobLlm = { mode: "replay" }; // the key lives only in this scope, for the job's duration
    try {
      const sealed = await opts.jobs.secret(jobId);
      if (sealed) llm = unseal(opts.secret, sealed);
      const next = await runJob(opts, sessionId, spec, llm, abort.signal);
      abort.signal.throwIfAborted();
      // session first, job last: whoever waits for "no active job" then sees the final state
      await opts.sessions.update(sessionId, { status: next });
      await opts.jobs.finish(jobId, "done");
    } catch (err) {
      if (abort.signal.aborted) {
        await opts.sessions.update(sessionId, { status: spec.fallback });
        await opts.jobs.finish(jobId, "cancelled");
      } else {
        log(
          `job ${jobId} (${spec.kind}) failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
        );
        const message = jobErrorMessage(err);
        const errors = (err as { errors?: CompileError[] }).errors;
        await opts.sessions.emit(sessionId, { type: "error", message, ...(errors ? { errors } : {}) });
        await opts.sessions.update(sessionId, {
          status: spec.fallback === "cancelled" ? "failed" : spec.fallback,
          error: message,
        });
        await opts.jobs.finish(jobId, "failed");
      }
    } finally {
      clearInterval(heartbeat);
      active.delete(jobId);
      if (!stopped) void tick();
    }
  }

  async function claimLoop() {
    while (!stopped && active.size < opts.concurrency) {
      const job = await opts.jobs.claim(id);
      if (!job) return;
      const abort = new AbortController();
      const done = execute(job.id, job.sessionId, job.spec, abort).catch((err: unknown) => {
        // the database went away mid-job: the stale-job reaper marks it interrupted later
        log(`job ${job.id} could not be finalized: ${String(err)}`);
      });
      active.set(job.id, { abort, done });
    }
  }

  function tick(): Promise<void> {
    ticking ??= claimLoop()
      .catch((err: unknown) => {
        log(`claim failed: ${String(err)}`);
      })
      .finally(() => {
        ticking = undefined;
      });
    return ticking;
  }

  async function reap() {
    for (const job of await opts.jobs.reapStale(opts.staleMs ?? 60_000)) {
      log(`job ${job.id} lost its worker; session ${job.sessionId} interrupted`);
      await opts.sessions.update(job.sessionId, { status: "interrupted" });
    }
  }

  const offJobs = opts.listener.on(CHANNELS.jobs, () => void tick());
  const offCancel = opts.listener.on(CHANNELS.cancel, (jobId) => {
    // the heartbeat would notice within heartbeatMs; the notification makes it immediate
    void opts.jobs
      .cancelRequested(jobId)
      .then((yes) => {
        if (yes) active.get(jobId)?.abort.abort(new Error("cancelled"));
      })
      .catch((err: unknown) => {
        log(`cancel check failed: ${String(err)}`);
      });
  });
  opts.listener.onReconnect(() => void tick());
  const poll = setInterval(() => {
    void tick();
    void reap().catch((err: unknown) => {
      log(`reap failed: ${String(err)}`);
    });
  }, opts.pollMs ?? 5_000);
  poll.unref();
  void reap()
    .catch((err: unknown) => {
      log(`reap failed: ${String(err)}`);
    })
    .then(() => tick());

  return {
    tick,
    running: () => active.size,
    halt() {
      stopped = true;
      offJobs();
      offCancel();
      clearInterval(poll);
    },
    async stop() {
      stopped = true;
      offJobs();
      offCancel();
      clearInterval(poll);
      await Promise.allSettled([...active.values()].map((j) => j.done));
    },
  };
}
