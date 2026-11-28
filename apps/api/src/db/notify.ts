/**
 * Postgres LISTEN/NOTIFY: how API replicas learn about new session events and how the worker learns
 * about new and cancelled jobs, without polling. One dedicated connection per process, reconnected
 * with backoff; listeners re-sync from the tables after a reconnect (`onReconnect`), so a dropped
 * notification is never lost state, only a later wake-up.
 */
import pg from "pg";
import { sql } from "kysely";
import type { Db } from "./client";

export const CHANNELS = {
  /** payload "<sessionId>:<seq>" */
  events: "narrata_events",
  /** payload job id */
  jobs: "narrata_jobs",
  /** payload job id */
  cancel: "narrata_cancel",
} as const;
export type Channel = (typeof CHANNELS)[keyof typeof CHANNELS];

export async function notify(db: Db, channel: Channel, payload: string): Promise<void> {
  await sql`SELECT pg_notify(${channel}, ${payload})`.execute(db);
}

type Handler = (payload: string) => void;

export interface Listener {
  on(channel: Channel, fn: Handler): () => void;
  /** Called after every (re)connect, so state that may have changed meanwhile can be re-read. */
  onReconnect(fn: () => void): void;
  close(): Promise<void>;
}

export function createListener(url: string, log: (msg: string) => void = () => undefined): Listener {
  const handlers = new Map<string, Set<Handler>>();
  const reconnectHandlers = new Set<() => void>();
  let client: pg.Client | undefined;
  let closed = false;
  let delay = 500;

  async function connect(): Promise<void> {
    if (closed) return;
    const c = new pg.Client({ connectionString: url, application_name: "narrata-listen" });
    c.on("notification", (msg) => {
      for (const fn of handlers.get(msg.channel) ?? []) fn(msg.payload ?? "");
    });
    c.on("error", (err) => {
      log(`listener error: ${err.message}`);
    });
    c.on("end", () => {
      client = undefined;
      if (!closed) scheduleReconnect();
    });
    try {
      await c.connect();
      for (const channel of Object.values(CHANNELS)) await c.query(`LISTEN ${channel}`);
      client = c;
      delay = 500;
      for (const fn of reconnectHandlers) fn();
    } catch (err) {
      log(`listener connect failed: ${err instanceof Error ? err.message : String(err)}`);
      await c.end().catch(() => undefined);
      scheduleReconnect();
    }
  }

  function scheduleReconnect(): void {
    if (closed) return;
    const t = setTimeout(() => void connect(), delay);
    t.unref();
    delay = Math.min(delay * 2, 15_000);
  }

  void connect();

  return {
    on(channel, fn) {
      const set = handlers.get(channel) ?? new Set();
      set.add(fn);
      handlers.set(channel, set);
      return () => set.delete(fn);
    },
    onReconnect(fn) {
      reconnectHandlers.add(fn);
    },
    async close() {
      closed = true;
      await client?.end().catch(() => undefined);
    },
  };
}
