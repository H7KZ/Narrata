/**
 * Postgres tables (Kysely types). Migrations in ./migrations.ts are the source of truth for the DDL;
 * keep these interfaces in sync with them. JSON columns hold zod-validated contract values and are
 * parsed again where they are read.
 */
import type { ColumnType, Generated, Selectable } from "kysely";

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
/** jsonb: pg returns parsed values; we always write JSON text. */
type Json = ColumnType<unknown, string, string>;

export interface SessionsTable {
  id: string;
  status: string;
  input: Json;
  error: string | null;
  /** DatasetInfo[] in creation order. */
  datasets: ColumnType<unknown, string | undefined, string>;
  last_seq: Generated<number>;
  /** sha256 of the client address + salt: per-client job limits without storing the address. */
  client_hash: string;
  pinned: Generated<boolean>;
  /** Set for curated gallery sessions (read-only, never expire). */
  gallery_slug: string | null;
  /** { title, summary, tags, hash } of a gallery session. */
  gallery_meta: ColumnType<unknown, string | null | undefined, string | null>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  expires_at: Timestamp;
}

export interface SessionEventsTable {
  session_id: string;
  seq: number;
  event: Json;
  created_at: Generated<Timestamp>;
}

export interface SessionFilesTable {
  session_id: string;
  name: string;
  content: string;
  updated_at: Generated<Timestamp>;
}

export type JobState = "queued" | "running" | "done" | "failed" | "cancelled" | "interrupted";

export interface JobsTable {
  id: Generated<string>;
  session_id: string;
  kind: string;
  spec: Json;
  state: JobState;
  cancel_requested: Generated<boolean>;
  attempts: Generated<number>;
  locked_by: string | null;
  heartbeat_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  finished_at: Timestamp | null;
}

export interface JobSecretsTable {
  job_id: string;
  ciphertext: Buffer;
  iv: Buffer;
  tag: Buffer;
  created_at: Generated<Timestamp>;
}

export interface DatasetsTable {
  session_id: string;
  id: string;
  scenario: Json;
  evidence: Json;
  detective: Json | null;
  dashboard: Json | null;
  created_at: Generated<Timestamp>;
}

export interface DatasetComparesTable {
  session_id: string;
  dataset_id: string;
  other_id: string;
  diff: Json;
}

export interface DatasetTablesTable {
  session_id: string;
  dataset_id: string;
  name: string;
  visibility: "observed" | "ground_truth";
  columns: Json;
  row_count: number;
  parquet: Buffer;
}

export interface LlmCacheTable {
  key: string;
  model: string;
  schema_name: string;
  output: Json;
  created_at: Generated<Timestamp>;
}

export interface AssignmentsTable {
  id: string;
  session_id: string;
  dataset_id: string;
  title: string;
  brief: string;
  show_score: Generated<boolean>;
  reveal_at: ColumnType<string | null, string | null | undefined, string | null>;
  revealed: Generated<boolean>;
  manage_hash: string;
  created_at: Generated<Timestamp>;
}

export interface SubmissionsTable {
  id: string;
  assignment_id: string;
  name: string;
  findings: Json;
  score: Json;
  created_at: Generated<Timestamp>;
  /** SHA-256 of the student's receipt token (0004); null for older rows. */
  receipt_hash: ColumnType<string | null, string | null | undefined, string | null>;
  review: ColumnType<unknown, string | null | undefined, string | null>;
  reviewed_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
}

export interface DB {
  assignments: AssignmentsTable;
  submissions: SubmissionsTable;
  sessions: SessionsTable;
  session_events: SessionEventsTable;
  session_files: SessionFilesTable;
  jobs: JobsTable;
  job_secrets: JobSecretsTable;
  datasets: DatasetsTable;
  dataset_compares: DatasetComparesTable;
  dataset_tables: DatasetTablesTable;
  llm_cache: LlmCacheTable;
}

export type SessionRow = Selectable<SessionsTable>;
export type JobRow = Selectable<JobsTable>;
