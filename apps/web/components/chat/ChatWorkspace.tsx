"use client";

import type { ChatSource } from "../../lib/chat/types";
import { SplitLayout } from "./layouts";
import { useChatSession } from "./useChatSession";

/** One chat session (chat column + canvas), without page chrome: the studio adds the header. */
export function ChatWorkspace({ source, title }: { source: ChatSource; title: string }) {
  const s = useChatSession(source);
  return (
    <div className="workspace h-full min-h-0">
      <h2 className="sr-only">{title}</h2>
      <SplitLayout s={s} />
    </div>
  );
}
