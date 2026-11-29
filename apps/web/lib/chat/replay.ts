/**
 * Gallery replay: a read-only session's recorded history arrives all at once, which makes a demo
 * look like a static page. The pacer spaces the events out on a fixed, short schedule (agents
 * drafting, the generation steps, datasets landing) so the demo plays like a live run, only faster.
 * It never invents events and never changes their order; `skip()` shows the rest at once.
 */
import type { SessionEvent } from "@narrata/schema/api";

export interface Pacer {
  /** Resolves when `e` may be shown. */
  before(e: SessionEvent): Promise<void>;
  /** Show everything now (the current wait ends, later events are not delayed). */
  skip(): void;
  readonly skipped: boolean;
  /** Called on every change of `skipped` / the end of a wait (the UI hides its skip button). */
  onChange?: () => void;
}

/** Milliseconds to wait before an event, so the whole replay takes ~10–20 s. */
export function replayDelay(e: SessionEvent): number {
  switch (e.type) {
    case "status":
      if (e.status === "awaiting_refinement") return 900; // the story draft "lands"
      if (e.status === "generating") return 1100;
      if (e.status === "detecting") return 700;
      return 300;
    case "cascade":
      if (e.event.type === "step.started") return 650;
      if (e.event.type === "step.done") return 350;
      return 250;
    case "dataset.ready":
      return 1800; // the engine and the evidence checks
    case "detective.done":
      return 900;
    default:
      return 150;
  }
}

type Sleep = (ms: number, signal: { cancelled: boolean; wake?: () => void }) => Promise<void>;

const timerSleep: Sleep = (ms, signal) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.wake = () => {
      clearTimeout(t);
      resolve();
    };
  });

export function createPacer(opts: { delayFor?: (e: SessionEvent) => number; sleep?: Sleep } = {}): Pacer {
  const delayFor = opts.delayFor ?? replayDelay;
  const sleep = opts.sleep ?? timerSleep;
  let skipped = false;
  let current: { cancelled: boolean; wake?: () => void } | null = null;
  const pacer: Pacer = {
    get skipped() {
      return skipped;
    },
    async before(e) {
      if (skipped) return;
      const signal: { cancelled: boolean; wake?: () => void } = { cancelled: false };
      current = signal;
      await sleep(delayFor(e), signal);
      current = null;
    },
    skip() {
      skipped = true;
      current?.wake?.();
      pacer.onChange?.();
    },
  };
  return pacer;
}

const SEEN = "narrata.replayed.";

/**
 * Whether a gallery session should play paced: `?replay=1|0` wins (deep links, tests), then a build
 * switch (`NEXT_PUBLIC_REPLAY=0` in e2e), then reduced motion, then "already watched in this browser".
 */
export function resolveReplay(input: {
  sessionId: string;
  search: string;
  env: string | undefined;
  reducedMotion: boolean;
  storage: Pick<Storage, "getItem"> | null;
}): boolean {
  const q = new URLSearchParams(input.search).get("replay");
  if (q === "1") return true;
  if (q === "0") return false;
  if (input.env === "0") return false;
  if (input.reducedMotion) return false;
  try {
    return (input.storage?.getItem(SEEN + input.sessionId) ?? null) === null;
  } catch {
    return true;
  }
}

export function markReplayed(sessionId: string): void {
  try {
    window.localStorage.setItem(SEEN + sessionId, "1");
  } catch {
    // storage blocked: the replay simply plays again next time
  }
}
