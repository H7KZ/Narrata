/**
 * Chart palette (validated with the dataviz six checks: lightness band, chroma floor, CVD and
 * normal-vision separation, contrast; light on #fcfcfb, dark on #16213a). Fixed order, never cycled:
 * a 7th series folds into "Ostatní". Saffron is NOT a series colour: it is reserved for story markers.
 */
export const SERIES = {
  light: ["#008C7E", "#2B6CDF", "#C2410C", "#8E4FBF", "#4D7C0F", "#B8336A"],
  dark: ["#1FA394", "#5B8BE8", "#E2693A", "#A77BD6", "#7DA22E", "#D65A8C"],
} as const;

export type Mode = "light" | "dark";

export interface ChartTheme {
  mode: Mode;
  series: readonly string[];
  story: string;
  storyInk: string;
  ink: string;
  muted: string;
  grid: string;
  surface: string;
  /** sequential ramp for heatmaps: surface-ish → teal */
  ramp: readonly string[];
  font: string;
}

export const THEMES: Record<Mode, ChartTheme> = {
  light: {
    mode: "light",
    series: SERIES.light,
    story: "#e8a317",
    storyInk: "#8a5d00",
    ink: "#1b2a4a",
    muted: "#5b6475",
    grid: "#e4e7ed",
    surface: "#ffffff",
    ramp: ["#eef6f5", "#b9ddd8", "#6fb8ae", "#22907f", "#0a5f59"],
    font: "IBM Plex Sans, system-ui, sans-serif",
  },
  dark: {
    mode: "dark",
    series: SERIES.dark,
    story: "#f2b84b",
    storyInk: "#f6cd7c",
    ink: "#e6eaf2",
    muted: "#98a2b6",
    grid: "#26334f",
    surface: "#16213a",
    ramp: ["#1a2944", "#1d4a50", "#1f6e68", "#2b9a8e", "#6fd0c5"],
    font: "IBM Plex Sans, system-ui, sans-serif",
  },
};

/** Colour of series `i` (or its explicit palette slot); beyond the palette → muted (folded "other"). */
export function seriesColor(theme: ChartTheme, i: number): string {
  return theme.series[i] ?? theme.muted;
}
