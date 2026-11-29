"use client";

import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import type { SessionState } from "@narrata/schema/api";
import { apiUrl } from "../../lib/api";
import { useHistory } from "../../lib/history";
import { manageLink, saveOwned, studentLink, teachingApi, useOwned, type ApiError } from "../../lib/teaching";
import { useGallery } from "../gallery/GalleryGrid";
import { StepList } from "../shell/AppShell";
import { Button } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";
import { CopyButton } from "../ui/copy";
import { Select, Switch } from "../ui/primitives";

export function CopyField({ id, label, value }: { id: string; label: string; value: string }) {
  return (
    <Field id={id} label={label}>
      <div className="flex gap-2">
        <Input
          id={id}
          readOnly
          value={value}
          className="font-mono text-xs"
          onFocus={(e) => {
            e.target.select();
          }}
        />
        <CopyButton value={value} />
      </div>
    </Field>
  );
}

async function sessionDatasets(id: string): Promise<SessionState | null> {
  const res = await fetch(`${apiUrl()}/sessions/${encodeURIComponent(id)}`);
  return res.ok ? ((await res.json()) as SessionState) : null;
}

function CreateForm() {
  const t = useTranslations("teaching");
  const history = useHistory();
  const gallery = useGallery();
  const [sessionId, setSessionId] = useState("");
  const [datasetId, setDatasetId] = useState("dat1");
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [showScore, setShowScore] = useState(true);
  const [revealAt, setRevealAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; token: string } | null>(null);
  const tc = useTranslations("common");
  const session = useQuery({
    queryKey: ["session-datasets", sessionId],
    queryFn: () => sessionDatasets(sessionId),
    enabled: sessionId !== "",
  });
  const options = [
    ...history.map((h) => ({ value: h.id, label: `${t("fromMine")}: ${h.company}` })),
    ...(gallery.data ?? []).map((g) => ({ value: g.sessionId, label: `${t("fromGallery")}: ${g.title}` })),
  ];
  const datasets = session.data?.datasets ?? [];

  async function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await teachingApi.create({
        sessionId,
        datasetId,
        title,
        brief,
        showScore,
        ...(revealAt ? { revealAt } : {}),
      });
      saveOwned({ id: res.id, title, token: res.manageToken, createdAt: new Date().toISOString() });
      setCreated({ id: res.id, token: res.manageToken });
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (created)
    return (
      <div className="flex flex-col gap-5 rounded-[var(--radius-panel)] border border-teal/40 bg-teal-wash p-6">
        <h2 className="text-xl font-bold text-ink">{t("createdTitle")}</h2>
        <CopyField id="student-link" label={t("studentLink")} value={studentLink(created.id)} />
        <CopyField id="manage-link" label={t("manageLink")} value={manageLink(created.id, created.token)} />
        <p className="text-sm text-ink-soft">{t("manageWarning")}</p>
        <div>
          <Button asChild>
            <Link href={`/vyuka/spravovat/${created.id}#t=${encodeURIComponent(created.token)}`}>
              {t("openManage")}
            </Link>
          </Button>
        </div>
      </div>
    );

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <Field id="session" label={t("source")} hint={t("sourceHint")}>
        <Select
          id="session"
          value={sessionId}
          onValueChange={(v) => {
            setSessionId(v);
            setDatasetId("dat1");
          }}
          placeholder={t("pickSession")}
          options={options}
        />
      </Field>
      {sessionId && (
        <Field
          id="dataset"
          label={t("dataset")}
          hint={session.isPending ? tc("loading") : datasets.length === 0 ? t("noDatasets") : undefined}
        >
          <Select
            id="dataset"
            value={datasetId}
            onValueChange={setDatasetId}
            options={datasets.map((d) => ({
              value: d.id,
              label: d.question ? `${d.id}: ${d.question}` : d.id,
            }))}
          />
        </Field>
      )}
      <Field id="title" label={t("assignmentTitle")}>
        <Input
          id="title"
          value={title}
          maxLength={160}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
        />
      </Field>
      <Field id="brief" label={t("brief")}>
        <Textarea
          id="brief"
          rows={5}
          value={brief}
          maxLength={4000}
          placeholder={t("briefPlaceholder")}
          onChange={(e) => {
            setBrief(e.target.value);
          }}
        />
      </Field>
      <div className="flex items-center gap-3">
        <Switch id="showScore" checked={showScore} onCheckedChange={setShowScore} />
        <label htmlFor="showScore" className="text-[15px] text-ink">
          {t("showScore")}
        </label>
      </div>
      <Field id="revealAt" label={t("revealAt")} hint={t("revealHint")} className="max-w-xs">
        <Input
          id="revealAt"
          type="date"
          value={revealAt}
          onChange={(e) => {
            setRevealAt(e.target.value);
          }}
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          disabled={busy || !sessionId || datasets.length === 0 || !title.trim() || !brief.trim()}
        >
          {busy ? t("creating") : t("create")}
        </Button>
        {!busy && (!sessionId || !title.trim() || !brief.trim()) && (
          <span className="text-sm text-slate">{t("createMissing")}</span>
        )}
      </div>
    </form>
  );
}

export function TeachingHome() {
  const t = useTranslations("teaching");
  const format = useFormatter();
  const owned = useOwned();
  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section>
        <h2 className="text-xl font-bold text-ink">{t("createTitle")}</h2>
        <div className="mt-5 max-w-2xl">
          <CreateForm />
        </div>
      </section>
      <aside className="flex flex-col gap-10">
        <div>
          <StepList
            title={t("howTitle")}
            steps={(["how1", "how2", "how3", "how4"] as const).map((k) => t(k))}
          />
          <p className="mt-4 rounded-[var(--radius-control)] bg-surface-2 px-3 py-2 text-sm leading-relaxed text-ink-soft">
            {t("hiring")}
          </p>
        </div>
        <section>
          <h2 className="text-lg font-bold text-ink">{t("mine")}</h2>
          {owned.length === 0 ? (
            <p className="mt-3 text-[15px] text-slate">{t("mineEmpty")}</p>
          ) : (
            <ul className="mt-3 divide-y divide-rule overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface">
              {owned.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`/vyuka/spravovat/${a.id}#t=${encodeURIComponent(a.token)}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-surface-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{a.title}</span>
                      <span className="text-xs text-slate">
                        {format.dateTime(new Date(a.createdAt), { dateStyle: "medium" })}
                      </span>
                    </span>
                    <ExternalLink className="size-4 shrink-0 text-slate" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}
