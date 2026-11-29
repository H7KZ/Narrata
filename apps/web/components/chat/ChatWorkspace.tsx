"use client";

import type { ChatSource } from "../../lib/chat/types";
import { InspectorLayout, SplitLayout, ThreadLayout, type Layout } from "./layouts";
import { useChatSession } from "./useChatSession";

/** One chat session in one of the layouts, without page chrome (the studio adds header and nav). */
export function ChatWorkspace({
  source,
  title,
  layout = "thread",
}: {
  source: ChatSource;
  title: string;
  layout?: Layout;
}) {
  const s = useChatSession(source);
  return (
    <div className="workspace h-full min-h-0">
      <h2 className="sr-only">{title}</h2>
      {layout === "thread" && <ThreadLayout s={s} />}
      {layout === "inspector" && <InspectorLayout s={s} />}
      {layout === "split" && <SplitLayout s={s} />}
    </div>
  );
}
