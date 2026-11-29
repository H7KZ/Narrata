"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, CircleCheck, Download, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { DetectiveScore } from "@narrata/schema/detective";
import type { OwnSubmission, StudentFinding } from "@narrata/schema/teaching";
import { cn } from "../../lib/cn";
import { downloadFile } from "../../lib/download";
import {
  loadDraft,
  loadReceipt,
  saveDraft,
  saveReceipt,
  teachingApi,
  type ApiError,
  type DraftFinding,
  type Receipt,
} from "../../lib/teaching";
import { StoryLoader } from "../brand/StoryLoader";
import { DataGrid } from "../data/DataGrid";
import { PageHeader } from "../shell/AppShell";
import { Button } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";
import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/primitives";

const EMPTY: DraftFinding = { claim: "", start: "", affected: "" };
const FORMATS = [
  { format: "xlsx", label: "Excel" },
  { format: "csv", label: "CSV" },
  { format: "parquet", label: "Parquet" },
  { format: "duckdb", label: "DuckDB" },
];

const toDraft = (f: StudentFinding): DraftFinding => ({
  claim: f.claim,
  start: f.start,
  affected: f.entities.join(", "),
});

function Loading({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 py-6 text-[15px] text-slate">
      <StoryLoader size={28} />
      {label}
    </div>
  );
}

function TablesView({ id }: { id: string }) {
  const t = useTranslations("teaching.student");
  const tc = useTranslations("common");
  const tables = useQuery({ queryKey: ["a-tables", id], queryFn: () => teachingApi.tables(id) });
  const list = tables.data?.tables ?? [];
  const [active, setActive] = useState<string | null>(null);
  const current = active ?? list[0]?.name ?? null;
  const preview = useQuery({
    queryKey: ["a-preview", id, current],
    queryFn: () => teachingApi.preview(id, current ?? "", 200),
    enabled: current !== null,
  });
  if (tables.isPending) return <Loading label={tc("loading")} />;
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
          {current === tb.name && preview.isPending && <Loading label={tc("loading")} />}
          {preview.data && current === tb.name && (
            <>
              <DataGrid columns={preview.data.columns} rows={preview.data.rowsShown} caption={tb.name} />
              <p className="mt-2 text-sm text-slate">
                {t("rowsOf", { shown: preview.data.rowsShown.length, total: preview.data.rows })}
              </p>
            </>
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}

function ScoreLine({ score }: { score: DetectiveScore | null }) {
  const t = useTranslations("teaching.student");
  return (
    <p className="text-[15px] text-ink-soft">
      {score
        ? t("score", { found: Math.round(score.recall * 100), precision: Math.round(score.precision * 100) })
        : t("scoreHidden")}
    </p>
  );
}

/** What this browser submitted: findings, score (if shown), and the lecturer's review after the reveal. */
function MySubmission({
  id,
  receipt,
  canResubmit,
  onResubmit,
}: {
  id: string;
  receipt: Receipt;
  canResubmit: boolean;
  onResubmit: (s: OwnSubmission) => void;
}) {
  const t = useTranslations("teaching.student");
  const tc = useTranslations("common");
  const format = useFormatter();
  const q = useQuery({
    queryKey: ["own", id, receipt.id],
    queryFn: () => teachingApi.own(id, receipt.id, receipt.token),
    retry: false,
  });
  if (q.isPending) return <Loading label={tc("loading")} />;
  if (!q.data)
    return (
      <p role="alert" className="text-[15px] text-danger">
        {t("receiptLost")}
      </p>
    );
  const s = q.data;
  const review = s.review;
  return (
    <div className="flex flex-col gap-5">
      <div
        role="status"
        className="flex items-start gap-3 rounded-[var(--radius-panel)] border border-teal/30 bg-teal-wash p-5"
      >
        <CircleCheck className="mt-0.5 size-5 shrink-0 text-teal" aria-hidden />
        <div>
          <p className="font-semibold text-ink">{t("thanks")}</p>
          <p className="text-sm text-ink-soft">
            {t("submittedAs", {
              name: s.name,
              when: format.dateTime(new Date(s.createdAt), { dateStyle: "medium", timeStyle: "short" }),
            })}
          </p>
          <div className="mt-1">
            <ScoreLine score={s.score} />
          </div>
        </div>
      </div>

      {review && (
        <section className="rounded-[var(--radius-panel)] border border-rule bg-surface p-5">
          <h3 className="text-lg font-bold text-ink">{t("reviewTitle")}</h3>
          {review.points !== null && (
            <p className="mt-1 font-display text-2xl font-bold text-ink">
              {t("points", { points: review.points, max: review.maxPoints ?? "–" })}
            </p>
          )}
          {review.comment && (
            <blockquote className="mt-3 whitespace-pre-line border-l-[3px] border-fis pl-4 text-[15px] leading-relaxed text-ink">
              {review.comment}
            </blockquote>
          )}
        </section>
      )}

      <section>
        <h3 className="text-base font-bold text-ink">{t("yourFindings")}</h3>
        <ol className="mt-3 flex flex-col divide-y divide-rule overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface">
          {s.findings.map((f, i) => {
            const verdict = review?.verdicts[i] ?? null;
            return (
              <li key={i} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5 font-mono text-xs text-slate">{f.start}</span>
                <span className="min-w-0 flex-1 text-[15px] text-ink">
                  {f.claim}
                  {f.entities.length > 0 && (
                    <span className="block text-sm text-ink-soft">{f.entities.join(", ")}</span>
                  )}
                </span>
                {verdict && (
                  <Badge tone={verdict === "accepted" ? "teal" : "danger"} className="shrink-0">
                    {verdict === "accepted" ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                    {verdict === "accepted" ? t("accepted") : t("rejected")}
                  </Badge>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {canResubmit && (
        <div>
          <Button
            variant="secondary"
            onClick={() => {
              onResubmit(s);
            }}
          >
            <RotateCcw />
            {t("resubmit")}
          </Button>
          <p className="mt-2 text-sm text-slate">{t("resubmitHint")}</p>
        </div>
      )}
    </div>
  );
}

/**
 * The finding form. Work in progress is kept in this browser (autosave), so a closed tab or a reload
 * loses nothing; it is cleared once the submission is accepted.
 */
function SubmitForm({
  id,
  showScore,
  initial,
  onSubmitted,
}: {
  id: string;
  showScore: boolean;
  initial: { name: string; findings: DraftFinding[] } | null;
  onSubmitted: (r: Receipt) => void;
}) {
  const t = useTranslations("teaching.student");
  const format = useFormatter();
  const [restored] = useState(() => (initial ? null : loadDraft(id)));
  const [name, setName] = useState(initial?.name ?? restored?.name ?? "");
  const [drafts, setDrafts] = useState<DraftFinding[]>(
    initial?.findings ?? restored?.findings ?? [{ ...EMPTY }],
  );
  const [savedAt, setSavedAt] = useState<string | null>(restored?.savedAt ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef(true);

  // autosave (debounced); skip the very first render so restoring does not count as an edit
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const empty = !name.trim() && drafts.every((d) => !d.claim.trim() && !d.start && !d.affected.trim());
    const timer = setTimeout(() => {
      if (empty) {
        saveDraft(id, null);
        setSavedAt(null);
        return;
      }
      const at = new Date().toISOString();
      saveDraft(id, { name, findings: drafts, savedAt: at });
      setSavedAt(at);
    }, 400);
    return () => {
      clearTimeout(timer);
    };
  }, [id, name, drafts]);

  const update = (i: number, patch: Partial<DraftFinding>) => {
    setDrafts((all) => all.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  };
  const missing = !name.trim() || drafts.some((d) => !d.claim.trim() || !d.start);

  async function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    if (missing) {
      setError(t("missing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await teachingApi.submit(id, {
        name,
        findings: drafts.map((d) => ({
          claim: d.claim,
          start: d.start,
          entities: d.affected
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        })),
      });
      saveDraft(id, null);
      onSubmitted({ id: res.id, token: res.receiptToken, at: new Date().toISOString() });
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5" noValidate>
      {restored && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius-control)] bg-surface-2 px-3 py-2 text-sm text-ink-soft">
          {t("draftRestored", {
            when: format.dateTime(new Date(restored.savedAt), { dateStyle: "short", timeStyle: "short" }),
          })}
          <button
            type="button"
            className="font-semibold text-teal underline-offset-4 hover:underline"
            onClick={() => {
              saveDraft(id, null);
              setName("");
              setDrafts([{ ...EMPTY }]);
            }}
          >
            {t("draftDiscard")}
          </button>
        </p>
      )}
      <Field id="student-name" label={t("name")} className="max-w-sm">
        <Input
          id="student-name"
          value={name}
          maxLength={80}
          autoComplete="name"
          aria-invalid={error !== null && !name.trim()}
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
          <legend className="px-1 text-[15px] font-semibold text-ink">{t("finding", { n: i + 1 })}</legend>
          <Field id={`claim-${String(i)}`} label={t("claim")}>
            <Textarea
              id={`claim-${String(i)}`}
              rows={2}
              value={d.claim}
              maxLength={500}
              placeholder={t("claimPlaceholder")}
              aria-invalid={error !== null && !d.claim.trim()}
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
                aria-invalid={error !== null && !d.start}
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
      <div className="flex flex-wrap items-center gap-3">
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
        <Button type="submit" disabled={busy}>
          {busy ? t("submitting") : t("submit")}
        </Button>
        <span className="text-sm text-slate" aria-live="polite">
          {savedAt ? t("draftSaved") : ""}
        </span>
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

function Downloads({ id }: { id: string }) {
  const t = useTranslations("teaching.student");
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("downloads")}>
      {FORMATS.map((f) => (
        <Button
          key={f.format}
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={() => {
            setBusy(f.format);
            downloadFile(teachingApi.exportUrl(id, f.format))
              .catch((err: unknown) => {
                toast.error(t("downloadFailed", { error: err instanceof Error ? err.message : "" }));
              })
              .finally(() => {
                setBusy(null);
              });
          }}
        >
          <Download className={cn(busy === f.format && "animate-bounce")} />
          {busy === f.format ? t("preparing") : f.label}
        </Button>
      ))}
    </div>
  );
}

export function StudentAssignment({ id }: { id: string }) {
  const t = useTranslations("teaching.student");
  const tc = useTranslations("common");
  const q = useQuery({ queryKey: ["assignment", id], queryFn: () => teachingApi.get(id), retry: false });
  const [receipt, setReceipt] = useState<Receipt | null>(() => loadReceipt(id));
  const [editing, setEditing] = useState<{ name: string; findings: DraftFinding[] } | null>(null);
  if (q.isPending) return <Loading label={tc("loading")} />;
  if (!q.data) return <p className="text-base text-ink">{t("notFound")}</p>;
  const a = q.data;
  const showForm = !a.revealed && (receipt === null || editing !== null);
  return (
    <div className="flex flex-col gap-10">
      <PageHeader title={a.title} />
      <p className="max-w-3xl whitespace-pre-line text-[17px] leading-relaxed text-ink">{a.brief}</p>
      {a.revealed && a.story && (
        <section className="rounded-[var(--radius-panel)] border border-saffron/40 bg-saffron-wash p-5">
          <h2 className="text-lg font-bold text-ink">{t("revealedTitle")}</h2>
          <ol className="mt-3 flex flex-col gap-3">
            {a.story.map((p) => (
              <li key={p.id} className="text-[15px] text-ink">
                <Badge tone="story">{p.start}</Badge> <strong>{p.title}</strong>
                <span className="block text-ink-soft">{p.description}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-ink">{t("data")}</h2>
          <Downloads id={id} />
        </div>
        <div className="mt-4">
          <TablesView id={id} />
        </div>
      </section>
      <section className="max-w-3xl">
        <h2 className="text-xl font-bold text-ink">{showForm ? t("submitTitle") : t("yourSubmission")}</h2>
        <div className="mt-4">
          {showForm ? (
            <SubmitForm
              key={editing ? "edit" : "new"}
              id={id}
              showScore={a.showScore}
              initial={editing}
              onSubmitted={(r) => {
                saveReceipt(id, r);
                setReceipt(r);
                setEditing(null);
                toast.success(t("thanks"));
              }}
            />
          ) : receipt ? (
            <MySubmission
              id={id}
              receipt={receipt}
              canResubmit={!a.revealed}
              onResubmit={(s) => {
                setEditing({ name: s.name, findings: s.findings.map(toDraft) });
              }}
            />
          ) : (
            <p className="text-[15px] text-slate">{t("closed")}</p>
          )}
        </div>
      </section>
    </div>
  );
}
