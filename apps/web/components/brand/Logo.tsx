import { cn } from "../../lib/cn";

/**
 * Narrata mark: a flat series that bends where a saffron story marker stands. The same marker is
 * the story-point device in every chart of the app.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)}>
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="7"
        fill="#1b2a4a"
        className="dark:stroke-rule-strong"
      />
      <line x1="16" y1="6" x2="16" y2="26" strokeWidth="2.5" strokeLinecap="round" stroke="#e8a317" />
      <polyline
        points="5,21 11,21 16,20 21,13 27,10"
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        stroke="#f5f6f8"
      />
    </svg>
  );
}

export function Logo({ className, withTagline = false }: { className?: string; withTagline?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="font-display text-lg font-semibold tracking-tight text-ink">Narrata</span>
        {withTagline && <span className="mt-1 text-[11px] text-slate">příběh → data</span>}
      </span>
    </span>
  );
}
