"use client";

import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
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
            "h-8 min-w-8 rounded-[4px] px-2 text-xs font-semibold uppercase text-slate transition-colors hover:bg-surface-2 hover:text-ink",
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
        "group flex items-center gap-2 rounded-[var(--radius-control)] border px-2.5 py-2 text-[13px] transition-colors",
        mounted && s
          ? "border-rule text-ink-soft hover:border-teal"
          : "border-rule bg-surface text-ink-soft hover:border-teal hover:text-ink",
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
