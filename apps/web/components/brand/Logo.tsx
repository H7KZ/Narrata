import { cn } from "../../lib/cn";

/**
 * Narrata mark: an N built from two data columns joined by a story line that bends at a saffron
 * story point, on the FIS VŠE green. The saffron point is the story-point device used in every
 * chart of the app. Kept in sync with public/icon.svg.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <rect width="32" height="32" rx="8" fill="#009982" />
      <rect x="7" y="7.5" width="4" height="17" rx="1.4" fill="#fff" />
      <rect x="21" y="7.5" width="4" height="17" rx="1.4" fill="#fff" />
      <path
        d="M9 9.5 14.6 13.4 23 22.5"
        fill="none"
        stroke="#fff"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="14.6" cy="13.4" r="2.8" fill="#e8a317" stroke="#009982" strokeWidth="1" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-xl font-bold leading-none tracking-tight text-ink">Narrata</span>
    </span>
  );
}
