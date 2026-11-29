import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionEvent } from "@narrata/schema/api";
import { createLiveSource } from "../../lib/chat/liveSource";
import { createPacer, replayDelay, resolveReplay } from "../../lib/chat/replay";
import type { SourceEvent } from "../../lib/chat/types";

class FakeEventSource {
  static last: FakeEventSource | undefined;
  onmessage: ((m: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  push(e: Record<string, unknown>, seq: number) {
    this.onmessage?.({ data: JSON.stringify({ ...e, seq }) } as MessageEvent<string>);
  }
  close() {}
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ev = (e: Record<string, unknown>) => ({ seq: 1, ...e }) as SessionEvent;

describe("pacer", () => {
  it("waits the scheduled time per event; skip ends the wait and stops delaying", async () => {
    vi.useFakeTimers();
    const pacer = createPacer({ delayFor: () => 1000 });
    let done = 0;
    void pacer.before(ev({ type: "status", status: "drafting" })).then(() => done++);
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(1);

    void pacer.before(ev({ type: "status", status: "drafting" })).then(() => done++);
    await vi.advanceTimersByTimeAsync(10);
    pacer.skip();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(2);
    expect(pacer.skipped).toBe(true);
    await pacer.before(ev({ type: "status", status: "drafting" })); // resolves without timers
    expect(done).toBe(2);
  });

  it("a whole recorded run takes a demo-length time, not minutes and not zero", () => {
    const run: Record<string, unknown>[] = [
      { type: "status", status: "drafting" },
      ...["01_company", "02_model", "03_influences", "04_story"].flatMap((step) => [
        { type: "cascade", event: { type: "step.started", step } },
        { type: "cascade", event: { type: "step.done", step, cached: true } },
      ]),
      { type: "status", status: "awaiting_refinement" },
      { type: "status", status: "generating" },
      { type: "dataset.ready", datasetId: "dat1" },
      { type: "status", status: "ready" },
    ];
    const total = run.reduce((ms, e) => ms + replayDelay(ev(e)), 0);
    expect(total).toBeGreaterThan(6_000);
    expect(total).toBeLessThan(20_000);
  });
});

describe("resolveReplay", () => {
  const base = { sessionId: "s1", search: "", env: undefined, reducedMotion: false, storage: null };
  const seen = { getItem: (k: string) => (k === "narrata.replayed.s1" ? "1" : null) };
  it.each([
    ["first visit plays", base, true],
    ["already watched opens instantly", { ...base, storage: seen }, false],
    ["?replay=1 forces it", { ...base, storage: seen, search: "?replay=1" }, true],
    ["?replay=0 turns it off", { ...base, search: "?replay=0" }, false],
    ["the build switch turns it off", { ...base, env: "0" }, false],
    ["reduced motion opens instantly", { ...base, reducedMotion: true }, false],
    ["?replay=1 beats the build switch", { ...base, env: "0", search: "?replay=1" }, true],
  ])("%s", (_name, input, expected) => {
    expect(resolveReplay(input)).toBe(expected);
  });
  it("blocked storage still decides (plays)", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(resolveReplay({ ...base, storage: blocked })).toBe(true);
  });
});

describe("paced gallery replay", () => {
  function start(paced: boolean) {
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ status: "ready", datasets: [] })))),
    );
    const events: SourceEvent[] = [];
    const pace = paced ? createPacer({ delayFor: () => 1000 }) : undefined;
    const source = createLiveSource("11111111-1111-1111-1111-111111111111", {
      demo: true,
      ...(pace && { pace }),
    });
    const stop = source.start((e) => events.push(e));
    const es = FakeEventSource.last;
    if (!es) throw new Error("no EventSource");
    return { source, es, events, stop };
  }
  const busySteps = (events: SourceEvent[]) =>
    events.filter((e): e is Extract<SourceEvent, { type: "busy" }> => e.type === "busy").map((e) => e.step);

  it("shows the recorded steps one after another, and Zobrazit vše shows the rest at once", async () => {
    vi.useFakeTimers();
    const { source, es, events, stop } = start(true);
    expect(typeof source.skip).toBe("function");
    es.push({ type: "status", status: "drafting" }, 1);
    es.push({ type: "cascade", event: { type: "step.started", step: "01_company" } }, 2);
    es.push({ type: "cascade", event: { type: "step.started", step: "02_model" } }, 3);
    await vi.advanceTimersByTimeAsync(10);
    expect(busySteps(events)).toHaveLength(0); // nothing yet: the first event waits its turn
    await vi.advanceTimersByTimeAsync(1000);
    expect(busySteps(events)).toHaveLength(1);
    source.skip?.();
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => {
      expect(busySteps(events).length).toBeGreaterThanOrEqual(3);
    });
    stop();
  });

  it("without a pacer the history appears at once (no skip offered)", async () => {
    const { source, es, events, stop } = start(false);
    expect(source.skip).toBeUndefined();
    es.push({ type: "status", status: "drafting" }, 1);
    es.push({ type: "cascade", event: { type: "step.started", step: "01_company" } }, 2);
    await vi.waitFor(() => {
      expect(busySteps(events).length).toBeGreaterThanOrEqual(2);
    });
    stop();
  });

  it("keeps the detective's answer back until asked", async () => {
    const { es, events, stop } = start(false);
    es.push({ type: "detective.done", datasetId: "dat1" }, 1);
    await new Promise((r) => setTimeout(r, 30));
    const created = events.flatMap((e) =>
      e.type === "a2ui" && "createSurface" in e.message ? [e.message.createSurface.surfaceId] : [],
    );
    expect(created.some((id) => id.startsWith("detective"))).toBe(false);
    stop();
  });
});
