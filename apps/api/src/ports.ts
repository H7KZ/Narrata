/**
 * What the API and the worker need from the domain packages. Real adapters live in ./adapters; tests
 * and `API_FAKE` swap in deterministic fakes. Each package owns its own loops: the worker only starts,
 * observes and cancels them.
 */
import type { RunDir } from "@narrata/agents";
import type { PackedTable } from "@narrata/analytics";
import type { ArtifactName, CascadeEvent } from "@narrata/schema/artifacts";
import type { Expectation, MetricDiff, TableInfo, TablePreview } from "@narrata/schema/evidence";
import type { RunResult } from "@narrata/schema/run";
import type { Scenario } from "@narrata/schema/scenario";
import type { DatasetEvidence, DetectiveResult, SessionInput } from "@narrata/schema/api";
import type { DashboardData } from "@narrata/schema/dashboard";
import type { JobLlm } from "./credentials";

export const EXPORT_FORMATS = ["xlsx", "csv", "parquet", "duckdb"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export type ExportFile = { file: string; filename: string; contentType: string };

export interface JobOptions {
  onEvent: (e: CascadeEvent) => void;
  signal: AbortSignal;
  /** Which model and key the job's LLM calls use (BYOK, replay of recordings, or server env). */
  llm: JobLlm;
}

export interface Ports {
  cascade: {
    /**
     * Runs steps up to and including `until`, reusing artifact files already in `dir`. `expectations`:
     * ids of the hypotheses the user kept (approve settings); only those gate A5. Omitted = all.
     */
    run(
      input: SessionInput,
      opts: JobOptions & {
        dir: RunDir;
        runId: string;
        until: ArtifactName;
        expectations?: readonly string[] | undefined;
      },
    ): Promise<void>;
    /** Counterfactual: returns a new scenario; the cascade owns its own validation loop. */
    whatIf(question: string, base: Scenario, opts: JobOptions): Promise<Scenario>;
  };
  noiser: {
    /** Runs in a worker thread (`runScenarioInWorker`), so the process stays responsive. */
    run(scenario: Scenario, seed: number): Promise<RunResult>;
  };
  dataer: {
    /** Writes a run into a fresh DuckDB file and checks referential integrity. */
    store(run: RunResult, dbPath: string): Promise<void>;
    /** Every table of a DuckDB file as Parquet (what Postgres stores). */
    pack(dbPath: string): Promise<PackedTable[]>;
    /** Rebuilds a DuckDB file from packed tables. */
    unpack(tables: readonly PackedTable[], dbPath: string): Promise<void>;
    /** Runs the scenario's expectations (SQL hypotheses) on a sandbox copy + standard series. */
    evidence(dbPath: string, expectations: Expectation[]): Promise<DatasetEvidence>;
    compare(dbPathA: string, dbPathB: string): Promise<MetricDiff[]>;
    detective(dbPath: string, opts: JobOptions): Promise<DetectiveResult>;
    /** Automatic dashboard data (observed tables only, read-only sandbox, no LLM). */
    dashboard(dbPath: string): Promise<DashboardData>;
    /** Scores a detective report written elsewhere (gallery cases) against the dataset's truth. */
    score(dbPath: string, report: DetectiveResult["report"]): Promise<DetectiveResult>;
    /** Observed tables with row counts (Data view, dataset totals). Read-only. */
    tables(dbPath: string): Promise<TableInfo[]>;
    /** First `limit` rows of one observed table; rejects unknown and ground-truth tables. */
    preview(dbPath: string, table: string, limit: number): Promise<TablePreview>;
    /** Download of the observed tables (never truth) as one file written into `outDir`. */
    export(dbPath: string, format: ExportFormat, outDir: string): Promise<ExportFile>;
  };
}
