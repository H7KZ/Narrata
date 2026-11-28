/**
 * Pure ECharts option builders: data + theme in, option out (unit-tested without a canvas).
 * Conventions: one y-axis only, 2px lines, recessive grid, crosshair tooltip on time series,
 * story points as saffron vertical markers, hovering a series or its legend item focuses it.
 */
import type { EChartsOption, HeatmapSeriesOption } from "echarts";
import { seriesColor, type ChartTheme } from "./theme";

export type Row = Record<string, unknown>;
export type SeriesSpec = { key: string; label: string; dashed?: boolean; color?: number };
export type Marker = { date: string; label: string };

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Text safe to place in an HTML tooltip string. */
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

/** Axis category text of a cell: primitives as text, anything else empty. */
const cellText = (v: unknown): string =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : "";

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** "2026-04-13" → "13. 4."; anything else unchanged. */
export const shortDay = (v: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${String(Number(m[3]))}. ${String(Number(m[2]))}.` : v;
};

/** Axis ticks: compact ("4 mil.") so long numbers never crowd the plot. */
export const formatTick = (v: number, locale = "cs-CZ") =>
  new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(v);

export const formatNumber = (v: number, locale = "cs-CZ") =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 0 }).format(v);

function base(theme: ChartTheme, legend: boolean): EChartsOption {
  return {
    animation: false,
    textStyle: { fontFamily: theme.font, color: theme.ink },
    grid: {
      left: 8,
      right: 16,
      top: legend ? 44 : 28,
      bottom: 8,
      outerBoundsMode: "same",
      outerBoundsContain: "axisLabel",
    },
    tooltip: {
      backgroundColor: theme.surface,
      borderColor: theme.grid,
      textStyle: { color: theme.ink, fontSize: 12 },
      extraCssText: "box-shadow: 0 8px 24px rgb(14 22 38 / 14%); border-radius: 6px;",
    },
    ...(legend && {
      legend: {
        top: 0,
        left: 0,
        icon: "roundRect",
        itemWidth: 14,
        itemHeight: 3,
        textStyle: { color: theme.ink, fontSize: 12 },
        inactiveColor: theme.grid,
      },
    }),
  };
}

const axisCommon = (theme: ChartTheme) => ({
  axisLine: { lineStyle: { color: theme.grid } },
  axisTick: { show: false },
  axisLabel: { color: theme.muted, fontSize: 11 },
  splitLine: { lineStyle: { color: theme.grid } },
});

/** Time series (x = ISO day) with story markers. */
export function lineOptions(
  input: { data: Row[]; lines: SeriesSpec[]; markers?: Marker[]; xKey?: string; locale?: string },
  theme: ChartTheme,
): EChartsOption {
  const xKey = input.xKey ?? "day";
  const markers = input.markers ?? [];
  const legend = input.lines.length > 1;
  const dates = input.data.map((r) => cellText(r[xKey]));
  return {
    ...base(theme, legend),
    tooltip: {
      ...(base(theme, false).tooltip as object),
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: theme.muted, type: "dashed" } },
      valueFormatter: (v) => (typeof v === "number" ? formatNumber(v, input.locale) : String(v ?? "–")),
    },
    xAxis: {
      type: "category",
      data: dates,
      boundaryGap: false,
      ...axisCommon(theme),
      splitLine: { show: false },
      axisLabel: {
        color: theme.muted,
        fontSize: 11,
        hideOverlap: true,
        formatter: shortDay,
      },
    },
    yAxis: {
      type: "value",
      ...axisCommon(theme),
      axisLine: { show: false },
      axisLabel: { color: theme.muted, fontSize: 11, formatter: (v: number) => formatTick(v, input.locale) },
    },
    series: input.lines.map((s, i) => ({
      type: "line" as const,
      name: s.label,
      data: input.data.map((r) => num(r[s.key])),
      showSymbol: false,
      symbolSize: 8,
      smooth: false,
      connectNulls: false,
      lineStyle: { width: 2, ...(s.dashed && { type: [6, 4] as number[] }) },
      color: seriesColor(theme, s.color ?? i),
      emphasis: { focus: "series" as const, lineStyle: { width: 3 } },
      blur: { lineStyle: { opacity: 0.15 } },
      ...(i === 0 &&
        markers.length > 0 && {
          markLine: {
            silent: false,
            symbol: ["none", "circle"],
            symbolSize: 7,
            lineStyle: { color: theme.story, width: 2, type: "solid" as const },
            label: {
              show: true,
              position: "end" as const,
              color: theme.storyInk,
              fontSize: 11,
              formatter: (p: { name?: string }) => p.name ?? "",
            },
            data: markers
              .filter((m) => dates.includes(m.date))
              .map((m, k) => ({ xAxis: m.date, name: markers.length > 1 ? String(k + 1) : m.label })),
          },
        }),
    })),
  };
}

/** Categorical bars, baseline-anchored, rounded data-end, 2px gap between grouped bars. */
export function barOptions(
  input: { data: Row[]; bars: SeriesSpec[]; xKey?: string; locale?: string },
  theme: ChartTheme,
): EChartsOption {
  const xKey = input.xKey ?? "label";
  const legend = input.bars.length > 1;
  return {
    ...base(theme, legend),
    tooltip: {
      ...(base(theme, false).tooltip as object),
      trigger: "axis",
      axisPointer: { type: "shadow", shadowStyle: { color: `${theme.grid}88` } },
      valueFormatter: (v) => (typeof v === "number" ? formatNumber(v, input.locale) : String(v ?? "–")),
    },
    xAxis: {
      type: "category",
      data: input.data.map((r) => cellText(r[xKey])),
      ...axisCommon(theme),
      splitLine: { show: false },
      axisLabel: { color: theme.muted, fontSize: 11, hideOverlap: true, formatter: shortDay },
    },
    yAxis: {
      type: "value",
      ...axisCommon(theme),
      axisLine: { show: false },
      axisLabel: { color: theme.muted, fontSize: 11, formatter: (v: number) => formatTick(v, input.locale) },
    },
    series: input.bars.map((s, i) => ({
      type: "bar" as const,
      name: s.label,
      data: input.data.map((r) => num(r[s.key])),
      color: seriesColor(theme, s.color ?? i),
      barMaxWidth: 36,
      barGap: "8%",
      itemStyle: { borderRadius: [4, 4, 0, 0] },
      emphasis: { focus: "series" as const },
    })),
  };
}

/** Category × category intensity (e.g. supplier × month delays), sequential teal ramp. */
export function heatmapOptions(
  input: {
    rows: string[];
    cols: string[];
    cells: { row: string; col: string; value: number }[];
    locale?: string;
  },
  theme: ChartTheme,
): EChartsOption {
  const values = input.cells.map((c) => c.value);
  const series: HeatmapSeriesOption = {
    type: "heatmap",
    data: input.cells.map((c) => [input.cols.indexOf(c.col), input.rows.indexOf(c.row), c.value]),
    itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: 2 },
    emphasis: { itemStyle: { borderColor: theme.ink } },
  };
  const max = values.length ? Math.max(...values) : 1;
  return {
    ...base(theme, false),
    grid: {
      left: 8,
      right: 16,
      top: 12,
      bottom: 48,
      outerBoundsMode: "same",
      outerBoundsContain: "axisLabel",
    },
    tooltip: {
      ...(base(theme, false).tooltip as object),
      trigger: "item",
      formatter: (p: unknown) => {
        const { value } = p as { value: [number, number, number] };
        // labels come from generated data: escaped, because ECharts renders this string as HTML
        return `${escapeHtml(input.rows[value[1]] ?? "")} · ${escapeHtml(input.cols[value[0]] ?? "")}<br/><b>${escapeHtml(formatNumber(value[2], input.locale))}</b>`;
      },
    },
    xAxis: { type: "category", data: input.cols, ...axisCommon(theme), splitLine: { show: false } },
    yAxis: { type: "category", data: input.rows, ...axisCommon(theme), splitLine: { show: false } },
    visualMap: {
      min: Math.min(0, ...values),
      max,
      calculable: false,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      itemWidth: 12,
      itemHeight: 120,
      textStyle: { color: theme.muted, fontSize: 11 },
      inRange: { color: [...theme.ramp] },
    },
    series: [series],
  };
}
