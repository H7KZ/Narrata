import { cn } from "../../lib/cn";

/**
 * Working indicator: a series draws itself and bends where the saffron story marker stands, the
 * same motif as the logo. Respects reduced motion (the drawing simply stays complete).
 */
export function StoryLoader({
  size = 40,
  label,
  className,
}: {
  size?: number;
  label?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      role="img"
      aria-label={label}
      className={cn("shrink-0", className)}
    >
      <line
        x1="20"
        y1="6"
        x2="20"
        y2="34"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="story-loader-marker stroke-saffron"
      />
      <polyline
        points="4,27 12,27 20,25.5 27,16 36,12"
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={100}
        className="story-loader-line stroke-teal"
      />
      <style>{`
        .story-loader-line { stroke-dasharray: 100; animation: story-draw 1.6s var(--ease-out-soft) infinite; }
        .story-loader-marker { animation: story-pulse 1.6s ease-in-out infinite; transform-origin: center; }
        @keyframes story-draw { 0% { stroke-dashoffset: 100; } 60%, 100% { stroke-dashoffset: 0; } }
        @keyframes story-pulse { 0%, 35% { opacity: .35; } 55% { opacity: 1; } 100% { opacity: .35; } }
        @media (prefers-reduced-motion: reduce) { .story-loader-line, .story-loader-marker { animation: none; stroke-dashoffset: 0; opacity: 1; } }
      `}</style>
    </svg>
  );
}
