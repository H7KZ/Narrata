"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Download, Eye, EyeOff, MessageSquare, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { SubmissionReview, SubmissionView } from "@narrata/schema/teaching";
import { cn } from "../../lib/cn";
import { forgetOwned, loadOwned, manageLink, saveOwned, studentLink, teachingApi } from "../../lib/teaching";
import { StoryLoader } from "../brand/StoryLoader";
import { PageHeader } from "../shell/AppShell";
import { Button } from "../ui/button";
import { Input, Label, Textarea } from "../ui/field";
import { Badge, Dialog, DialogClose, DialogContent, DialogTrigger } from "../ui/primitives";
import { CopyField } from "./TeachingHome";

/** The token from the link's #t=… (kept out of server logs), else from this browser's saved list. */
function useToken(id: string): string | null {
  return useSyncExternalStore(
    () => () => undefined,
    () => {
      const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("t");
      return fromHash ?? loadOwned().find((a) => a.id === id)?.token ?? null;
    },
    () => null,
  );
}

type Verdict = "accepted" | "rejected" | null;

/** The lecturer's rating of one submission: points, a verdict per finding, a comment for the student. */
function ReviewPanel({
  id,
  token,
  submission,
  story,
}: {
  id: string;
  token: string;
  submission: SubmissionView;
  story: { id: string; title: string }[];
}) {
  const tm = useTranslations("teaching.manage");
  const client = useQueryClient();
  const matchedBy = new Map(submission.score.matched.map((m) => [m.findingIndex, m.storyPointId]));
  // a finding that hit a story point starts as accepted; the lecturer overrides
  const [verdicts, setVerdicts] = useState<Verdict[]>(
    () =>
      submission.review?.verdicts ??
      submission.findings.map((_, i) => (matchedBy.has(i) ? "accepted" : null)),
  );
  const [points, setPoints] = useState(submission.review?.points?.toString() ?? "");
  const [maxPoints, setMaxPoints] = useState(submission.review?.maxPoints?.toString() ?? "10");
  const [comment, setComment] = useState(submission.review?.comment ?? "");
  const [saving, setSaving] = useState(false);
  const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.round(Number(v))));

  return (
    <form
      className="flex flex-col gap-4 rounded-[var(--radius-control)] bg-surface-2/70 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const review: SubmissionReview = {
          points: num(points),
          maxPoints: num(maxPoints) || null,
          verdicts,
          comment: comment.trim(),
        };
        setSaving(true);
        teachingApi
          .review(id, token, submission.id, review)
          .then(() => {
            toast.success(tm("reviewSaved", { name: submission.name }));
            return client.invalidateQueries({ queryKey: ["manage", id] });
          })
          .catch((err: unknown) => {
            toast.error(err instanceof Error ? err.message : tm("reviewFailed"));
          })
          .finally(() => {
            setSaving(false);
          });
      }}
    >
      <ol className="flex flex-col gap-2">
        {submission.findings.map((f, i) => {
          const hit = matchedBy.get(i);
          const v = verdicts[i] ?? null;
          return (
            <li
              key={i}
              className="flex flex-wrap items-start gap-3 rounded-[var(--radius-control)] bg-surface p-3"
            >
              <div className="min-w-0 flex-1 text-sm">
                <span className="font-mono text-xs text-slate">{f.start}</span>{" "}
                <span className="text-ink">{f.claim}</span>
                {f.entities.length > 0 && (
                  <span className="block text-xs text-ink-soft">{f.entities.join(", ")}</span>
                )}
                <span className={cn("mt-1 block text-xs", hit ? "text-teal-strong" : "text-slate")}>
                  {hit
                    ? tm("autoHit", { point: story.find((p) => p.id === hit)?.title ?? hit })
                    : tm("autoMiss")}
                </span>
              </div>
              <div className="flex gap-1" role="radiogroup" aria-label={tm("verdictFor", { n: i + 1 })}>
                {(["accepted", "rejected"] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    role="radio"
                    aria-checked={v === opt}
                    onClick={() => {
                      setVerdicts((all) => all.map((x, j) => (j === i ? (x === opt ? null : opt) : x)));
                    }}
                    className={cn(
                      "inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border px-2.5 text-xs font-semibold transition-colors",
                      v === opt
                        ? opt === "accepted"
                          ? "border-teal bg-teal text-white"
                          : "border-danger bg-danger text-white"
                        : "border-rule-strong bg-surface text-ink-soft hover:border-teal hover:text-ink",
                    )}
                  >
                    {opt === "accepted" ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                    {opt === "accepted" ? tm("accept") : tm("reject")}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`points-${submission.id}`}>{tm("points")}</Label>
        <div className="flex items-center gap-2">
          <Input
            id={`points-${submission.id}`}
            type="number"
            min={0}
            max={1000}
            inputMode="numeric"
            value={points}
            className="w-20"
            onChange={(e) => {
              setPoints(e.target.value);
            }}
          />
          <span className="text-slate">/</span>
          <Input
            aria-label={tm("maxPoints")}
            type="number"
            min={1}
            max={1000}
            inputMode="numeric"
            value={maxPoints}
            className="w-20"
            onChange={(e) => {
              setMaxPoints(e.target.value);
            }}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`comment-${submission.id}`}>{tm("comment")}</Label>
        <Textarea
          id={`comment-${submission.id}`}
          rows={3}
          maxLength={2000}
          value={comment}
          placeholder={tm("commentPlaceholder")}
          onChange={(e) => {
            setComment(e.target.value);
          }}
        />
        <p className="text-sm text-slate">{tm("commentHint")}</p>
      </div>
      <div>
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? tm("saving") : tm("saveReview")}
        </Button>
      </div>
    </form>
  );
}

function SubmissionRow({
  id,
  token,
  s,
  story,
}: {
  id: string;
  token: string;
  s: SubmissionView;
  story: { id: string; title: string }[];
}) {
  const tm = useTranslations("teaching.manage");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-[var(--radius-panel)] border border-rule bg-surface">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
        }}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-[var(--radius-panel)] px-4 py-3 text-left transition-colors hover:bg-surface-2/60"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-ink">{s.name}</span>
          <span className="text-sm text-slate">
            {format.dateTime(new Date(s.createdAt), { dateStyle: "short", timeStyle: "short" })} ·{" "}
            {tm("findingsCount", { count: s.findings.length })}
          </span>
        </span>
        <span className="text-sm text-ink-soft">
          {tm("auto", {
            recall: Math.round(s.score.recall * 100),
            precision: Math.round(s.score.precision * 100),
          })}
        </span>
        {s.review ? (
          <Badge tone="teal">
            <Check className="size-3.5" />
            {s.review.points !== null
              ? tm("pointsShort", { points: s.review.points, max: s.review.maxPoints ?? "–" })
              : tm("reviewed")}
          </Badge>
        ) : (
          <Badge>{tm("notReviewed")}</Badge>
        )}
        <ChevronDown
          className={cn("size-4 text-slate transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open && (
        <div className="px-4 pb-4">
          <ReviewPanel id={id} token={token} submission={s} story={story} />
        </div>
      )}
    </li>
  );
}

export function ManageAssignment({ id }: { id: string }) {
  const t = useTranslations("teaching");
  const tm = useTranslations("teaching.manage");
  const tc = useTranslations("common");
  const router = useRouter();
  const client = useQueryClient();
  const token = useToken(id);
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["manage", id, token],
    queryFn: async () => {
      const data = await teachingApi.manage(id, token ?? "");
      saveOwned({
        id,
        title: data.assignment.title,
        token: token ?? "",
        createdAt: data.assignment.createdAt,
      });
      return data;
    },
    enabled: token !== null,
    retry: false,
    // new submissions show up while the page is open (a class submitting live)
    refetchInterval: 20_000,
  });
  if (token === null) return <p className="text-base text-ink">{tm("forbidden")}</p>;
  if (q.isPending)
    return (
      <div className="flex items-center gap-3 py-6 text-[15px] text-slate">
        <StoryLoader size={28} />
        {tc("loading")}
      </div>
    );
  if (q.isError) {
    // 403 wrong token, 404 no such assignment: both mean "this link does not work"
    const status = (q.error as Error & { status?: number }).status;
    const forbidden = status === 403 || status === 404;
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-base text-ink">{forbidden ? tm("forbidden") : tm("loadFailed")}</p>
        {!forbidden && (
          <Button variant="secondary" onClick={() => void q.refetch()}>
            {tc("retry")}
          </Button>
        )}
      </div>
    );
  }
  const { assignment: a, story, submissions } = q.data;
  const reviewed = submissions.filter((s) => s.review).length;
  const avg = submissions.length
    ? submissions.reduce((n, s) => n + s.score.recall, 0) / submissions.length
    : 0;

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        title={a.title}
        lede={tm("title")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                teachingApi
                  .reveal(id, token, !a.revealed)
                  .then(() => {
                    toast.success(a.revealed ? tm("hiddenToast") : tm("revealedToast"));
                    return client.invalidateQueries({ queryKey: ["manage", id] });
                  })
                  .catch(() => {
                    toast.error(tm("actionFailed"));
                  })
                  .finally(() => {
                    setBusy(false);
                  });
              }}
            >
              {a.revealed ? <EyeOff /> : <Eye />}
              {a.revealed ? tm("hide") : tm("reveal")}
            </Button>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="danger">
                  <Trash2 />
                  {tm("delete")}
                </Button>
              </DialogTrigger>
              <DialogContent title={tm("deleteTitle")} description={tm("deleteConfirm")}>
                <div className="flex justify-end gap-2">
                  <DialogClose asChild>
                    <Button variant="secondary">{tc("cancel")}</Button>
                  </DialogClose>
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      teachingApi
                        .remove(id, token)
                        .then(() => {
                          forgetOwned(id);
                          toast(tm("deleted"));
                          router.push("/vyuka");
                        })
                        .catch(() => {
                          toast.error(tm("actionFailed"));
                          setBusy(false);
                        });
                    }}
                  >
                    <Trash2 />
                    {tm("deleteFinal")}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        }
      />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-ink">{tm("submissions")}</h2>
              {submissions.length > 0 && (
                <p className="text-sm text-slate">
                  {tm("summary", { count: submissions.length, reviewed, avg: Math.round(avg * 100) })}
                </p>
              )}
            </div>
            {submissions.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  teachingApi.downloadResults(id, token).catch(() => {
                    toast.error(tm("actionFailed"));
                  });
                }}
              >
                <Download />
                {tm("exportCsv")}
              </Button>
            )}
          </div>
          {submissions.length === 0 ? (
            <div className="mt-4 flex items-center gap-3 rounded-[var(--radius-panel)] border border-dashed border-rule-strong p-6 text-[15px] text-ink-soft">
              <MessageSquare className="size-5 text-slate" aria-hidden />
              {tm("noSubmissions")}
            </div>
          ) : (
            <ul className="mt-4 flex flex-col gap-2">
              {submissions.map((s) => (
                <SubmissionRow key={s.id} id={id} token={token} s={s} story={story} />
              ))}
            </ul>
          )}
        </section>
        <aside className="flex flex-col gap-8">
          <CopyField id="student-link" label={t("studentLink")} value={studentLink(id)} />
          <CopyField id="manage-link" label={t("manageLink")} value={manageLink(id, token)} />
          <section>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-ink">{tm("story")}</h2>
              <Badge tone={a.revealed ? "teal" : "neutral"}>
                {a.revealed ? tm("revealed") : tm("hidden")}
              </Badge>
            </div>
            <ol className="mt-3 flex flex-col gap-3 border-l-2 border-saffron pl-4">
              {story.map((p) => (
                <li key={p.id} className="text-sm">
                  <span className="font-mono text-xs text-saffron-ink">{p.start}</span>
                  <span className="block font-semibold text-ink">{p.title}</span>
                  <span className="block text-ink-soft">{p.description}</span>
                  {(p.entityIds.length > 0 || p.segmentValues.length > 0) && (
                    <span className="mt-1 block text-xs text-slate">
                      {[...p.entityIds, ...p.segmentValues].join(", ")}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
