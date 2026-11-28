/**
 * Sessions, their event log and their run files in Postgres. Every write that the UI must see emits a
 * NOTIFY, so SSE streams on any API replica wake up; the tables stay the source of truth.
 */
import { sql } from "kysely";
import type { RunDir } from "@narrata/agents";
import { assertRunFileName } from "@narrata/agents";
import {
  DatasetInfo,
  GalleryMeta,
  SessionEvent,
  SessionInput,
  SessionState,
  type SessionStatus,
} from "@narrata/schema/api";
import type { Db } from "../db/client";
import { CHANNELS, notify } from "../db/notify";
import type { SessionRow } from "../db/schema";

export class NotFoundError extends Error {
  override name = "NotFoundError";
}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isSessionId = (id: string) => SESSION_ID.test(id);

/** A new event without the fields the store assigns. */
export type NewEvent = SessionEvent extends infer E
  ? E extends SessionEvent
    ? Omit<E, "seq" | "at">
    : never
  : never;

function toState(row: SessionRow): SessionState {
  return SessionState.parse({
    id: row.id,
    status: row.status,
    input: SessionInput.parse(row.input),
    datasets: DatasetInfo.array().parse(row.datasets),
    ...(row.error ? { error: row.error } : {}),
    ...(row.gallery_slug ? { gallery: row.gallery_slug } : {}),
  });
}

export function sessionRepo(db: Db) {
  async function row(id: string): Promise<SessionRow> {
    if (!isSessionId(id)) throw new NotFoundError(`Sezení "${id}" neexistuje.`);
    const r = await db.selectFrom("sessions").selectAll().where("id", "=", id).executeTakeFirst();
    if (!r) throw new NotFoundError(`Sezení "${id}" neexistuje.`);
    return r;
  }

  return {
    row,
    async get(id: string): Promise<SessionState> {
      return toState(await row(id));
    },

    async create(s: {
      id: string;
      status: SessionStatus;
      input: SessionInput;
      clientHash: string;
      ttlDays: number;
      gallerySlug?: string;
      galleryMeta?: GalleryMeta;
    }): Promise<void> {
      await db
        .insertInto("sessions")
        .values({
          id: s.id,
          status: s.status,
          input: JSON.stringify(s.input),
          client_hash: s.clientHash,
          gallery_slug: s.gallerySlug ?? null,
          gallery_meta: s.galleryMeta ? JSON.stringify(s.galleryMeta) : null,
          pinned: s.gallerySlug !== undefined,
          expires_at: new Date(Date.now() + s.ttlDays * 86_400_000),
        })
        .execute();
    },

    /** Applies a patch; a status change also appends and announces a `status` event. */
    async update(
      id: string,
      patch: { status?: SessionStatus; error?: string | null; datasets?: DatasetInfo[] },
    ): Promise<void> {
      await db
        .updateTable("sessions")
        .set({
          ...(patch.status !== undefined && { status: patch.status }),
          ...(patch.error !== undefined && { error: patch.error }),
          ...(patch.datasets !== undefined && { datasets: JSON.stringify(patch.datasets) }),
          updated_at: sql`now()`,
        })
        .where("id", "=", id)
        .execute();
      if (patch.status !== undefined) await this.emit(id, { type: "status", status: patch.status });
    },

    /** Appends an event with the next seq (row lock on the session serializes writers) and announces it. */
    async emit(id: string, event: NewEvent): Promise<number> {
      const seq = await db.transaction().execute(async (tx) => {
        const r = await tx
          .updateTable("sessions")
          .set({ last_seq: sql`last_seq + 1` })
          .where("id", "=", id)
          .returning("last_seq")
          .executeTakeFirstOrThrow();
        const full = SessionEvent.parse({ ...event, seq: r.last_seq, at: Date.now() });
        await tx
          .insertInto("session_events")
          .values({ session_id: id, seq: r.last_seq, event: JSON.stringify(full) })
          .execute();
        return r.last_seq;
      });
      await notify(db, CHANNELS.events, `${id}:${String(seq)}`);
      return seq;
    },

    async events(id: string, afterSeq = 0): Promise<SessionEvent[]> {
      const rows = await db
        .selectFrom("session_events")
        .select("event")
        .where("session_id", "=", id)
        .where("seq", ">", afterSeq)
        .orderBy("seq")
        .execute();
      return rows.map((r) => SessionEvent.parse(r.event));
    },

    async lastSeq(id: string): Promise<number> {
      return (await row(id)).last_seq;
    },

    /** Busy sessions of one client (per-client concurrency limit). */
    async activeJobsOf(clientHash: string): Promise<number> {
      const r = await db
        .selectFrom("jobs")
        .innerJoin("sessions", "sessions.id", "jobs.session_id")
        .select(sql<string>`count(*)`.as("n"))
        .where("sessions.client_hash", "=", clientHash)
        .where("jobs.state", "in", ["queued", "running"])
        .executeTakeFirstOrThrow();
      return Number(r.n);
    },

    async gallery(): Promise<
      {
        id: string;
        slug: string;
        status: string;
        input: SessionInput;
        datasets: number;
        meta: GalleryMeta | null;
      }[]
    > {
      const rows = await db
        .selectFrom("sessions")
        .select(["id", "gallery_slug", "status", "input", "datasets", "gallery_meta"])
        .where("gallery_slug", "is not", null)
        .orderBy("gallery_slug")
        .execute();
      return rows.map((r) => ({
        id: r.id,
        slug: r.gallery_slug ?? "",
        status: r.status,
        input: SessionInput.parse(r.input),
        datasets: DatasetInfo.array().parse(r.datasets).length,
        meta: r.gallery_meta ? GalleryMeta.parse(r.gallery_meta) : null,
      }));
    },

    /** Removes a gallery session so it can be seeded again from a changed case file. */
    async deleteGallery(slug: string): Promise<void> {
      await db.deleteFrom("sessions").where("gallery_slug", "=", slug).execute();
    },

    /** Deletes expired, unpinned sessions (cascades to events, files, jobs, datasets). */
    async deleteExpired(): Promise<number> {
      const r = await db
        .deleteFrom("sessions")
        .where("pinned", "=", false)
        .where("expires_at", "<", new Date())
        .executeTakeFirst();
      return Number(r.numDeletedRows);
    },

    /** The session's run files as a cascade `RunDir`. */
    runDir(id: string): RunDir {
      return {
        async read(name) {
          assertRunFileName(name);
          const r = await db
            .selectFrom("session_files")
            .select("content")
            .where("session_id", "=", id)
            .where("name", "=", name)
            .executeTakeFirst();
          return r?.content;
        },
        async write(name, text) {
          assertRunFileName(name);
          await db
            .insertInto("session_files")
            .values({ session_id: id, name, content: text })
            .onConflict((oc) =>
              oc.columns(["session_id", "name"]).doUpdateSet({ content: text, updated_at: sql`now()` }),
            )
            .execute();
        },
        async remove(name) {
          assertRunFileName(name);
          await db
            .deleteFrom("session_files")
            .where("session_id", "=", id)
            .where("name", "=", name)
            .execute();
        },
        async list() {
          const rows = await db
            .selectFrom("session_files")
            .select("name")
            .where("session_id", "=", id)
            .execute();
          return rows.map((r) => r.name);
        },
      };
    },
  };
}

export type SessionRepo = ReturnType<typeof sessionRepo>;
