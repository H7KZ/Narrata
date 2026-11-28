/**
 * Job queue on Postgres (no Redis): the API enqueues, workers claim with FOR UPDATE SKIP LOCKED, a
 * heartbeat marks a job alive, and a job whose worker vanished (no heartbeat) is marked interrupted so
 * the user can resume it. At most one queued/running job per session (unique partial index).
 */
import { sql } from "kysely";
import { SessionCommand, SessionState } from "@narrata/schema/api";
import { z } from "zod";
import type { Sealed } from "../credentials";
import type { Db } from "../db/client";
import { CHANNELS, notify } from "../db/notify";
import type { JobRow, JobState } from "../db/schema";

/** What a job does; `fallback` = session status after a cancel or a recoverable error. */
export const JobSpec = z.object({
  kind: z.enum(["draft", "approve", "what_if", "edit_scenario", "detect"]),
  command: SessionCommand.optional(),
  fallback: SessionState.shape.status,
});
export type JobSpec = z.infer<typeof JobSpec>;

export class BusyError extends Error {
  override name = "BusyError";
  constructor(readonly status: string) {
    super(`Sezení právě zpracovává úlohu (${status}).`);
  }
}

export interface ClaimedJob {
  id: string;
  sessionId: string;
  spec: JobSpec;
  attempts: number;
}

const isUniqueViolation = (err: unknown) => (err as { code?: string } | null)?.code === "23505";

export function jobRepo(db: Db) {
  return {
    /** Queues a job with its sealed credentials; BusyError if the session already has an active job. */
    async enqueue(sessionId: string, spec: JobSpec, secret: Sealed | null): Promise<string> {
      let id: string;
      try {
        id = await db.transaction().execute(async (tx) => {
          const job = await tx
            .insertInto("jobs")
            .values({ session_id: sessionId, kind: spec.kind, spec: JSON.stringify(spec), state: "queued" })
            .returning("id")
            .executeTakeFirstOrThrow();
          if (secret)
            await tx
              .insertInto("job_secrets")
              .values({ job_id: job.id, ciphertext: secret.ciphertext, iv: secret.iv, tag: secret.tag })
              .execute();
          return job.id;
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw new BusyError("busy");
        throw err;
      }
      await notify(db, CHANNELS.jobs, id);
      return id;
    },

    /** Claims the oldest queued job for `worker`, or null. */
    async claim(worker: string): Promise<ClaimedJob | null> {
      const row = await db.transaction().execute(async (tx) => {
        const next = await tx
          .selectFrom("jobs")
          .select("id")
          .where("state", "=", "queued")
          .orderBy("created_at")
          .limit(1)
          .forUpdate()
          .skipLocked()
          .executeTakeFirst();
        if (!next) return undefined;
        return tx
          .updateTable("jobs")
          .set({ state: "running", locked_by: worker, heartbeat_at: sql`now()`, attempts: sql`attempts + 1` })
          .where("id", "=", next.id)
          .returningAll()
          .executeTakeFirstOrThrow();
      });
      return row
        ? { id: row.id, sessionId: row.session_id, spec: JobSpec.parse(row.spec), attempts: row.attempts }
        : null;
    },

    async heartbeat(id: string): Promise<boolean> {
      const r = await db
        .updateTable("jobs")
        .set({ heartbeat_at: sql`now()` })
        .where("id", "=", id)
        .where("state", "=", "running")
        .executeTakeFirst();
      return Number(r.numUpdatedRows) > 0;
    },

    /** Ends a job and deletes its credentials. */
    async finish(id: string, state: Exclude<JobState, "queued" | "running">): Promise<void> {
      await db.transaction().execute(async (tx) => {
        await tx.deleteFrom("job_secrets").where("job_id", "=", id).execute();
        await tx
          .updateTable("jobs")
          .set({ state, finished_at: sql`now()` })
          .where("id", "=", id)
          .execute();
      });
    },

    async secret(id: string): Promise<Sealed | null> {
      const r = await db
        .selectFrom("job_secrets")
        .select(["ciphertext", "iv", "tag"])
        .where("job_id", "=", id)
        .executeTakeFirst();
      return r ?? null;
    },

    async active(sessionId: string): Promise<JobRow | undefined> {
      return db
        .selectFrom("jobs")
        .selectAll()
        .where("session_id", "=", sessionId)
        .where("state", "in", ["queued", "running"])
        .executeTakeFirst();
    },

    /** The last job that did not finish well (resume re-runs it), if any. */
    async lastUnfinished(sessionId: string): Promise<JobSpec | null> {
      const r = await db
        .selectFrom("jobs")
        .select(["spec", "state"])
        .where("session_id", "=", sessionId)
        .orderBy("id", "desc")
        .limit(1)
        .executeTakeFirst();
      if (!r || r.state === "done") return null;
      return JobSpec.parse(r.spec);
    },

    /** Asks the worker running the session's job to stop (or drops a job that has not started). */
    async requestCancel(sessionId: string): Promise<{ queuedDropped: boolean; jobId?: string }> {
      const job = await this.active(sessionId);
      if (!job) return { queuedDropped: false };
      if (job.state === "queued") {
        const r = await db
          .updateTable("jobs")
          .set({ state: "cancelled", finished_at: sql`now()` })
          .where("id", "=", job.id)
          .where("state", "=", "queued")
          .executeTakeFirst();
        if (Number(r.numUpdatedRows) > 0) {
          await db.deleteFrom("job_secrets").where("job_id", "=", job.id).execute();
          return { queuedDropped: true, jobId: job.id };
        }
      }
      await db.updateTable("jobs").set({ cancel_requested: true }).where("id", "=", job.id).execute();
      await notify(db, CHANNELS.cancel, job.id);
      return { queuedDropped: false, jobId: job.id };
    },

    async cancelRequested(id: string): Promise<boolean> {
      const r = await db
        .selectFrom("jobs")
        .select("cancel_requested")
        .where("id", "=", id)
        .executeTakeFirst();
      return r?.cancel_requested ?? false;
    },

    /** Running jobs without a heartbeat for `staleMs`: marked interrupted, returned for session updates. */
    async reapStale(staleMs: number): Promise<{ id: string; sessionId: string }[]> {
      const rows = await db
        .updateTable("jobs")
        .set({ state: "interrupted", finished_at: sql`now()` })
        .where("state", "=", "running")
        .where("heartbeat_at", "<", new Date(Date.now() - staleMs))
        .returning(["id", "session_id"])
        .execute();
      if (rows.length)
        await db
          .deleteFrom("job_secrets")
          .where(
            "job_id",
            "in",
            rows.map((r) => r.id),
          )
          .execute();
      return rows.map((r) => ({ id: r.id, sessionId: r.session_id }));
    },
  };
}

export type JobRepo = ReturnType<typeof jobRepo>;
