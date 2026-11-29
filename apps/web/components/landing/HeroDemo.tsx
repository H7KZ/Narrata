import { SERIES } from "../charts/theme";

/**
 * The product in one picture: a story sentence, the moment it takes effect (saffron marker), the
 * curves that follow from it, and the rows of a real table where it shows. Drawn once on load.
 */
const DAYS = 26;
const W = 520;
const H = 200;
const MARK = 11;

/** Deterministic pseudo-noise so the server and client render the same path. */
const noise = (i: number, k: number) => Math.sin(i * 12.9898 + k * 78.233) * 0.5;

function series(fn: (i: number) => number, k: number): string {
  return Array.from({ length: DAYS }, (_, i) => {
    const x = (i / (DAYS - 1)) * W;
    const y = H - 20 - fn(i) - noise(i, k) * 6;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

const late = series((i) => (i < MARK ? 18 : 18 + Math.min(1, (i - MARK) / 4) * 95), 1);
const revenue = series((i) => (i < MARK + 3 ? 120 : 120 - Math.min(1, (i - MARK - 3) / 6) * 62), 2);
const markX = (MARK / (DAYS - 1)) * W;

const ROWS = [
  { id: "delivery-000412", date: "2025-02-24", supplier: "Kovo s.r.o.", delay: 0, story: false },
  { id: "delivery-000431", date: "2025-03-03", supplier: "Elmont a.s.", delay: 6, story: true },
  { id: "delivery-000437", date: "2025-03-04", supplier: "Kovo s.r.o.", delay: 0, story: false },
  { id: "delivery-000452", date: "2025-03-10", supplier: "Elmont a.s.", delay: 9, story: true },
];

export function HeroDemo({
  story,
  caption,
  lateLabel,
  revenueLabel,
}: {
  story: string;
  caption: string;
  lateLabel: string;
  revenueLabel: string;
}) {
  return (
    <figure className="relative rounded-[var(--radius-panel)] border border-rule bg-surface p-5 shadow-[0_1px_2px_rgb(29_35_34/4%),0_8px_32px_-12px_rgb(29_35_34/12%)]">
      <blockquote className="max-w-sm border-l-[3px] border-saffron pl-3 text-[15px] leading-relaxed text-ink">
        „{story}“
      </blockquote>
      <svg
        viewBox={`0 0 ${String(W)} ${String(H)}`}
        className="mt-4 w-full overflow-visible"
        role="img"
        aria-label={caption}
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="stroke-rule" strokeWidth="1" />
        ))}
        <line x1={markX} x2={markX} y1="0" y2={H} className="stroke-saffron" strokeWidth="2" />
        <circle cx={markX} cy="6" r="4" className="fill-saffron" />
        <polyline
          points={late}
          fill="none"
          strokeWidth="2.5"
          strokeLinejoin="round"
          stroke={SERIES[1]}
          className="hero-line"
          pathLength={1}
        />
        <polyline
          points={revenue}
          fill="none"
          strokeWidth="2.5"
          strokeLinejoin="round"
          stroke={SERIES[0]}
          className="hero-line hero-line-2"
          pathLength={1}
        />
        <text x={W - 4} y={H - 145} textAnchor="end" className="fill-ink-soft text-[13px] font-semibold">
          {lateLabel}
        </text>
        <text x={W - 4} y={H - 70} textAnchor="end" className="fill-ink-soft text-[13px] font-semibold">
          {revenueLabel}
        </text>
      </svg>
      <table className="mt-4 w-full border-collapse font-mono text-xs">
        <caption className="sr-only">delivery</caption>
        <thead>
          <tr className="text-left text-slate">
            <th className="border-b border-rule py-1.5 pr-2 font-normal">id</th>
            <th className="border-b border-rule py-1.5 pr-2 font-normal">planned_date</th>
            <th className="hidden border-b border-rule py-1.5 pr-2 font-normal sm:table-cell">supplier</th>
            <th className="border-b border-rule py-1.5 text-right font-normal">delay_days</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.id} className={r.story ? "bg-saffron-wash text-ink" : "text-ink-soft"}>
              <td className="border-b border-rule py-1.5 pr-2">{r.id}</td>
              <td className="border-b border-rule py-1.5 pr-2">{r.date}</td>
              <td className="hidden border-b border-rule py-1.5 pr-2 sm:table-cell">{r.supplier}</td>
              <td className="border-b border-rule py-1.5 text-right">{r.delay}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="mt-3 text-sm text-ink-soft">{caption}</figcaption>
      <style>{`
        .hero-line { stroke-dasharray: 1; stroke-dashoffset: 1; animation: hero-draw 1.1s var(--ease-out-soft) .1s forwards; }
        .hero-line-2 { animation-delay: .45s; }
        @keyframes hero-draw { to { stroke-dashoffset: 0; } }
        @media (prefers-reduced-motion: reduce) { .hero-line { animation: none; stroke-dashoffset: 0; } }
      `}</style>
    </figure>
  );
}
