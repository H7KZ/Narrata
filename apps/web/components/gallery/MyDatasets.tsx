"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { chatHref, forget, useHistory } from "../../lib/history";
import { Button } from "../ui/button";

export function MyDatasets() {
  const t = useTranslations("datasets");
  const format = useFormatter();
  const entries = useHistory();
  if (entries.length === 0)
    return (
      <div className="rounded-[var(--radius-panel)] border border-dashed border-rule-strong px-6 py-12 text-center">
        <p className="text-base text-ink">{t("empty")}</p>
        <Button asChild className="mt-4">
          <Link href="/studio">{t("emptyCta")}</Link>
        </Button>
      </div>
    );
  return (
    <ul className="divide-y divide-rule rounded-[var(--radius-panel)] border border-rule bg-surface">
      {entries.map((e) => (
        <li key={e.id} className="flex items-center gap-4 px-5 py-4">
          <Link href={chatHref(e)} className="min-w-0 flex-1 group">
            <span className="block truncate font-medium text-ink group-hover:text-teal">{e.company}</span>
            <span className="mt-0.5 block truncate text-sm text-slate">{e.story}</span>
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
            }}
          >
            <Trash2 />
          </Button>
        </li>
      ))}
    </ul>
  );
}
