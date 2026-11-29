"use client";

/**
 * ECharts in React: tree-shaken core, SVG renderer (crisp, accessible to tests), resizes with its
 * container. Every chart has a "show table" toggle (identity never colour-only,
 * values always readable).
 */
import { BarChart, HeatmapChart, LineChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import type { EChartsOption } from "echarts";
import { SVGRenderer } from "echarts/renderers";
import { Table2, LineChart as LineIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { THEME, type ChartTheme } from "./theme";

echarts.use([
  LineChart,
  BarChart,
  HeatmapChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  MarkLineComponent,
  VisualMapComponent,
  SVGRenderer,
]);

/** The palette, with the page's own (next/font hashed) body family so chart text matches the UI. */
export function useChartTheme(): ChartTheme {
  return useMemo(
    () =>
      typeof document === "undefined"
        ? THEME
        : { ...THEME, font: getComputedStyle(document.body).fontFamily },
    [],
  );
}

export function EChart({
  option,
  height,
  ariaLabel,
}: {
  option: EChartsOption;
  height: number;
  ariaLabel: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const instance = echarts.init(el, undefined, { renderer: "svg" });
    chart.current = instance;
    const ro = new ResizeObserver(() => {
      instance.resize();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={ref} role="img" aria-label={ariaLabel} style={{ height }} className="w-full" />;
}

/** Title + chart/table toggle + the chart or its data as a table. */
export function ChartFrame({
  title,
  chart,
  table,
  showTableLabel = "Zobrazit tabulku",
  showChartLabel = "Zobrazit graf",
  className,
}: {
  title: string;
  chart: ReactNode;
  table: ReactNode;
  showTableLabel?: string;
  showChartLabel?: string;
  className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className={cn("a2-chart flex flex-col gap-2", className)}>
      <div className="flex items-start justify-between gap-3">
        {title ? <figcaption className="text-sm font-medium text-ink">{title}</figcaption> : <span />}
        <button
          type="button"
          aria-pressed={asTable}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] px-2 py-1 text-xs text-slate hover:bg-surface-2 hover:text-ink"
          onClick={() => {
            setAsTable((v) => !v);
          }}
        >
          {asTable ? <LineIcon className="size-3.5" /> : <Table2 className="size-3.5" />}
          {asTable ? showChartLabel : showTableLabel}
        </button>
      </div>
      {asTable ? (
        <div className="max-h-80 overflow-auto rounded-[var(--radius-control)] border border-rule">
          {table}
        </div>
      ) : (
        chart
      )}
    </figure>
  );
}

/** Plain, accessible data table for a chart's rows. */
export function DataTable({
  columns,
  rows,
}: {
  columns: { key: string; label: string }[];
  rows: Record<string, unknown>[];
}) {
  return (
    <table className="w-full border-collapse text-xs">
      <thead className="sticky top-0 bg-surface-2">
        <tr>
          {columns.map((c) => (
            <th
              key={c.key}
              scope="col"
              className="border-b border-rule px-2 py-1.5 text-left font-medium text-ink-soft"
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="font-mono">
        {rows.map((r, i) => (
          <tr key={i} className="odd:bg-surface even:bg-paper">
            {columns.map((c) => (
              <td key={c.key} className="border-b border-rule px-2 py-1 text-ink-soft">
                {r[c.key] === null || r[c.key] === undefined ? "–" : String(r[c.key])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
