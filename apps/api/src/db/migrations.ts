/**
 * Schema migrations, applied at startup of the API and the worker (Kysely's migrator takes a lock, so
 * concurrent starts are safe). Rollback-safe rule: a migration only adds (tables, columns, indexes);
 * dropping or renaming happens in a later release, once no deployed code needs the old shape.
 *
 * `datasets.scenario` and `jobs.spec` (which can carry an edited scenario) are `json`, not `jsonb`: jsonb reorders object keys, and the order of a record's
 * fields is meaningful in a scenario (self.* sees only fields declared earlier).
 */
import { sql, type Kysely } from "kysely";
import { Migrator, type Migration, type MigrationProvider } from "kysely/migration";

const INIT = `
CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  status text NOT NULL,
  input jsonb NOT NULL,
  error text,
  datasets jsonb NOT NULL DEFAULT '[]',
  last_seq integer NOT NULL DEFAULT 0,
  client_hash text NOT NULL,
  pinned boolean NOT NULL DEFAULT false,
  gallery_slug text UNIQUE,
  gallery_meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expires_idx ON sessions (expires_at) WHERE NOT pinned;

CREATE TABLE session_events (
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  seq integer NOT NULL,
  event jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, seq)
);

CREATE TABLE session_files (
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  name text NOT NULL,
  content text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, name)
);

CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  kind text NOT NULL,
  spec json NOT NULL,
  state text NOT NULL,
  cancel_requested boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  locked_by text,
  heartbeat_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE UNIQUE INDEX jobs_one_active_per_session ON jobs (session_id) WHERE state IN ('queued', 'running');
CREATE INDEX jobs_queued_idx ON jobs (created_at) WHERE state = 'queued';

CREATE TABLE job_secrets (
  job_id bigint PRIMARY KEY REFERENCES jobs (id) ON DELETE CASCADE,
  ciphertext bytea NOT NULL,
  iv bytea NOT NULL,
  tag bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE datasets (
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  id text NOT NULL,
  scenario json NOT NULL,
  evidence jsonb NOT NULL,
  detective jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, id)
);

CREATE TABLE dataset_compares (
  session_id uuid NOT NULL,
  dataset_id text NOT NULL,
  other_id text NOT NULL,
  diff jsonb NOT NULL,
  PRIMARY KEY (session_id, dataset_id, other_id),
  FOREIGN KEY (session_id, dataset_id) REFERENCES datasets (session_id, id) ON DELETE CASCADE
);

CREATE TABLE dataset_tables (
  session_id uuid NOT NULL,
  dataset_id text NOT NULL,
  name text NOT NULL,
  visibility text NOT NULL CHECK (visibility IN ('observed', 'ground_truth')),
  columns jsonb NOT NULL,
  row_count integer NOT NULL,
  parquet bytea NOT NULL,
  PRIMARY KEY (session_id, dataset_id, visibility, name),
  FOREIGN KEY (session_id, dataset_id) REFERENCES datasets (session_id, id) ON DELETE CASCADE
);

CREATE TABLE llm_cache (
  key text PRIMARY KEY,
  model text NOT NULL,
  schema_name text NOT NULL,
  output jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX llm_cache_created_idx ON llm_cache (created_at);
`;

const TEACHING = `
CREATE TABLE assignments (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL,
  dataset_id text NOT NULL,
  title text NOT NULL,
  brief text NOT NULL,
  show_score boolean NOT NULL DEFAULT true,
  reveal_at date,
  revealed boolean NOT NULL DEFAULT false,
  manage_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, dataset_id) REFERENCES datasets (session_id, id) ON DELETE CASCADE
);

CREATE TABLE submissions (
  id uuid PRIMARY KEY,
  assignment_id uuid NOT NULL REFERENCES assignments (id) ON DELETE CASCADE,
  name text NOT NULL,
  findings jsonb NOT NULL,
  score jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX submissions_assignment_idx ON submissions (assignment_id, created_at);
`;

const migrations: Record<string, Migration> = {
  "0001_init": {
    async up(db: Kysely<unknown>) {
      await sql.raw(INIT).execute(db);
    },
  },
  "0002_dataset_dashboard": {
    async up(db: Kysely<unknown>) {
      await sql`ALTER TABLE datasets ADD COLUMN IF NOT EXISTS dashboard jsonb`.execute(db);
    },
  },
  "0003_teaching": {
    async up(db: Kysely<unknown>) {
      await sql.raw(TEACHING).execute(db);
    },
  },
  /** Lecturer's manual review and the student's receipt (add-only, all nullable). */
  "0004_submission_review": {
    async up(db: Kysely<unknown>) {
      await sql`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS receipt_hash text`.execute(db);
      await sql`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS review jsonb`.execute(db);
      await sql`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS reviewed_at timestamptz`.execute(db);
    },
  },
};

const provider: MigrationProvider = { getMigrations: () => Promise.resolve(migrations) };

/** Applies pending migrations and returns their names; throws naming the migration that failed. */
export async function migrate(db: Kysely<unknown>): Promise<string[]> {
  // the migrator's bookkeeping tables live in the connection's schema; without this it finds another
  // schema's lock table (several test schemas in one database) and never creates its own
  const { rows } = await sql<{ schema: string }>`SELECT current_schema() AS schema`.execute(db);
  const migrationTableSchema = rows[0]?.schema ?? "public";
  const { error, results } = await new Migrator({ db, provider, migrationTableSchema }).migrateToLatest();
  if (error) {
    const failed = results?.find((r) => r.status === "Error")?.migrationName ?? "unknown";
    throw new Error(
      `Migration ${failed} failed: ${error instanceof Error ? error.message : JSON.stringify(error)}`,
    );
  }
  return (results ?? []).filter((r) => r.status === "Success").map((r) => r.migrationName);
}

export const MIGRATION_NAMES = Object.keys(migrations);
