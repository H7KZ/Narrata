"use client";

import { FileText, KeyRound, Paperclip, Play, X } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { createSession, type CreateResult } from "../../lib/api";
import { useLlmSettings } from "../../lib/llmSettings";
import {
  ACCEPTED_FILES,
  EXAMPLES,
  findMissing,
  isAccepted,
  toSessionInput,
  type PromptError,
} from "../../lib/prompt";
import { Button } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";

export type Send = (input: { company: string; story: string }) => Promise<CreateResult>;
export type SessionInfo = { sessionId: string; company: string; story: string };

const formatBytes = (n: number) => (n < 1024 ? `${String(n)} B` : `${(n / 1024).toFixed(0)} kB`);

/** Company + story (+ text files) → a new session. Examples run without a key (recorded). */
export function StoryForm({
  send = createSession,
  onSent,
}: {
  send?: Send;
  onSent?: (info: SessionInfo) => void;
}) {
  const t = useTranslations("studio");
  const tc = useTranslations("common");
  const llm = useLlmSettings();
  const [company, setCompany] = useState("");
  const [story, setStory] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<PromptError | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false); // state updates too late to stop a double submit
  const companyRef = useRef<HTMLInputElement>(null);
  const storyRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function showError(next: PromptError) {
    setError(next);
    (next.field === "company" ? companyRef : storyRef).current?.focus();
  }

  function addFiles(list: FileList | null) {
    const all = Array.from(list ?? []);
    const rejected = all.filter((f) => !isAccepted(f)).map((f) => f.name);
    setError(null);
    setFiles((current) => [...current, ...all.filter(isAccepted)]);
    if (rejected.length)
      setError({
        field: "story",
        invalid: false,
        message: t("fileRejected", { names: rejected.join(", ") }),
      });
  }

  async function submit(event?: SyntheticEvent) {
    event?.preventDefault();
    if (busy.current) return;
    const missing = findMissing(company, story, files.length);
    if (missing) {
      showError(missing);
      return;
    }
    busy.current = true;
    setSending(true);
    setError(null);
    try {
      const input = await toSessionInput(company, story, files);
      const result = await send(input);
      if (result.ok) onSent?.({ sessionId: result.sessionId, ...input });
      else
        showError({
          field: result.field ?? "story",
          message: result.reason ? tc(result.reason, { status: result.status ?? 0 }) : result.message,
          invalid: Boolean(result.field),
        });
    } catch {
      showError({ field: "story", message: t("fileUnreadable"), invalid: false });
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  function onStoryKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submit();
    }
  }

  const errorFor = (field: PromptError["field"]) => (error?.field === field ? error.message : undefined);

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5" noValidate>
      <Field id="company" label={t("company")} hint={t("companyHint")} error={errorFor("company")}>
        <Input
          id="company"
          ref={companyRef}
          value={company}
          maxLength={1000}
          placeholder={t("companyPlaceholder")}
          aria-invalid={error?.field === "company" && error.invalid}
          aria-describedby={error?.field === "company" ? "company-error" : "company-hint"}
          onChange={(e) => {
            setCompany(e.target.value);
            setError(null);
          }}
        />
      </Field>
      <Field id="story" label={t("story")} hint={t("storyHint")} error={errorFor("story")}>
        <Textarea
          id="story"
          ref={storyRef}
          rows={6}
          value={story}
          maxLength={4000}
          placeholder={t("storyPlaceholder")}
          aria-invalid={error?.field === "story" && error.invalid}
          aria-describedby={error?.field === "story" ? "story-error" : "story-hint"}
          onKeyDown={onStoryKey}
          onChange={(e) => {
            setStory(e.target.value);
            setError(null);
          }}
        />
      </Field>

      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t("files")}>
          {files.map((f, i) => (
            <li
              key={`${f.name}-${String(i)}`}
              className="inline-flex items-center gap-2 rounded-[var(--radius-control)] border border-rule bg-surface px-2 py-1 text-xs text-ink-soft"
            >
              <FileText className="size-3.5 text-slate" />
              {f.name} <span className="text-slate">{formatBytes(f.size)}</span>
              <button
                type="button"
                aria-label={t("removeFile", { name: f.name })}
                className="-m-1 inline-grid size-6 place-items-center rounded-[var(--radius-control)] text-slate transition-colors hover:bg-danger-wash hover:text-danger"
                onClick={() => {
                  setFiles((all) => all.filter((_, j) => j !== i));
                }}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={sending}>
          <Play />
          {sending ? t("sending") : t("submit")}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED_FILES}
          multiple
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <Button variant="ghost" onClick={() => fileRef.current?.click()}>
          <Paperclip />
          {t("attach")}
        </Button>
        <span className="text-sm text-slate">{t("shortcut")}</span>
      </div>

      <div className="rounded-[var(--radius-panel)] border border-rule bg-surface-2 p-4">
        <p className="flex flex-wrap items-center gap-x-1.5 text-[15px] text-ink">
          {!llm && <KeyRound className="size-4 text-slate" aria-hidden />}
          {llm ? t("withKey") : t("noKey")}{" "}
          {!llm && (
            <Link href="/nastaveni" className="font-medium text-teal underline-offset-4 hover:underline">
              {t("addKey")}
            </Link>
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              className="rounded-full border border-rule-strong bg-surface px-3.5 py-1.5 text-sm text-ink transition-colors hover:border-teal hover:text-teal-strong"
              onClick={() => {
                const before = { company, story };
                setCompany(ex.company);
                setStory(ex.story);
                setError(null);
                storyRef.current?.focus();
                // typed text is never lost to an example: one click brings it back
                if (before.company.trim() || before.story.trim())
                  toast(t("exampleReplaced"), {
                    action: {
                      label: t("undo"),
                      onClick: () => {
                        setCompany(before.company);
                        setStory(before.story);
                      },
                    },
                  });
              }}
            >
              {t("example", { label: ex.label })}
            </button>
          ))}
        </div>
      </div>
    </form>
  );
}
