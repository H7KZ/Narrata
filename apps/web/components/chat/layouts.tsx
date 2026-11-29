"use client";

import { LayoutPanelLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { A2uiSurface } from "../a2ui/Surface";
import { Composer } from "./Composer";
import { Thinking } from "./Thinking";
import type { ChatSession } from "./useChatSession";

/** Splits `**bold**` like the A2UI Text component; chat text is plain otherwise. */
export function Bubble({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <p key={i}>
          {line
            .split(/(\*\*[^*]+\*\*)/g)
            .map((part, j) =>
              part.startsWith("**") && part.endsWith("**") ? (
                <strong key={j}>{part.slice(2, -2)}</strong>
              ) : (
                part
              ),
            )}
        </p>
      ))}
    </>
  );
}

/**
 * Follows new content only while the reader is at the bottom (like a terminal); editing a chart or
 * scrolling up never yanks the view.
 */
function useAutoScroll(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
    };
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight; // scroll-behavior: smooth in CSS
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

/** Messages and chat-placed surfaces; canvas surfaces live in the canvas tabs instead. */
function ThreadItems({ s }: { s: ChatSession }) {
  const t = useTranslations("chat");
  return (
    <>
      {s.items.map((item) => {
        if (item.role !== "surface")
          return (
            <div key={item.id} className={`msg ${item.role}`}>
              <Bubble text={item.text} />
            </div>
          );
        if (s.state.surfaces[item.surfaceId]?.meta.placement === "canvas") return null;
        return (
          <div key={item.id} className="msg surface">
            <A2uiSurface store={s.store} surfaceId={item.surfaceId} onAction={s.onAction} />
          </div>
        );
      })}
      {s.busy && <Thinking step={s.busy} onCancel={s.cancel} onSkip={s.skip} />}
      {!s.busy && s.suggestions.length > 0 && (
        <div className="suggest" aria-label={t("suggestions")}>
          <span>{t("tryAsking")}</span>
          {s.suggestions.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                s.send(q);
              }}
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Chat column + canvas tabs; on narrow screens a toggle shows one of them at a time. */
export function SplitLayout({ s }: { s: ChatSession }) {
  const t = useTranslations("chat");
  const [view, setView] = useState<"chat" | "canvas">("chat");
  const scroll = useAutoScroll([s.items.length, s.busy]);
  const onAction: ChatSession["onAction"] = (a) => {
    if (a.name === "open_canvas") setView("canvas");
    s.onAction(a);
  };
  const s2 = { ...s, onAction };
  return (
    <div className={`split-layout show-${view}`}>
      <div className="view-toggle" role="group" aria-label={t("view")}>
        {(["chat", "canvas"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => {
              setView(v);
            }}
          >
            {v === "chat" ? t("chat") : t("canvasCount", { count: s.canvasIds.length })}
          </button>
        ))}
      </div>
      <section className="chat-col" aria-label={t("conversation")}>
        <div className="thread" ref={scroll} aria-live="polite">
          <ThreadItems s={s2} />
        </div>
        <Composer disabled={s.busy !== null} onSend={s.send} />
      </section>
      <section className="canvas" aria-label={t("canvas")}>
        {s.canvasIds.length > 0 && (
          <div className="canvas-tabs" role="tablist" aria-label={t("outputs")}>
            {s.canvasIds.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={id === s.focused}
                className={cn(id === s.focused && "is-active")}
                onClick={() => {
                  s.setFocus(id);
                }}
              >
                {s.state.surfaces[id]?.meta.title ?? id}
              </button>
            ))}
          </div>
        )}
        <div className="canvas-body">
          {s.focused ? (
            <A2uiSurface key={s.focused} store={s.store} surfaceId={s.focused} onAction={onAction} />
          ) : (
            <div className="canvas-empty">
              <LayoutPanelLeft aria-hidden className="size-9 text-rule-strong" strokeWidth={1.5} />
              <p>{t("emptyTitle")}</p>
              <small>{t("emptyBody")}</small>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
