/**
 * A dataset as portable Parquet blobs (one per table), so the server keeps no DuckDB files: the worker
 * packs a freshly written run, the API stores the blobs in Postgres, and any process rebuilds a
 * temporary DuckDB file from them when it needs to query (`unpackRun`).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./duckdb";

export interface PackedTable {
  name: string;
  visibility: "observed" | "ground_truth";
  columns: { name: string; type: string }[];
  rowCount: number;
  parquet: Buffer;
}

const quoteIdent = (name: string) => `"${name.replaceAll('"', '""')}"`;
const quoteLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;
const IDENT = /^[a-z][a-z0-9_]*$/;

/** Every table of schemas `main` (observed) and `truth` (ground truth) as Parquet. */
export async function packRun(dbPath: string): Promise<PackedTable[]> {
  const store = await openStore(dbPath, { readOnly: true });
  const tmp = mkdtempSync(join(tmpdir(), "narrata-pack-"));
  try {
    const cols = await store.query(
      `SELECT table_schema AS s, table_name AS t, column_name AS c, data_type AS d
       FROM information_schema.columns WHERE table_schema IN ('main', 'truth')
       ORDER BY table_schema, table_name, ordinal_position`,
    );
    const tables = new Map<string, PackedTable & { schema: string }>();
    for (const r of cols) {
      const schema = String(r.s);
      const name = String(r.t);
      const key = `${schema}.${name}`;
      const entry = tables.get(key) ?? {
        schema,
        name,
        visibility: schema === "main" ? ("observed" as const) : ("ground_truth" as const),
        columns: [],
        rowCount: 0,
        parquet: Buffer.alloc(0),
      };
      entry.columns.push({ name: String(r.c), type: String(r.d) });
      tables.set(key, entry);
    }
    const out: PackedTable[] = [];
    let i = 0;
    for (const t of tables.values()) {
      const file = join(tmp, `${String(i++)}.parquet`);
      const from = `${t.schema}.${quoteIdent(t.name)}`;
      await store.conn.run(
        `COPY (SELECT * FROM ${from}) TO ${quoteLiteral(file.replaceAll("\\", "/"))} (FORMAT parquet, COMPRESSION zstd)`,
      );
      const [count] = await store.query(`SELECT count(*)::DOUBLE AS n FROM ${from}`);
      out.push({
        name: t.name,
        visibility: t.visibility,
        columns: t.columns,
        rowCount: Number(count?.n ?? 0),
        parquet: readFileSync(file),
      });
    }
    return out;
  } finally {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Rebuilds a DuckDB file (`main` + `truth`) from packed tables. Table names must be identifiers. */
export async function unpackRun(tables: readonly PackedTable[], dbPath: string): Promise<void> {
  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}.wal`, { force: true });
  const store = await openStore(dbPath);
  const tmp = mkdtempSync(join(tmpdir(), "narrata-unpack-"));
  try {
    await store.conn.run("CREATE SCHEMA IF NOT EXISTS truth");
    let i = 0;
    for (const t of tables) {
      if (!IDENT.test(t.name)) throw new Error(`Invalid table name "${t.name}"`);
      const schema = t.visibility === "observed" ? "main" : "truth";
      const file = join(tmp, `${String(i++)}.parquet`);
      writeFileSync(file, t.parquet);
      await store.conn.run(
        `CREATE TABLE ${schema}.${quoteIdent(t.name)} AS SELECT * FROM read_parquet(${quoteLiteral(file.replaceAll("\\", "/"))})`,
      );
    }
  } finally {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}
