"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { SubmissionResult } from "@narrata/schema/teaching";
import { teachingApi, type ApiError } from "../../lib/teaching";
import { DataGrid } from "../data/DataGrid";
import { PageHeader } from "../shell/AppShell";
import { Button } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";
import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/primitives";

type Draft = { claim: string; start: string; affected: string };
const EMPTY: Draft = { claim: "", start: "", affected: "" };
const FORMATS = [
  { format: "xlsx", label: "Excel" },
  { format: "csv", label: "CSV" },
  { format: "parquet", label: "Parquet" },
  { format: "duckdb", label: "DuckDB" },
];

function TablesView({ id }: { id: string }) {
  const t = useTranslations("teaching.student");
  const tables = useQuery({ queryKey: ["a-tables", id], queryFn: () => teachingApi.tables(id) });
  const list = tables.data?.tables ?? [];
  const [active, setActive] = useState<string | null>(null);
  const current = active ?? list[0]?.name ?? null;
  const preview = useQuery({
    queryKey: ["a-preview", id, current],
    queryFn: () => teachingApi.preview(id, current ?? "", 200),
    enabled: current !== null,
  });
  if (!list.length) return null;
  return (
    <Tabs value={current ?? undefined} onValueChange={setActive}>
      <TabsList aria-label={t("tables")}>
        {list.map((tb) => (
          <TabsTrigger key={tb.name} value={tb.name}>
            {tb.name}
          </TabsTrigger>
        ))}
      </TabsList>
      {list.map((tb) => (
        <TabsContent key={tb.name} value={tb.name}>
          {preview.data && current === tb.name && (
            <>
              <DataGrid columns={preview.data.columns} rows={preview.data.rowsShown} caption={tb.name} />
              <p className="mt-2 text-xs text-slate">
                {t("rowsOf", { shown: preview.data.rowsShown.length, total: preview.data.rows })}
              </p>
            </>
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}

function SubmitForm({ id, showScore }: { id: string; showScore: boolean }) {
  const t = useTranslations("teaching.student");
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([{ ...EMPTY }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmissionResult | null>(null);
  const update = (i: number, patch: Partial<Draft>) => {
    setDrafts((all) => all.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  };

  async function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setResult(
        await teachingApi.submit(id, {
          name,
          findings: drafts.map((d) => ({
            claim: d.claim,
            start: d.start,
            entities: d.affected
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          })),
        }),
      );
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (result)
    return (
      <div role="status" className="rounded-[var(--radius-panel)] border border-teal/40 bg-teal-wash p-5">
        <p className="font-medium text-ink">{t("thanks")}</p>
        <p className="mt-1 text-sm text-ink-soft">
          {result.score
            ? t("score", {
                found: `${String(result.score.matched.length)} (${String(Math.round(result.score.recall * 100))} %)`,
                precision: Math.round(result.score.precision * 100),
              })
            : t("scoreHidden")}
        </p>
      </div>
    );

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <Field id="student-name" label={t("name")} className="max-w-sm">
        <Input
          id="student-name"
          value={name}
          maxLength={80}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </Field>
      {drafts.map((d, i) => (
        <fieldset
          key={i}
          className="flex flex-col gap-4 rounded-[var(--radius-panel)] border border-rule bg-surface p-4"
        >
          <legend className="px-1 text-sm font-medium text-ink">{t("finding", { n: i + 1 })}</legend>
          <Field id={`claim-${String(i)}`} label={t("claim")}>
            <Textarea
              id={`claim-${String(i)}`}
              rows={2}
              value={d.claim}
              maxLength={500}
              placeholder={t("claimPlaceholder")}
              onChange={(e) => {
                update(i, { claim: e.target.value });
              }}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            <Field id={`start-${String(i)}`} label={t("when")}>
              <Input
                id={`start-${String(i)}`}
                type="date"
                value={d.start}
                onChange={(e) => {
                  update(i, { start: e.target.value });
                }}
              />
            </Field>
            <Field id={`affected-${String(i)}`} label={t("affected")} hint={t("affectedHint")}>
              <Input
                id={`affected-${String(i)}`}
                value={d.affected}
                onChange={(e) => {
                  update(i, { affected: e.target.value });
                }}
              />
            </Field>
          </div>
          {drafts.length > 1 && (
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDrafts((all) => all.filter((_, j) => j !== i));
                }}
              >
                <Trash2 />
                {t("removeFinding")}
              </Button>
            </div>
          )}
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-3">
        {drafts.length < 10 && (
          <Button
            variant="secondary"
            onClick={() => {
              setDrafts((all) => [...all, { ...EMPTY }]);
            }}
          >
            <Plus />
            {t("addFinding")}
          </Button>
        )}
        <Button
          type="submit"
          disabled={busy || !name.trim() || drafts.some((d) => !d.claim.trim() || !d.start)}
        >
          {busy ? t("submitting") : t("submit")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {!showScore && <p className="text-sm text-slate">{t("scoreHidden")}</p>}
    </form>
  );
}

export function StudentAssignment({ id }: { id: string }) {
  const t = useTranslations("teaching.student");
  const q = useQuery({ queryKey: ["assignment", id], queryFn: () => teachingApi.get(id), retry: false });
  if (q.isPending) return null;
  if (!q.data) return <p className="text-base text-ink">{t("notFound")}</p>;
  const a = q.data;
  return (
    <div className="flex flex-col gap-10">
      <PageHeader title={a.title} />
      <p className="max-w-3xl whitespace-pre-line text-base leading-relaxed text-ink">{a.brief}</p>
      {a.revealed && a.story && (
        <section className="rounded-[var(--radius-panel)] border border-saffron/50 bg-saffron-wash p-5">
          <h2 className="text-lg font-semibold text-ink">{t("revealedTitle")}</h2>
          <ol className="mt-3 flex flex-col gap-3">
            {a.story.map((p) => (
              <li key={`${p.start}-${p.title}`} className="text-sm text-ink">
                <Badge tone="story">{p.start}</Badge> <strong>{p.title}</strong>
                <span className="block text-ink-soft">{p.description}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold text-ink">{t("data")}</h2>
          <div className="flex flex-wrap items-center gap-2" aria-label={t("downloads")}>
            {FORMATS.map((f) => (
              <Button key={f.format} asChild variant="secondary" size="sm">
                <a href={teachingApi.exportUrl(id, f.format)}>
                  <Download />
                  {f.label}
                </a>
              </Button>
            ))}
          </div>
        </div>
        <div className="mt-4">
          <TablesView id={id} />
        </div>
      </section>
      <section className="max-w-3xl">
        <h2 className="text-xl font-semibold text-ink">{t("submitTitle")}</h2>
        <div className="mt-4">
          <SubmitForm id={id} showScore={a.showScore || a.revealed} />
        </div>
      </section>
    </div>
  );
}
