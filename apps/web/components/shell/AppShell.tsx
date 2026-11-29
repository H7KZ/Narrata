"use client";

import * as DialogP from "@radix-ui/react-dialog";
import { BookOpen, Braces, Database, LayoutGrid, Menu, Plus, Settings, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { chatHref, useHistory } from "../../lib/history";
import { Logo } from "../brand/Logo";
import { LlmStatus, LocaleSwitch } from "./controls";

/** "Nový příběh" (/studio) is the primary action above the list, so it is not repeated here. */
const NAV = [
  { href: "/galerie", key: "gallery", icon: LayoutGrid },
  { href: "/datasety", key: "datasets", icon: Database },
  { href: "/vyuka", key: "teaching", icon: BookOpen },
  { href: "/api-docs", key: "api", icon: Braces },
  { href: "/nastaveni", key: "settings", icon: Settings },
] as const;

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const pathname = usePathname();
  const history = useHistory();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5">
        <Link href="/" onClick={onNavigate} aria-label="Narrata" className="rounded-[var(--radius-control)]">
          <Logo />
        </Link>
      </div>
      <div className="px-3">
        <Link
          href="/studio"
          onClick={onNavigate}
          aria-current={pathname === "/studio" ? "page" : undefined}
          className="flex h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-teal px-3 text-[15px] font-semibold text-white transition-colors hover:bg-teal-strong"
        >
          <Plus className="size-4" strokeWidth={2.5} />
          {t("newStory")}
        </Link>
      </div>
      <nav aria-label={t("menu")} className="mt-5 flex flex-col gap-0.5 px-3">
        {NAV.map(({ href, key, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-9 items-center gap-3 rounded-[var(--radius-control)] px-3 text-[15px] text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink",
                active &&
                  "bg-teal-wash font-semibold text-teal-strong before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-fis hover:bg-teal-wash hover:text-teal-strong",
              )}
            >
              <Icon className={cn("size-[18px]", active ? "text-teal" : "text-slate")} strokeWidth={1.75} />
              {t(key)}
            </Link>
          );
        })}
      </nav>
      {history.length > 0 && (
        <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-3">
          <p className="px-3 pb-1.5 text-[13px] font-semibold text-slate">{t("recent")}</p>
          <ul className="flex flex-col gap-0.5">
            {history.slice(0, 8).map((e) => (
              <li key={e.id}>
                <Link
                  href={chatHref(e)}
                  onClick={onNavigate}
                  className="block truncate rounded-[var(--radius-control)] px-3 py-1.5 text-sm text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
                  title={e.story}
                >
                  {e.company}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-auto flex flex-col gap-3 border-t border-rule px-3 py-4">
        <LlmStatus />
        <div className="flex items-center justify-between gap-2">
          <p className="px-1 text-xs text-slate">{tc("affiliation")}</p>
          <LocaleSwitch />
        </div>
      </div>
    </div>
  );
}

/** Left navigation rail on wide screens, a top bar with a drawer on narrow ones. */
export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-[var(--radius-control)] bg-teal px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        {tc("skipToContent")}
      </a>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-rule bg-surface-2/60 lg:block">
        <NavContent />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-rule bg-surface/95 px-4 backdrop-blur lg:hidden">
          <Link href="/" aria-label="Narrata">
            <Logo />
          </Link>
          <DialogP.Root open={open} onOpenChange={setOpen}>
            <DialogP.Trigger
              className="inline-flex size-9 items-center justify-center rounded-[var(--radius-control)] text-ink hover:bg-surface-2"
              aria-label={t("menu")}
            >
              <Menu className="size-5" />
            </DialogP.Trigger>
            <DialogP.Portal>
              <DialogP.Overlay className="fixed inset-0 z-40 bg-ink/40" />
              <DialogP.Content className="fixed inset-y-0 left-0 z-50 w-72 border-r border-rule bg-surface focus:outline-none">
                <DialogP.Title className="sr-only">{t("menu")}</DialogP.Title>
                <NavContent
                  onNavigate={() => {
                    setOpen(false);
                  }}
                />
                <DialogP.Close
                  className="absolute right-3 top-4 rounded-[var(--radius-control)] p-1.5 text-slate hover:bg-surface-2"
                  aria-label={tc("close")}
                >
                  <X className="size-4" />
                </DialogP.Close>
              </DialogP.Content>
            </DialogP.Portal>
          </DialogP.Root>
        </header>
        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}

/** Page heading block shared by the app pages. */
export function PageHeader({ title, lede, actions }: { title: string; lede?: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="text-[2rem] font-bold leading-tight text-ink">{title}</h1>
        {lede && <p className="mt-2 text-[17px] leading-relaxed text-ink-soft">{lede}</p>}
      </div>
      {actions}
    </header>
  );
}

/** "How it works" in a page's side column: a real sequence, numbered on one line. */
export function StepList({ title, steps }: { title: string; steps: readonly string[] }) {
  return (
    <section>
      <h2 className="text-lg font-bold text-ink">{title}</h2>
      <ol className="mt-4 flex flex-col gap-4 border-l-2 border-rule pl-5">
        {steps.map((step, i) => (
          <li key={step} className="relative text-[15px] leading-relaxed text-ink-soft">
            <span
              aria-hidden
              className="absolute -left-[1.85rem] top-0.5 grid size-5 place-items-center rounded-full border-2 border-fis bg-surface text-[11px] font-bold text-teal-strong"
            >
              {i + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </section>
  );
}
