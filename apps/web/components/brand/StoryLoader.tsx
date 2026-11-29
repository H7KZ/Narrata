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
      <rect x="7" y="7.5" width="4" height="17" rx="1.4" className="fill-teal" />
      <rect x="21" y="7.5" width="4" height="17" rx="1.4" className="fill-teal" />
      <path
        d="M9 9.5 14.6 13.4 23 22.5"
        fill="none"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={100}
        className="story-loader-line stroke-fis"
      />
      <circle cx="14.6" cy="13.4" r="2.8" className="story-loader-point fill-saffron" />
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
