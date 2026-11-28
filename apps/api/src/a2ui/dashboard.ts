/**
 * The automatic dashboard as an A2UI subtree (server-emitted, rendered by the web catalog). The web
 * mounts it as a tab of the dataset panel: root id `db-root`, every binding under `/dashboard`.
 * Values are bound to the data model (A2UI rule: numbers come from data, never inline literals).
 */
import type { DashboardData } from "@narrata/schema/dashboard";

export type A2uiNode = { id: string; component: string; [prop: string]: unknown };
export interface DashboardSurface {
  components: A2uiNode[];
  dataModel: Record<string, unknown>;
}

const at = (p: string) => ({ "@path": `/dashboard${p}` });

/** `labels` maps entity ids to display names ("SUP-002" → "Elmont a.s."). */
export function dashboardSurface(data: DashboardData, labels: Record<string, string>): DashboardSurface {
  const nodes: A2uiNode[] = [];
  const root: string[] = [];
  const named = (id: string) => (labels[id] ? `${labels[id]} (${id})` : id);

  nodes.push({
    id: "db-kpis",
    component: "Row",
    gap: "md",
    children: data.kpis.map((_, i) => `db-kpi${String(i)}`),
  });
  data.kpis.forEach((k, i) => {
    nodes.push({
      id: `db-kpi${String(i)}`,
      component: "Kpi",
      label: k.label,
      value: at(`/kpis/${String(i)}/value`),
      format: k.format,
    });
  });
  root.push("db-kpis");

  if (data.heatmap) {
    const h = data.heatmap;
    nodes.push(
      {
        id: "db-heat",
        component: "Heatmap",
        title: `${h.table}: ${h.metric} podle ${h.keyColumn} a měsíce`,
        cells: at("/heatmap/cells"),
      },
      {
        id: "db-heat-hint",
        component: "Text",
        variant: "caption",
        text: "Automaticky vybraný pohled, ve kterém se hodnoty mezi entitami a měsíci liší nejvíc.",
      },
    );
    root.push("db-heat", "db-heat-hint");
  }

  data.trends.forEach((t, i) => {
    nodes.push({
      id: `db-trend${String(i)}`,
      component: "BarChart",
      title: `${t.table}: ${t.metric} po týdnech`,
      data: at(`/trends/${String(i)}/points`),
      xKey: "week",
      bars: [{ key: "value", label: t.metric }],
      height: 200,
    });
  });
  if (data.trends.length) {
    nodes.push({
      id: "db-trends",
      component: "Column",
      gap: "lg",
      children: data.trends.map((_, i) => `db-trend${String(i)}`),
    });
    root.push("db-trends");
  }

  data.breakdowns.forEach((b, i) => {
    nodes.push({
      id: `db-break${String(i)}`,
      component: "BarChart",
      title: `${b.table}: ${b.column}`,
      data: at(`/breakdowns/${String(i)}/bars`),
      xKey: "label",
      bars: [{ key: "value", label: "počet" }],
      height: 200,
    });
    root.push(`db-break${String(i)}`);
  });

  nodes.unshift({ id: "db-root", component: "Column", gap: "xl", children: root });
  return {
    components: nodes,
    dataModel: {
      ...data,
      heatmap: data.heatmap && {
        ...data.heatmap,
        cells: data.heatmap.cells.map((c) => ({ ...c, row: named(c.row) })),
      },
    },
  };
}
