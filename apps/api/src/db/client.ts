import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { DB } from "./schema";

// bigint (jobs.id, count(*)) as string, never a lossy number
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => v);
// DATE as the ISO text it is (never a local-time Date that shifts a day)
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export type Db = Kysely<DB>;

export interface DbHandle {
  db: Db;
  pool: pg.Pool;
  url: string;
  close(): Promise<void>;
}

/** One pool per process. `max` stays small: the API and worker replicas share one Postgres. */
export function createDb(url: string, opts: { max?: number; applicationName?: string } = {}): DbHandle {
  const pool = new pg.Pool({
    connectionString: url,
    max: opts.max ?? 10,
    application_name: opts.applicationName ?? "narrata",
    // a statement that hangs (lock wait, runaway query) must not hold a connection forever
    statement_timeout: 30_000,
    idle_in_transaction_session_timeout: 60_000,
  });
  const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  return {
    db,
    pool,
    url,
    async close() {
      await db.destroy();
    },
  };
}
