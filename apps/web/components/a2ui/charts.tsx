"use client";

import { useMemo } from "react";
import { ChartFrame, DataTable, EChart, useChartTheme } from "../charts/EChart";
import {
  barOptions,
  heatmapOptions,
  lineOptions,
  type Marker,
  type Row,
  type SeriesSpec,
} from "../charts/options";
import { useResolve } from "./context";
import { str, type NodeProps } from "./tree";

type Cell = { row: string; col: string; value: number };
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/**
 * Time series with story-point markers (saffron line + label): the place where a curve was bent.
 * `data`: rows like `{ day: "2026-03-01", a: 12, b: 15 }`; `lines` say which keys to draw.
 * Hovering a line or its legend item focuses it.
 */
export function LineChart({ node }: NodeProps) {
  const resolve = useResolve();
  const theme = useChartTheme();
  const rawData = resolve(node.data);
  const rawMarkers = resolve(node.markers);
  const rawLines = node.lines;
  const xKey = (node.xKey as string | undefined) ?? "day";
  const title = str(resolve(node.title));
  const lines = useMemo(() => list<SeriesSpec>(rawLines), [rawLines]);
  const data = useMemo(() => list<Row>(rawData), [rawData]);
  const option = useMemo(
    () => lineOptions({ data, lines, markers: list<Marker>(rawMarkers), xKey }, theme),
    [data, lines, rawMarkers, xKey, theme],
  );
  return (
    <ChartFrame
      title={title}
      chart={<EChart option={option} height={Number(node.height ?? 260)} ariaLabel={title || "Graf"} />}
      table={<DataTable columns={[{ key: xKey, label: "Den" }, ...lines]} rows={data} />}
    />
  );
}

export function BarChart({ node }: NodeProps) {
  const resolve = useResolve();
  const theme = useChartTheme();
  const rawData = resolve(node.data);
  const rawBars = node.bars;
  const xKey = (node.xKey as string | undefined) ?? "label";
  const title = str(resolve(node.title));
  const bars = useMemo(() => list<SeriesSpec>(rawBars), [rawBars]);
  const data = useMemo(() => list<Row>(rawData), [rawData]);
  const option = useMemo(() => barOptions({ data, bars, xKey }, theme), [data, bars, xKey, theme]);
  return (
    <ChartFrame
      title={title}
      chart={<EChart option={option} height={Number(node.height ?? 240)} ariaLabel={title || "Graf"} />}
      table={<DataTable columns={[{ key: xKey, label: "" }, ...bars]} rows={data} />}
    />
  );
}

/** Row × column intensity, e.g. supplier × month average delay. `cells`: { row, col, value }[]. */
export function Heatmap({ node }: NodeProps) {
  const resolve = useResolve();
  const theme = useChartTheme();
  const rawCells = resolve(node.cells);
  const title = str(resolve(node.title));
  const { cells, rows, option } = useMemo(() => {
    const c = list<Cell>(rawCells);
    const r = [...new Set(c.map((x) => x.row))];
    const cols = [...new Set(c.map((x) => x.col))].sort();
    return { cells: c, rows: r, option: heatmapOptions({ rows: r, cols, cells: c }, theme) };
  }, [rawCells, theme]);
  return (
    <ChartFrame
      title={title}
      chart={
        <EChart
          option={option}
          height={Number(node.height ?? Math.max(180, rows.length * 34 + 70))}
          ariaLabel={title || "Teplotní mapa"}
        />
      }
      table={
        <DataTable
          columns={[
            { key: "row", label: "" },
            { key: "col", label: "" },
            { key: "value", label: "" },
          ]}
          rows={cells}
        />
      }
    />
  );
}
