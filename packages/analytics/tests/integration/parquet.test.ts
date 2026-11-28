import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { join } from "node:path";
import { makeTempDir } from "@narrata/test-utils";
import type { RunResult } from "@narrata/schema/run";
import { openStore, writeRun } from "../../src/store/duckdb";
import { packRun, unpackRun } from "../../src/store/parquet";

const run: RunResult = {
  meta: { scenarioId: "t", seed: 7, scenarioHash: "h", engineVersion: "1" },
  storyPoints: [],
  tables: [
    {
      name: "sale",
      visibility: "observed",
      rows: [
        { id: "s1", date: "2025-01-01", amount: 10.5, note: "ř" },
        { id: "s2", date: "2025-01-02", amount: 3, note: null },
      ],
    },
    { name: "lost_sale", visibility: "ground_truth", rows: [{ id: "l1", qty: 2 }] },
  ],
};

describe("packRun / unpackRun", () => {
  let dir = "";
  let cleanup = () => {};
  beforeEach(() => {
    ({ dir, cleanup } = makeTempDir());
  });
  afterEach(() => {
    cleanup();
  });

  it("round-trips every table with its schema, types and rows", async () => {
    const src = join(dir, "src.duckdb");
    await writeRun(src, run);
    const packed = await packRun(src);
    const names = packed.map((t) => `${t.visibility}:${t.name}`).sort();
    expect(names).toContain("observed:sale");
    expect(names).toContain("ground_truth:lost_sale");
    expect(names).toContain("ground_truth:run_meta");
    const sale = packed.find((t) => t.name === "sale");
    expect(sale?.rowCount).toBe(2);
    expect(sale?.columns.find((c) => c.name === "date")?.type).toBe("DATE");

    const dest = join(dir, "dest.duckdb");
    await unpackRun(packed, dest);
    const store = await openStore(dest, { readOnly: true });
    try {
      const rows = await store.query("SELECT id, amount, note, typeof(date) AS t FROM main.sale ORDER BY id");
      expect(rows).toEqual([
        { id: "s1", amount: 10.5, note: "ř", t: "DATE" },
        { id: "s2", amount: 3, note: null, t: "DATE" },
      ]);
      const truth = await store.query("SELECT qty FROM truth.lost_sale");
      // BIGINT comes back as a JSON-safe string, as from writeRun itself
      expect(truth).toEqual([{ qty: "2" }]);
    } finally {
      store.close();
    }
  });

  it("refuses a table name that is not an identifier", async () => {
    await expect(
      unpackRun(
        [{ name: 'x"; DROP', visibility: "observed", columns: [], rowCount: 0, parquet: Buffer.alloc(0) }],
        join(dir, "bad.duckdb"),
      ),
    ).rejects.toThrow(/Invalid table name/);
  });
});
