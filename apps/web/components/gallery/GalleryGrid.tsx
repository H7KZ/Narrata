"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { GalleryItem } from "@narrata/schema/api";
import { apiUrl } from "../../lib/api";
import { cn } from "../../lib/cn";
import { Badge } from "../ui/primitives";

export async function fetchGallery(): Promise<GalleryItem[]> {
  const res = await fetch(`${apiUrl()}/gallery`);
  if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
  return ((await res.json()) as { items: GalleryItem[] }).items;
}

export function useGallery() {
  return useQuery({ queryKey: ["gallery"], queryFn: fetchGallery, staleTime: 60_000 });
}

/** One case: what happened, in which company; the whole tile opens the read-only session. */
function GalleryCard({ item }: { item: GalleryItem }) {
  const t = useTranslations("gallery");
  const tc = useTranslations("common");
  return (
    <li>
      <Link
        href={`/studio?s=${encodeURIComponent(item.sessionId)}`}
        className="group flex h-full flex-col rounded-[var(--radius-panel)] border border-rule bg-surface p-5 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] hover:border-teal hover:shadow-[0_6px_20px_-10px_rgb(0_98_82/35%)]"
      >
        <div className="flex flex-wrap gap-1.5">
          {item.tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </div>
        <h3 className="mt-3 text-xl font-bold leading-snug text-ink">{item.title}</h3>
        <p className="mt-2 line-clamp-4 text-[15px] leading-relaxed text-ink-soft">{item.summary}</p>
        <div className="mt-auto flex items-center justify-between border-t border-rule pt-4 text-sm">
          <span className="text-slate">{tc("datasets", { count: item.datasets })}</span>
          <span className="font-semibold text-teal underline-offset-4 group-hover:underline">
            {t("open")}
          </span>
        </div>
      </Link>
    </li>
  );
}

export function GalleryGrid({ limit, className }: { limit?: number; className?: string }) {
  const t = useTranslations("gallery");
  const tc = useTranslations("common");
  const q = useGallery();
  if (q.isPending)
    return (
      <ul className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", className)} aria-busy="true">
        {Array.from({ length: limit ?? 3 }, (_, i) => (
          <li
            key={i}
            className="h-56 animate-pulse rounded-[var(--radius-panel)] border border-rule bg-surface"
          />
        ))}
      </ul>
    );
  if (q.isError)
    return (
      <div className="flex items-center gap-3 text-[15px] text-ink-soft">
        {t("error")}
        <button
          type="button"
          className="font-semibold text-teal underline-offset-4 hover:underline"
          onClick={() => void q.refetch()}
        >
          {tc("retry")}
        </button>
      </div>
    );
  const items = limit ? q.data.slice(0, limit) : q.data;
  if (items.length === 0) return <p className="text-sm text-slate">{t("empty")}</p>;
  return (
    <ul className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", className)}>
      {items.map((item) => (
        <GalleryCard key={item.slug} item={item} />
      ))}
    </ul>
  );
}
