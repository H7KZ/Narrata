"use client";

import { KeyRound, Monitor, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { cn } from "../../lib/cn";
import { PROVIDERS, useLlmSettings } from "../../lib/llmSettings";

const noopSubscribe = () => () => undefined;
const useMounted = () =>
  useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

/** Light / dark / system as a three-way segmented control. */
export function ThemeSwitch({ className }: { className?: string }) {
  const t = useTranslations("common");
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const options = [
    { id: "light", label: t("light"), icon: Sun },
    { id: "dark", label: t("dark"), icon: Moon },
    { id: "system", label: t("system"), icon: Monitor },
  ] as const;
  return (
    <div
      role="radiogroup"
      aria-label={t("theme")}
      className={cn("inline-flex rounded-[var(--radius-control)] border border-rule p-0.5", className)}
    >
      {options.map(({ id, label, icon: Icon }) => {
        const active = mounted && (theme ?? "system") === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => {
              setTheme(id);
            }}
            className={cn(
              "inline-flex size-7 items-center justify-center rounded-[3px] text-slate transition-colors hover:text-ink",
              active && "bg-surface-2 text-ink",
            )}
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}

/** cs / en; the choice is a cookie read on the server (no URL prefix). */
export function LocaleSwitch({ className }: { className?: string }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  return (
    <div
      role="radiogroup"
      aria-label={t("language")}
      className={cn("inline-flex rounded-[var(--radius-control)] border border-rule p-0.5", className)}
    >
      {(["cs", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={locale === l}
          onClick={() => {
            document.cookie = `NEXT_LOCALE=${l}; path=/; max-age=31536000; samesite=lax`;
            router.refresh();
          }}
          className={cn(
            "h-7 rounded-[3px] px-2 text-xs font-medium uppercase text-slate transition-colors hover:text-ink",
            locale === l && "bg-surface-2 text-ink",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/** Which model jobs run with; links to the key settings. */
export function LlmStatus({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("llm");
  const s = useLlmSettings();
  const mounted = useMounted();
  const label = s ? (PROVIDERS.find((p) => p.id === s.provider)?.label ?? s.provider) : null;
  return (
    <Link
      href="/nastaveni"
      className={cn(
        "group flex items-center gap-2 rounded-[var(--radius-control)] border px-2.5 py-2 text-xs transition-colors",
        mounted && s
          ? "border-rule text-ink-soft hover:border-teal"
          : "border-saffron/50 bg-saffron-wash text-saffron-ink hover:border-saffron",
      )}
    >
      <KeyRound className="size-3.5 shrink-0" />
      {!compact && (
        <span className="min-w-0 truncate">
          {mounted && s && label ? t("using", { provider: label, model: s.model }) : t("none")}
        </span>
      )}
    </Link>
  );
}
