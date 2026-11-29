"use client";

import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import type { SessionState } from "@narrata/schema/api";
import { apiUrl } from "../../lib/api";
import { createLiveSource } from "../../lib/chat/liveSource";
import { remember } from "../../lib/history";
import { StoryLoader } from "../brand/StoryLoader";
import { ChatWorkspace } from "../chat/ChatWorkspace";
import { StepList } from "../shell/AppShell";
import { Badge } from "../ui/primitives";
import { StoryForm } from "./StoryForm";

async function fetchSession(id: string): Promise<SessionState | null> {
  const res = await fetch(`${apiUrl()}/sessions/${encodeURIComponent(id)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
  return (await res.json()) as SessionState;
}

function NewStory() {
  const t = useTranslations("studio");
  const router = useRouter();
  return (
    <div className="mx-auto grid max-w-6xl gap-12 px-5 py-10 lg:grid-cols-[minmax(0,1fr)_300px] lg:px-10 lg:py-12">
      <section>
        <h1 className="text-[2rem] font-bold leading-tight text-ink">{t("newTitle")}</h1>
        <p className="mt-2 max-w-2xl text-[17px] leading-relaxed text-ink-soft">{t("newLede")}</p>
        <div className="mt-8">
          <StoryForm
            onSent={(info) => {
              remember({
                id: info.sessionId,
                company: info.company,
                story: info.story,
                createdAt: new Date().toISOString(),
              });
              router.push(`/studio?s=${encodeURIComponent(info.sessionId)}`);
            }}
          />
        </div>
      </section>
      <aside className="lg:pt-[5.5rem]">
        <StepList
          title={t("whatTitle")}
          steps={(["what1", "what2", "what3", "what4"] as const).map((k) => t(k))}
        />
      </aside>
    </div>
  );
}

function Workspace({ session }: { session: SessionState }) {
  const t = useTranslations("studio");
  const readOnly = Boolean(session.gallery);
  const source = useMemo(() => createLiveSource(session.id, { demo: readOnly }), [session.id, readOnly]);
  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col lg:h-dvh">
      <header className="flex min-h-16 items-center gap-3 border-b border-rule bg-surface px-5 py-2">
        <h1
          className="min-w-0 flex-1 truncate font-display text-lg font-bold text-ink"
          title={session.input.company}
        >
          {session.input.company}
        </h1>
        {readOnly && (
          <Badge tone="neutral" className="shrink-0">
            <Eye className="size-3.5" aria-hidden />
            {t("readOnly")}
          </Badge>
        )}
      </header>
      <div className="min-h-0 flex-1">
        <ChatWorkspace source={source} title={session.input.company} />
      </div>
    </div>
  );
}

/** /studio: a new story form, or the workspace of `?s=<sessionId>`. */
export function Studio({ sessionId }: { sessionId: string | null }) {
  const t = useTranslations("studio");
  const q = useQuery({
    queryKey: ["session", sessionId],
    queryFn: () => fetchSession(sessionId ?? ""),
    enabled: sessionId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });
  if (!sessionId) return <NewStory />;
  if (q.isPending)
    return (
      <div className="flex items-center gap-3 px-5 py-10 text-[15px] text-slate">
        <StoryLoader size={28} />
        {t("loading")}
      </div>
    );
  if (!q.data)
    return (
      <div className="mx-auto max-w-xl px-5 py-16">
        <p className="text-[17px] text-ink">{t("missing")}</p>
        <Link
          href="/studio"
          className="mt-3 inline-block text-[15px] font-semibold text-teal underline-offset-4 hover:underline"
        >
          {t("missingCta")}
        </Link>
      </div>
    );
  return <Workspace session={q.data} />;
}
