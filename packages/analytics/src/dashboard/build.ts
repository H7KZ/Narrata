/**
 * Automatic dashboard data from the observed tables (schema `main`) only, on a read-only sandbox.
 * No scenario, no truth, no LLM: what an analyst would compute first when handed the dataset.
 */
import type { DashboardData } from "@narrata/schema/dashboard";
import type { Store } from "../store/duckdb";
import {
  isDateType,
  isKeyColumn,
  isNumericType,
  mainTables,
  quoteIdent,
  type TableColumns,
} from "../store/columns";

const MAX_TRENDS = 4;
const MAX_HEATMAP_ROWS = 12;
const MAX_BREAKDOWNS = 2;

const q = quoteIdent;

async function rowCounts(store: Store, tables: TableColumns[]) {
  const out: { table: TableColumns; rows: number }[] = [];
  for (const t of tables) {
    const [r] = await store.query(`SELECT count(*)::DOUBLE AS n FROM main.${q(t.table)}`);
    out.push({ table: t, rows: Number(r?.n ?? 0) });
  }
  return out.sort((a, b) => b.rows - a.rows);
}

/** First DATE/TIMESTAMP column, and the first numeric non-key column (the table's "amount"). */
const dateCol = (t: TableColumns) => t.columns.find((c) => isDateType(c.type));
const amountCol = (t: TableColumns) => t.columns.find((c) => isNumericType(c.type) && !isKeyColumn(c.name));

async function trend(store: Store, t: TableColumns, date: string, metric: { sql: string; label: string }) {
  const rows = await store.query(
    `SELECT CAST(CAST(date_trunc('week', CAST(${q(date)} AS DATE)) AS DATE) AS VARCHAR) AS week, (${metric.sql})::DOUBLE AS v
     FROM main.${q(t.table)} WHERE ${q(date)} IS NOT NULL GROUP BY 1 ORDER BY 1`,
  );
  return {
    table: t.table,
    dateColumn: date,
    metric: metric.label,
    points: rows.map((r) => ({ week: String(r.week), value: Number(r.v ?? 0) })),
  };
}

/** Coefficient of variation of the cell values: higher = more uneven = more interesting. */
function unevenness(values: number[]): number {
  if (values.length < 4) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean === 0) return 0;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  return sd / Math.abs(mean);
}

async function bestHeatmap(store: Store, tables: TableColumns[]): Promise<DashboardData["heatmap"]> {
  let best: { score: number; value: NonNullable<DashboardData["heatmap"]> } | null = null;
  for (const t of tables) {
    const date = dateCol(t);
    if (!date) continue;
    const keys = t.columns.filter((c) => c.name !== "id" && c.name.endsWith("_id"));
    const metrics = [
      { sql: "count(*)", label: "počet záznamů" },
      ...t.columns
        .filter((c) => isNumericType(c.type) && !isKeyColumn(c.name))
        .slice(0, 3)
        .map((c) => ({ sql: `avg(${q(c.name)})`, label: `průměr ${c.name}` })),
    ];
    for (const key of keys) {
      const [d] = await store.query(
        `SELECT count(DISTINCT ${q(key.name)})::DOUBLE AS n FROM main.${q(t.table)}`,
      );
      const distinct = Number(d?.n ?? 0);
      if (distinct < 2 || distinct > MAX_HEATMAP_ROWS) continue;
      for (const m of metrics) {
        const rows = await store.query(
          `SELECT CAST(${q(key.name)} AS VARCHAR) AS r, strftime(CAST(${q(date.name)} AS DATE), '%Y-%m') AS c,
                  (${m.sql})::DOUBLE AS v
           FROM main.${q(t.table)} WHERE ${q(date.name)} IS NOT NULL AND ${q(key.name)} IS NOT NULL
           GROUP BY 1, 2 ORDER BY 1, 2`,
        );
        const cells = rows
          .map((r) => ({ row: String(r.r), col: String(r.c), value: Number(r.v ?? 0) }))
          .filter((c) => Number.isFinite(c.value));
        const months = new Set(cells.map((c) => c.col)).size;
        if (months < 2) continue;
        const score = unevenness(cells.map((c) => c.value));
        if (!best || score > best.score)
          best = { score, value: { table: t.table, keyColumn: key.name, metric: m.label, cells } };
      }
    }
  }
  return best?.value ?? null;
}

async function breakdowns(store: Store, t: TableColumns): Promise<DashboardData["breakdowns"]> {
  const out: DashboardData["breakdowns"] = [];
  for (const c of t.columns.filter((x) => /^(VARCHAR|TEXT)/i.test(x.type) && !isKeyColumn(x.name))) {
    if (out.length >= MAX_BREAKDOWNS) break;
    const [d] = await store.query(`SELECT count(DISTINCT ${q(c.name)})::DOUBLE AS n FROM main.${q(t.table)}`);
    const distinct = Number(d?.n ?? 0);
    if (distinct < 2 || distinct > 12) continue;
    const rows = await store.query(
      `SELECT COALESCE(CAST(${q(c.name)} AS VARCHAR), '–') AS l, count(*)::DOUBLE AS v
       FROM main.${q(t.table)} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
    );
    out.push({
      table: t.table,
      column: c.name,
      bars: rows.map((r) => ({ label: String(r.l), value: Number(r.v) })),
    });
  }
  return out;
}

export async function buildDashboard(store: Store): Promise<DashboardData> {
  const counted = await rowCounts(store, await mainTables(store));
  const total = counted.reduce((n, c) => n + c.rows, 0);
  const kpis: DashboardData["kpis"] = [
    { label: "Řádků celkem", value: total, format: "int" },
    ...counted.slice(0, 3).map((c) => ({ label: c.table.table, value: c.rows, format: "int" as const })),
  ];
  const trends: DashboardData["trends"] = [];
  for (const { table } of counted) {
    if (trends.length >= MAX_TRENDS) break;
    const date = dateCol(table);
    if (!date) continue;
    const amount = amountCol(table);
    trends.push(
      await trend(
        store,
        table,
        date.name,
        amount
          ? { sql: `sum(${q(amount.name)})`, label: `součet ${amount.name}` }
          : { sql: "count(*)", label: "počet záznamů" },
      ),
    );
  }
  const largest = counted[0]?.table;
  return {
    kpis,
    trends,
    heatmap: await bestHeatmap(
      store,
      counted.map((c) => c.table),
    ),
    breakdowns: largest ? await breakdowns(store, largest) : [],
  };
}
