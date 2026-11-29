"use client";

import { Database, Trash2 } from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { chatHref, forget, remember, useHistory } from "../../lib/history";
import { Button } from "../ui/button";

export function MyDatasets() {
  const t = useTranslations("datasets");
  const format = useFormatter();
  const entries = useHistory();
  if (entries.length === 0)
    return (
      <div className="flex flex-col items-center rounded-[var(--radius-panel)] border border-dashed border-rule-strong bg-surface-2/50 px-6 py-14 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-teal-wash text-teal">
          <Database className="size-6" aria-hidden />
        </span>
        <p className="mt-4 text-lg font-bold text-ink">{t("empty")}</p>
        <p className="mt-1 max-w-md text-[15px] leading-relaxed text-ink-soft">{t("emptyBody")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link href="/studio">{t("emptyCta")}</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/galerie">{t("emptyGallery")}</Link>
          </Button>
        </div>
      </div>
    );
  return (
    <ul className="divide-y divide-rule overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface">
      {entries.map((e) => (
        <li key={e.id} className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-surface-2/60">
          <Link href={chatHref(e)} className="group min-w-0 flex-1 rounded-[var(--radius-control)]">
            <span className="block truncate text-[15px] font-semibold text-ink group-hover:text-teal-strong">
              {e.company}
            </span>
            <span className="mt-0.5 block truncate text-sm text-ink-soft">{e.story}</span>
          </Link>
          <time dateTime={e.createdAt} className="hidden shrink-0 text-sm text-slate sm:block">
            {format.dateTime(new Date(e.createdAt), { dateStyle: "medium" })}
          </time>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("remove")}
            title={t("remove")}
            onClick={() => {
              forget(e.id);
              toast(t("removed", { name: e.company }), {
                action: {
                  label: t("undo"),
                  onClick: () => {
                    remember(e);
                  },
                },
              });
            }}
          >
            <Trash2 />
          </Button>
        </li>
      ))}
    </ul>
  );
}
