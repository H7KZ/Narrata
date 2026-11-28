/**
 * Temporary DuckDB files rebuilt from a dataset's Parquet blobs (Postgres is the only store). Each
 * process keeps the most recently used ones in its temp dir, so browsing tables or exporting does not
 * rebuild on every request; nothing here survives a restart and nothing needs to.
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PackedTable } from "@narrata/analytics";
import type { DatasetRepo } from "./datasets";

export interface DatasetFiles {
  /** Folder with `db.duckdb` (plus `export/` for downloads); rebuilt on demand. */
  dir(sessionId: string, datasetId: string): Promise<string>;
  /** Drops everything cached (tests, shutdown). */
  clear(): void;
}

export function datasetFiles(
  repo: Pick<DatasetRepo, "tables">,
  unpack: (tables: readonly PackedTable[], dbPath: string) => Promise<void>,
  opts: { root?: string; maxEntries?: number } = {},
): DatasetFiles {
  const root = opts.root ?? join(tmpdir(), `narrata-datasets-${String(process.pid)}`);
  const max = opts.maxEntries ?? 16;
  /** key -> folder, in least-recently-used order (Map keeps insertion order). */
  const ready = new Map<string, string>();
  const building = new Map<string, Promise<string>>();

  function touch(key: string, dir: string) {
    ready.delete(key);
    ready.set(key, dir);
    while (ready.size > max) {
      const [oldKey, oldDir] = ready.entries().next().value as [string, string];
      ready.delete(oldKey);
      rmSync(oldDir, { recursive: true, force: true });
    }
  }

  async function build(sessionId: string, datasetId: string, dir: string): Promise<string> {
    const tables = await repo.tables(sessionId, datasetId);
    if (tables.length === 0) throw new Error(`Dataset ${datasetId} has no stored tables.`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    await unpack(tables, join(dir, "db.duckdb"));
    return dir;
  }

  return {
    async dir(sessionId, datasetId) {
      const key = `${sessionId}/${datasetId}`;
      const cached = ready.get(key);
      if (cached && existsSync(join(cached, "db.duckdb"))) {
        touch(key, cached);
        return cached;
      }
      let pending = building.get(key);
      if (!pending) {
        pending = build(sessionId, datasetId, join(root, sessionId, datasetId)).finally(() => {
          building.delete(key);
        });
        building.set(key, pending);
      }
      const dir = await pending;
      touch(key, dir);
      return dir;
    },
    clear() {
      ready.clear();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
