"use client";

import * as DialogP from "@radix-ui/react-dialog";
import { BookOpen, Braces, Database, LayoutGrid, Menu, Plus, Settings, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { chatHref, useHistory } from "../../lib/history";
import { Logo } from "../brand/Logo";
import { LlmStatus, LocaleSwitch, ThemeSwitch } from "./controls";

const NAV = [
  { href: "/studio", key: "studio", icon: Sparkles },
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
      <div className="flex items-center justify-between px-4 pb-4 pt-5">
        <Link href="/" onClick={onNavigate} aria-label="Narrata">
          <Logo />
        </Link>
      </div>
      <div className="px-3">
        <Link
          href="/studio"
          onClick={onNavigate}
          className="flex h-9 items-center gap-2 rounded-[var(--radius-control)] bg-teal px-3 text-sm font-medium text-white transition-colors hover:bg-teal-strong dark:text-paper"
        >
          <Plus className="size-4" />
          {t("newStory")}
        </Link>
      </div>
      <nav aria-label={t("menu")} className="mt-4 flex flex-col gap-0.5 px-3">
        {NAV.map(({ href, key, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-2.5 rounded-[var(--radius-control)] px-3 text-sm text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink",
                active && "bg-surface-2 font-medium text-ink",
              )}
            >
              <Icon className={cn("size-4", active ? "text-teal" : "text-slate")} />
              {t(key)}
            </Link>
          );
        })}
      </nav>
      {history.length > 0 && (
        <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-3">
          <p className="px-3 pb-1.5 text-xs font-medium text-slate">{t("datasets")}</p>
          <ul className="flex flex-col gap-0.5">
            {history.slice(0, 8).map((e) => (
              <li key={e.id}>
                <Link
                  href={chatHref(e)}
                  onClick={onNavigate}
                  className="block truncate rounded-[var(--radius-control)] px-3 py-1.5 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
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
          <ThemeSwitch />
          <LocaleSwitch />
        </div>
        <p className="px-1 text-[11px] text-slate">{tc("affiliation")}</p>
      </div>
    </div>
  );
}

/** Left navigation rail on wide screens, a top bar with a drawer on narrow ones. */
export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations("nav");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r border-rule bg-surface lg:block">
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
                  aria-label="Zavřít"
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
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-6">
      <div className="max-w-2xl">
        <h1 className="text-3xl font-semibold text-ink">{title}</h1>
        {lede && <p className="mt-2 text-base leading-relaxed text-slate">{lede}</p>}
      </div>
      {actions}
    </header>
  );
}
