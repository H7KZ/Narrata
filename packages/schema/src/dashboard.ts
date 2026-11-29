/**
 * Automatic dataset dashboard (no LLM): computed by @narrata/analytics from the observed tables only,
 * turned into an A2UI surface by the API. Numbers always come from SQL over the data.
 */
import { z } from "zod";

export const DashboardKpi = z.object({
  label: z.string(),
  value: z.number(),
  format: z.enum(["int", "number"]),
});

/** Weekly totals of one table (row count, and the sum of its main numeric column when there is one). */
export const DashboardTrend = z.object({
  table: z.string(),
  dateColumn: z.string(),
  metric: z.string(),
  points: z.array(z.object({ week: z.string(), value: z.number() })),
});

/**
 * Entity × month: the pair (table, key column, metric) whose monthly values differ the most between
 * entities and months, i.e. where something happened to some of them (often the story itself).
 */
export const DashboardHeatmap = z.object({
  table: z.string(),
  keyColumn: z.string(),
  metric: z.string(),
  cells: z.array(z.object({ row: z.string(), col: z.string(), value: z.number() })),
});

/** Frequency of one low-cardinality text column of the largest table. */
export const DashboardBreakdown = z.object({
  table: z.string(),
  column: z.string(),
  bars: z.array(z.object({ label: z.string(), value: z.number() })),
});

export const DashboardData = z.object({
  kpis: z.array(DashboardKpi),
  trends: z.array(DashboardTrend),
  heatmap: DashboardHeatmap.nullable(),
  breakdowns: z.array(DashboardBreakdown),
});
export type DashboardData = z.infer<typeof DashboardData>;
