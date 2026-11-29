import { cn } from "../../lib/cn";

/**
 * Working indicator, the logo in motion: between the two data columns the story line draws itself
 * and the saffron story point lights up where it bends. Respects reduced motion (the drawing simply
 * stays complete).
 */
export function StoryLoader({
  size = 32,
  label,
  className,
}: {
  size?: number;
  label?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      role="img"
      aria-label={label}
      className={cn("shrink-0", className)}
    >
      <rect x="4" y="4" width="5.5" height="24" rx="2" className="fill-fis" />
      <rect x="22.5" y="4" width="5.5" height="24" rx="2" className="fill-fis" />
      <path
        d="M6.8 6.8 14 12.4 25.2 25.2"
        fill="none"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={100}
        className="story-loader-line stroke-fis"
      />
      <circle
        cx="14"
        cy="12.4"
        r="3.6"
        strokeWidth="1.8"
        className="story-loader-point fill-saffron stroke-surface"
      />
      <style>{`
        .story-loader-line { stroke-dasharray: 100; animation: story-draw 1.6s var(--ease-out-soft) infinite; }
        .story-loader-point { animation: story-pulse 1.6s ease-in-out infinite; }
        @keyframes story-draw { 0% { stroke-dashoffset: 100; } 60%, 100% { stroke-dashoffset: 0; } }
        @keyframes story-pulse { 0%, 25% { opacity: .25; } 45% { opacity: 1; } 100% { opacity: .25; } }
        @media (prefers-reduced-motion: reduce) { .story-loader-line, .story-loader-point { animation: none; stroke-dashoffset: 0; opacity: 1; } }
      `}</style>
    </svg>
  );
}
