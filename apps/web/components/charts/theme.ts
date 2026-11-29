/**
 * Chart palette on white, validated with the dataviz six checks (lightness band, chroma floor, CVD
 * and normal-vision separation, contrast vs #ffffff). Fixed order, never cycled: a 7th series folds
 * into "Ostatní". Slot 1 is the FIS VŠE green, slot 3 a darkened VŠE blue. Saffron is NOT a series
 * colour: it is reserved for story markers.
 */
export const SERIES = ["#009982", "#D9480F", "#0079B8", "#C2185B", "#5C8A12", "#8E4FBF"] as const;

export interface ChartTheme {
  series: readonly string[];
  story: string;
  storyInk: string;
  ink: string;
  muted: string;
  grid: string;
  surface: string;
  /** sequential ramp for heatmaps: near-white → FIS green */
  ramp: readonly string[];
  font: string;
}

export const THEME: ChartTheme = {
  series: SERIES,
  story: "#e8a317",
  storyInk: "#8a5d00",
  ink: "#1d2322",
  muted: "#636a68",
  grid: "#e9edeb",
  surface: "#ffffff",
  ramp: ["#eef7f5", "#bfe3dc", "#73c2b4", "#1fa38d", "#006252"],
  font: "Source Sans 3, system-ui, sans-serif",
};

/** Colour of series `i` (or its explicit palette slot); beyond the palette → muted (folded "other"). */
export function seriesColor(theme: ChartTheme, i: number): string {
  return theme.series[i] ?? theme.muted;
}
