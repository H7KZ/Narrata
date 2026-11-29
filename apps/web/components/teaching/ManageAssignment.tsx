"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { forgetOwned, loadOwned, saveOwned, studentLink, teachingApi } from "../../lib/teaching";
import { PageHeader } from "../shell/AppShell";
import { Button } from "../ui/button";
import { Badge } from "../ui/primitives";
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

export function ManageAssignment({ id }: { id: string }) {
  const t = useTranslations("teaching");
  const tm = useTranslations("teaching.manage");
  const format = useFormatter();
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
  });
  if (token === null || q.isError) return <p className="text-base text-ink">{tm("forbidden")}</p>;
  if (!q.data) return null;
  const { assignment: a, story, submissions } = q.data;
  const avg = submissions.length
    ? submissions.reduce((n, s) => n + s.score.recall, 0) / submissions.length
    : null;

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
                void teachingApi
                  .reveal(id, token, !a.revealed)
                  .then(() => client.invalidateQueries({ queryKey: ["manage", id] }))
                  .finally(() => {
                    setBusy(false);
                  });
              }}
            >
              {a.revealed ? <EyeOff /> : <Eye />}
              {a.revealed ? tm("hide") : tm("reveal")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                if (!window.confirm(tm("deleteConfirm"))) return;
                void teachingApi.remove(id, token).then(() => {
                  forgetOwned(id);
                  toast(tm("deleted"));
                  router.push("/vyuka");
                });
              }}
            >
              <Trash2 />
              {tm("delete")}
            </Button>
          </div>
        }
      />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-xl font-semibold text-ink">{tm("submissions")}</h2>
            {avg !== null && (
              <span className="text-sm text-slate">
                {tm("average")}: <strong className="text-ink">{Math.round(avg * 100)} %</strong>
              </span>
            )}
          </div>
          {submissions.length === 0 ? (
            <p className="mt-4 text-sm text-slate">{tm("noSubmissions")}</p>
          ) : (
            <table className="mt-4 w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-slate">
                  <th className="border-b border-rule py-2 pr-3 font-medium">{tm("name")}</th>
                  <th className="border-b border-rule py-2 pr-3 font-medium">{tm("when")}</th>
                  <th className="border-b border-rule whitespace-nowrap py-2 pl-3 text-right font-medium">
                    {tm("recall")}
                  </th>
                  <th className="border-b border-rule whitespace-nowrap py-2 pl-3 text-right font-medium">
                    {tm("precision")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="border-b border-rule py-2.5 pr-3">
                      <span className="font-medium text-ink">{s.name}</span>
                      <ul className="mt-1 text-xs text-ink-soft">
                        {s.findings.map((f, i) => (
                          <li key={i}>
                            {f.start}: {f.claim}
                            {f.entities.length ? ` (${f.entities.join(", ")})` : ""}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="border-b border-rule py-2.5 pr-3 text-slate">
                      {format.dateTime(new Date(s.createdAt), { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td className="border-b border-rule whitespace-nowrap py-2.5 pl-3 text-right font-mono">
                      {Math.round(s.score.recall * 100)} %
                    </td>
                    <td className="border-b border-rule whitespace-nowrap py-2.5 pl-3 text-right font-mono">
                      {Math.round(s.score.precision * 100)} %
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <aside className="flex flex-col gap-8">
          <CopyField id="student-link" label={t("studentLink")} value={studentLink(id)} />
          <section>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-ink">{tm("story")}</h2>
              <Badge tone={a.revealed ? "teal" : "neutral"}>
                {a.revealed ? tm("revealed") : tm("hidden")}
              </Badge>
            </div>
            <ol className="mt-3 flex flex-col gap-3 border-l-2 border-saffron pl-4">
              {story.map((p) => (
                <li key={`${p.start}-${p.title}`} className="text-sm">
                  <span className="font-mono text-xs text-saffron-ink">{p.start}</span>
                  <span className="block font-medium text-ink">{p.title}</span>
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
