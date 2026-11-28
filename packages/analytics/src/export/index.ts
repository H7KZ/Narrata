/**
 * Dataset downloads for the UI: the observed tables (schema `main`) only, never `truth` (the answer
 * key stays out of every export). CSV and Parquet are written by DuckDB and zipped; xlsx is built
 * here (one sheet per table); "duckdb" is the sandbox copy.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportSandbox, openStore, type Store } from "../store/duckdb";
import { isNumericType, mainTables, quoteIdent } from "../store/columns";
import { XLSX_MAX_ROWS, xlsx } from "./xlsx";
import { zip } from "./zip";

export const EXPORT_FORMATS = ["csv", "parquet", "xlsx", "duckdb"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export type ExportResult = { file: string; filename: string; contentType: string };

const DONE: Record<ExportFormat, Omit<ExportResult, "file">> = {
  duckdb: { filename: "dataset.duckdb", contentType: "application/octet-stream" },
  xlsx: {
    filename: "dataset.xlsx",
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  csv: { filename: "dataset-csv.zip", contentType: "application/zip" },
  parquet: { filename: "dataset-parquet.zip", contentType: "application/zip" },
};

const quoteLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;

/**
 * CSV formula injection: a text cell starting with = + - @ (or tab / CR) is run as a formula by
 * spreadsheet apps. Such cells get a leading apostrophe (OWASP recommendation); numbers stay numbers.
 */
export function csvSafeColumns(columns: readonly { name: string; type: string }[]): string {
  return columns
    .map((c) => {
      const col = quoteIdent(c.name);
      if (!/^(VARCHAR|TEXT|STRING)/i.test(c.type)) return col;
      return `CASE WHEN regexp_matches(${col}, '^[=+@\\t\\r-]') THEN '''' || ${col} ELSE ${col} END AS ${col}`;
    })
    .join(", ");
}

async function withStore<T>(dbPath: string, fn: (s: Store) => Promise<T>): Promise<T> {
  const store = await openStore(dbPath, { readOnly: true });
  try {
    return await fn(store);
  } finally {
    store.close();
  }
}

/** Writes the export into `outDir` (created, reused) and returns the file to send. */
export async function exportDataset(
  dbPath: string,
  format: ExportFormat,
  outDir: string,
): Promise<ExportResult> {
  mkdirSync(outDir, { recursive: true });
  // a dataset never changes after it is stored: an export written once is reused
  const done = DONE[format];
  if (existsSync(join(outDir, done.filename))) return { ...done, file: join(outDir, done.filename) };
  if (format === "duckdb") {
    const file = join(outDir, "dataset.duckdb");
    await exportSandbox(dbPath, file);
    return { file, filename: "dataset.duckdb", contentType: "application/octet-stream" };
  }
  if (format === "xlsx") {
    const sheets = await withStore(dbPath, async (s) => {
      const out = [];
      for (const t of await mainTables(s)) {
        const rows = await s.query(
          `SELECT * FROM main.${quoteIdent(t.table)} LIMIT ${String(XLSX_MAX_ROWS)}`,
        );
        const numeric = new Set(t.columns.filter((c) => isNumericType(c.type)).map((c) => c.name));
        out.push({ name: t.table, columns: t.columns.map((c) => c.name), numeric, rows });
      }
      return out;
    });
    const file = join(outDir, "dataset.xlsx");
    writeFileSync(file, xlsx(sheets));
    return {
      file,
      filename: "dataset.xlsx",
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }
  const ext = format === "csv" ? "csv" : "parquet";
  // a private parts dir per call: two concurrent exports of one dataset must not share files
  const tmp = mkdtempSync(join(outDir, `${ext}-parts-`));
  try {
    const names = await withStore(dbPath, async (s) => {
      const tables = await mainTables(s);
      for (const t of tables) {
        const target = quoteLiteral(join(tmp, `${t.table}.${ext}`).replaceAll("\\", "/"));
        const opts = format === "csv" ? "(HEADER, DELIMITER ',')" : "(FORMAT parquet)";
        const select = format === "csv" ? csvSafeColumns(t.columns) : "*";
        await s.conn.run(`COPY (SELECT ${select} FROM main.${quoteIdent(t.table)}) TO ${target} ${opts}`);
      }
      return tables.map((t) => `${t.table}.${ext}`);
    });
    const file = join(outDir, `dataset-${ext}.zip`);
    const part = `${file}.${String(process.pid)}-${String(Date.now())}.tmp`;
    writeFileSync(part, zip(names.map((name) => ({ name, data: readFileSync(join(tmp, name)) }))));
    renameSync(part, file);
    return { file, filename: `dataset-${ext}.zip`, contentType: "application/zip" };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
