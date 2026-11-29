import { describe, expect, it } from "vitest";
import { barOptions, escapeHtml, heatmapOptions, lineOptions } from "../../components/charts/options";
import { THEMES } from "../../components/charts/theme";

const light = THEMES.light;
const data = [
  { day: "2026-03-01", a: 1, b: "2" },
  { day: "2026-03-02", a: 3, b: null },
];
const lines = [
  { key: "a", label: "Řada A" },
  { key: "b", label: "Řada B", dashed: true },
];

type Series = {
  name: string;
  data: unknown[];
  color: string;
  emphasis: { focus: string };
  markLine?: { data: { xAxis: string; name: string }[]; lineStyle: { color: string } };
};

describe("lineOptions", () => {
  it("one series per line, numbers parsed, gaps kept, palette in fixed order", () => {
    const o = lineOptions({ data, lines }, light);
    const series = o.series as Series[];
    expect(series.map((s) => s.name)).toEqual(["Řada A", "Řada B"]);
    expect(series[1]?.data).toEqual([2, null]);
    expect(series.map((s) => s.color)).toEqual([light.series[0], light.series[1]]);
  });

  it("hovering focuses a series (others blur); a legend only with two or more series", () => {
    const o = lineOptions({ data, lines }, light);
    expect((o.series as Series[]).every((s) => s.emphasis.focus === "series")).toBe(true);
    expect(o.legend).toBeDefined();
    expect(
      lineOptions({ data, lines: [lines[0] ?? { key: "a", label: "A" }] }, light).legend,
    ).toBeUndefined();
  });

  it("story points are saffron markers on dates that exist in the data, never a series colour", () => {
    const o = lineOptions(
      {
        data,
        lines,
        markers: [
          { date: "2026-03-02", label: "Dodavatel" },
          { date: "2030-01-01", label: "x" },
        ],
      },
      light,
    );
    const markLine = (o.series as Series[])[0]?.markLine;
    expect(markLine?.lineStyle.color).toBe(light.story);
    expect(markLine?.data).toEqual([{ xAxis: "2026-03-02", name: "1" }]);
    expect(light.series).not.toContain(light.story);
  });

  it("a single y-axis, crosshair tooltip", () => {
    const o = lineOptions({ data, lines }, light);
    expect(Array.isArray(o.yAxis)).toBe(false);
    expect((o.tooltip as { trigger: string }).trigger).toBe("axis");
  });
});

describe("barOptions / heatmapOptions", () => {
  it("bars are baseline-anchored with rounded data ends", () => {
    const o = barOptions({ data: [{ label: "A", v: 2 }], bars: [{ key: "v", label: "V" }] }, light);
    expect((o.series as { itemStyle: { borderRadius: number[] } }[])[0]?.itemStyle.borderRadius).toEqual([
      4, 4, 0, 0,
    ]);
  });

  it("heatmap maps cells onto row/column indices with a sequential ramp", () => {
    const o = heatmapOptions(
      {
        rows: ["SUP-1", "SUP-2"],
        cols: ["2026-01", "2026-02"],
        cells: [{ row: "SUP-2", col: "2026-02", value: 9 }],
      },
      light,
    );
    expect((o.series as { data: number[][] }[])[0]?.data).toEqual([[1, 1, 9]]);
    expect((o.visualMap as { inRange: { color: string[] } }).inRange.color).toEqual([...light.ramp]);
  });
});

describe("tooltip safety", () => {
  it("heatmap tooltips escape labels that come from the data", () => {
    const o = heatmapOptions(
      {
        rows: ['<img src=x onerror="alert(1)">'],
        cols: ["2026-01"],
        cells: [{ row: '<img src=x onerror="alert(1)">', col: "2026-01", value: 1 }],
      },
      light,
    );
    const html = (o.tooltip as { formatter: (p: unknown) => string }).formatter({ value: [0, 0, 1] });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(escapeHtml(`a&"'`)).toBe("a&amp;&quot;&#39;");
  });
});
