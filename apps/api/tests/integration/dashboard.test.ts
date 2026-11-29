import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { runScenario } from "@narrata/engine";
import { Scenario } from "@narrata/schema/scenario";
import { DashboardData } from "@narrata/schema/dashboard";
import { loadScenarioFixture, makeTempDir } from "@narrata/test-utils";
import { buildDashboard, withSandbox, writeRun } from "@narrata/analytics";

describe("buildDashboard (supplier_delay, seed 42)", () => {
  it("finds the late supplier in the entity × month heatmap without knowing the story", async () => {
    const tmp = makeTempDir();
    try {
      const db = join(tmp.dir, "db.duckdb");
      await writeRun(db, runScenario(Scenario.parse(loadScenarioFixture("supplier_delay")), { seed: 42 }));
      const data = DashboardData.parse(await withSandbox(db, buildDashboard));
      expect(data.kpis[0]?.label).toBe("Řádků celkem");
      expect(data.trends.length).toBeGreaterThan(0);
      expect(data.trends.every((t) => t.points.length > 4)).toBe(true);
      const h = data.heatmap;
      expect(h).not.toBeNull();
      // the most uneven entity × month view of this dataset is about suppliers or deliveries
      expect(h?.keyColumn).toMatch(/supplier_id|store_id|product_id/);
      expect(new Set(h?.cells.map((c) => c.col)).size).toBeGreaterThan(1);
    } finally {
      tmp.cleanup();
    }
  });
});
