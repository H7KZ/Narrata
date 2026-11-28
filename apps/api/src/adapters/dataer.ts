/** Analytics adapter: DuckDB store, Parquet packing, evidence, compare, detective, preview, export. */
import {
  buildDashboard,
  compareRuns,
  dailySeries,
  detective,
  exportDataset,
  listTables,
  packRun,
  previewTable,
  readTruthPoints,
  scoreFindings,
  runExpectations,
  storeRun,
  unpackRun,
  withSandbox,
} from "@narrata/analytics";
import type { Ports } from "../ports";
import type { LlmFactory } from "./llm";

export function dataerPort(llmFor: LlmFactory): Ports["dataer"] {
  return {
    // writeRun + FK integrity check (throws a readable error naming table.column)
    store: (run, dbPath) => storeRun(dbPath, run),
    pack: (dbPath) => packRun(dbPath),
    unpack: (tables, dbPath) => unpackRun(tables, dbPath),
    // LLM-written SQL runs only on a temporary read-only sandbox copy (AGENTS.md rule 5)
    evidence: (dbPath, expectations) =>
      withSandbox(dbPath, async (sandbox) => ({
        expectations: await runExpectations(sandbox, expectations),
        series: await dailySeries(sandbox),
      })),
    compare: (dbPathA, dbPathB) => compareRuns(dbPathA, dbPathB),
    dashboard: (dbPath) => withSandbox(dbPath, buildDashboard),
    score: async (dbPath, report) => ({
      report,
      score: scoreFindings(report.findings, await readTruthPoints(dbPath)),
    }),
    detective: (dbPath, { onEvent, signal, llm }) => detective(dbPath, { llm: llmFor(llm), onEvent, signal }),
    // schema `main` only, read-only; the table name is matched against the catalog, never spliced in
    tables: (dbPath) => listTables(dbPath),
    preview: (dbPath, table, limit) => previewTable(dbPath, table, limit),
    export: (dbPath, format, outDir) => exportDataset(dbPath, format, outDir),
  };
}
