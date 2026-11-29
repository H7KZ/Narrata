"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { A2uiAction } from "../../lib/a2ui/protocol";
import { createSurfaceStore } from "../../lib/a2ui/store";
import type { ChatItem, ChatSource, SourceEvent } from "../../lib/chat/types";
import { useStoreState } from "../a2ui/Surface";

type Log = { run: number; items: ChatItem[] };

/**
 * Everything a chat layout needs, independent of how it is laid out: the surface store, the thread
 * (bubbles + every surface in arrival order), busy step and quick replies.
 */
export function useChatSession(source: ChatSource) {
  const store = useMemo(() => createSurfaceStore(), []);
  const state = useStoreState(store);
  // `run` tags entries with the effect run that produced them: StrictMode starts the source twice in dev
  const [log, setLog] = useState<Log>({ run: 0, items: [] });
  const t = useTranslations("chat");
  const [busy, setBusy] = useState<string | null>(() => t("connecting"));
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const seq = useRef(0);
  const runs = useRef(0);

  useEffect(() => {
    const run = ++runs.current;
    const update = (patch: (l: Log) => Partial<Log>) => {
      setLog((l) => {
        const base = l.run === run ? l : { run, items: [] };
        return { ...base, ...patch(base) };
      });
    };
    const onEvent = (e: SourceEvent) => {
      const n = ++seq.current;
      const id = `i${String(n)}`;
      if (e.type === "say") update((l) => ({ items: [...l.items, { id, role: e.role, text: e.text }] }));
      else if (e.type === "busy") setBusy(e.step);
      else if (e.type === "suggest") setSuggestions(e.items);
      else {
        const error = store.apply(e.message);
        if (error) console.warn("A2UI", error);
        const created = "createSurface" in e.message && !error ? e.message.createSurface : null;
        if (created)
          update((l) => ({
            items: [...l.items, { id, role: "surface" as const, surfaceId: created.surfaceId }],
          }));
        if (created?.metadata?.placement === "canvas") setFocus(created.surfaceId);
      }
    };
    store.reset(); // external store, not React state: a clean slate for this run
    return source.start(onEvent);
  }, [source, store]);

  const onAction = useCallback(
    (action: A2uiAction) => {
      if (action.name === "open_canvas" && typeof action.context.surfaceId === "string")
        setFocus(action.context.surfaceId);
      source.send({ kind: "action", action });
    },
    [source],
  );

  const send = useCallback(
    (text: string) => {
      source.send({ kind: "text", text });
    },
    [source],
  );

  const canvasIds = state.order.filter((id) => state.surfaces[id]?.meta.placement === "canvas");
  const focused = focus && state.surfaces[focus] ? focus : (canvasIds.at(-1) ?? null);

  // only a live session can be cancelled (the API aborts the job and returns to the last stable state)
  const cancel = useMemo(() => (source.cancel ? () => source.cancel?.() : undefined), [source]);
  const [skipped, setSkipped] = useState(false);
  const skip = useMemo(
    () =>
      source.skip
        ? () => {
            source.skip?.();
            setSkipped(true);
          }
        : undefined,
    [source],
  );

  return {
    cancel,
    /** a paced replay that can still be skipped */
    skip: skipped ? undefined : skip,
    store,
    state,
    items: log.items,
    busy,
    suggestions,
    canvasIds,
    focused,
    setFocus,
    onAction,
    send,
  };
}

export type ChatSession = ReturnType<typeof useChatSession>;
