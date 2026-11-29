import { cn } from "../../lib/cn";

/**
 * Narrata mark: a bare N in FIS VŠE green, two data columns joined by a story line that bends at a
 * saffron story point (the story-point device used in every chart of the app). No background.
 * Kept in sync with public/icon.svg and the StoryLoader.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <rect x="4" y="4" width="5.5" height="24" rx="2" fill="#009982" />
      <rect x="22.5" y="4" width="5.5" height="24" rx="2" fill="#009982" />
      <path
        d="M6.8 6.8 14 12.4 25.2 25.2"
        fill="none"
        stroke="#009982"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="12.4" r="3.6" fill="#e8a317" stroke="#fff" strokeWidth="1.8" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className="font-display text-xl font-bold leading-none tracking-tight text-ink">Narrata</span>
    </span>
  );
}
