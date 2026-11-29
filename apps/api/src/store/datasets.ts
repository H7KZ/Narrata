/** Generated datasets: scenario, evidence, detective result and the tables as Parquet blobs. */
import type { PackedTable } from "@narrata/analytics";
import { DatasetEvidence, DetectiveResult } from "@narrata/schema/api";
import { DashboardData } from "@narrata/schema/dashboard";
import { MetricDiff } from "@narrata/schema/evidence";
import type { Scenario } from "@narrata/schema/scenario";
import type { Db } from "../db/client";

export function datasetRepo(db: Db) {
  return {
    async insert(d: {
      sessionId: string;
      id: string;
      scenario: Scenario;
      evidence: DatasetEvidence;
      tables: readonly PackedTable[];
    }): Promise<void> {
      await db.transaction().execute(async (tx) => {
        await tx
          .insertInto("datasets")
          .values({
            session_id: d.sessionId,
            id: d.id,
            scenario: JSON.stringify(d.scenario),
            evidence: JSON.stringify(d.evidence),
          })
          .execute();
        for (const t of d.tables)
          await tx
            .insertInto("dataset_tables")
            .values({
              session_id: d.sessionId,
              dataset_id: d.id,
              name: t.name,
              visibility: t.visibility,
              columns: JSON.stringify(t.columns),
              row_count: t.rowCount,
              parquet: t.parquet,
            })
            .execute();
      });
    },

    async scenario(sessionId: string, id: string): Promise<unknown> {
      const r = await db
        .selectFrom("datasets")
        .select("scenario")
        .where("session_id", "=", sessionId)
        .where("id", "=", id)
        .executeTakeFirst();
      return r?.scenario;
    },

    async evidence(sessionId: string, id: string): Promise<DatasetEvidence | undefined> {
      const r = await db
        .selectFrom("datasets")
        .select("evidence")
        .where("session_id", "=", sessionId)
        .where("id", "=", id)
        .executeTakeFirst();
      return r ? DatasetEvidence.parse(r.evidence) : undefined;
    },

    async detective(sessionId: string, id: string): Promise<DetectiveResult | null> {
      const r = await db
        .selectFrom("datasets")
        .select("detective")
        .where("session_id", "=", sessionId)
        .where("id", "=", id)
        .executeTakeFirst();
      return r?.detective ? DetectiveResult.parse(r.detective) : null;
    },

    async setDetective(sessionId: string, id: string, result: DetectiveResult): Promise<void> {
      await db
        .updateTable("datasets")
        .set({ detective: JSON.stringify(result) })
        .where("session_id", "=", sessionId)
        .where("id", "=", id)
        .execute();
    },

    async dashboard(sessionId: string, id: string): Promise<DashboardData | null> {
      const r = await db
        .selectFrom("datasets")
        .select("dashboard")
        .where("session_id", "=", sessionId)
        .where("id", "=", id)
        .executeTakeFirst();
      return r?.dashboard ? DashboardData.parse(r.dashboard) : null;
    },

    async setDashboard(sessionId: string, id: string, data: DashboardData): Promise<void> {
      await db
        .updateTable("datasets")
        .set({ dashboard: JSON.stringify(data) })
        .where("session_id", "=", sessionId)
        .where("id", "=", id)
        .execute();
    },

    async compare(sessionId: string, id: string, other: string): Promise<MetricDiff[] | undefined> {
      const r = await db
        .selectFrom("dataset_compares")
        .select("diff")
        .where("session_id", "=", sessionId)
        .where("dataset_id", "=", id)
        .where("other_id", "=", other)
        .executeTakeFirst();
      return r ? MetricDiff.array().parse(r.diff) : undefined;
    },

    async setCompare(sessionId: string, id: string, other: string, diff: MetricDiff[]): Promise<void> {
      await db
        .insertInto("dataset_compares")
        .values({ session_id: sessionId, dataset_id: id, other_id: other, diff: JSON.stringify(diff) })
        .onConflict((oc) =>
          oc.columns(["session_id", "dataset_id", "other_id"]).doUpdateSet({ diff: JSON.stringify(diff) }),
        )
        .execute();
    },

    /** All tables (with blobs) of a dataset, for rebuilding a DuckDB file. */
    async tables(sessionId: string, id: string): Promise<PackedTable[]> {
      const rows = await db
        .selectFrom("dataset_tables")
        .selectAll()
        .where("session_id", "=", sessionId)
        .where("dataset_id", "=", id)
        .orderBy("visibility", "desc")
        .orderBy("name")
        .execute();
      return rows.map((r) => ({
        name: r.name,
        visibility: r.visibility,
        columns: r.columns as PackedTable["columns"],
        rowCount: r.row_count,
        parquet: r.parquet,
      }));
    },
  };
}

export type DatasetRepo = ReturnType<typeof datasetRepo>;
