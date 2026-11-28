import { describe, expect, it } from "vitest";
import { LIMITS } from "@narrata/schema/limits";
import { compileScenario } from "../../src/compiler/validate";
import { runScenario } from "../../src/engine/run";
import { BASE, mini } from "../support/scenarios";

describe("resource limits", () => {
  it("the compiler rejects a period longer than three years and says how long it may be", () => {
    const res = compileScenario({ ...BASE, meta: { ...BASE.meta, start: "2020-01-01", end: "2023-12-31" } });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const err = res.errors.find((e) => e.path === "meta.end");
      expect(err?.message).toContain(String(LIMITS.periodDays));
    }
  });

  it("a three-year period is fine", () => {
    expect(() => mini({ meta: { start: "2023-01-01", end: "2025-12-31" } })).not.toThrow();
  });

  it("the engine stops a run that would exceed the row limit instead of exhausting memory", () => {
    // 20 stores x 365 days x 1 visit: past a 5000-row budget early in the run
    const s = mini({
      entities: [{ name: "store", count: 20, idPrefix: "STO", fields: { id: { gen: "id" } } }],
      meta: { start: "2025-01-01", end: "2025-12-31" },
    });
    expect(() => runScenario(s, { maxRows: 5000 })).toThrow(/more than 5000 rows/);
    expect(() => runScenario(s, { maxRows: 50_000 })).not.toThrow();
  });

  it("the default budget is LIMITS.rows", () => {
    const s = mini({
      entities: [{ name: "store", count: 1_500_000, idPrefix: "STO", fields: { id: { gen: "id" } } }],
      meta: { scale: 2 },
    });
    expect(() => runScenario(s)).toThrow(new RegExp(`more than ${String(LIMITS.rows)} rows`));
  });

  it("scale above the limit is rejected by the contract", () => {
    const res = compileScenario({ ...BASE, meta: { ...BASE.meta, scale: LIMITS.scale + 1 } });
    expect(res.ok).toBe(false);
  });
});

describe("row budget covers every producer", () => {
  it("fails before generating entities whose scaled count exceeds the limit", () => {
    const s = mini({
      entities: [{ name: "store", count: 1_000_000, idPrefix: "STO", fields: { id: { gen: "id" } } }],
      meta: { scale: 3 },
    });
    // checked before any entity is generated, so this is instant
    expect(() => runScenario(s)).toThrow(/more than 2000000 rows/);
  });

  it("counts flow snapshot rows", () => {
    const s = mini({
      entities: [{ name: "store", count: 20, idPrefix: "STO", fields: { id: { gen: "id" } } }],
      processes: [
        {
          type: "arrival",
          id: "visit",
          table: "visit",
          per: ["store"],
          rate: 0,
          fields: { id: { gen: "id" } },
        },
      ],
      flows: [
        {
          id: "stock",
          keys: ["store"],
          initial: { gen: "const", value: 1 },
          snapshot: { table: "stock_daily" },
        },
      ],
      meta: { start: "2025-01-01", end: "2025-12-31" },
    });
    // 20 snapshot rows a day: 7300 a year
    expect(() => runScenario(s, { maxRows: 5000 })).toThrow(/more than 5000 rows/);
  });
});
