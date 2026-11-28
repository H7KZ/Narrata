/**
 * Goal loops of the session service + worker (docs/api-orchestrator.md), on a real Postgres with fake
 * domain ports. Each `describe` is one loop: its goal is the assertion, its stop condition the awaited
 * state.
 */
import { afterEach, describe, expect, it } from "vitest";
import { sql } from "kysely";
import { readJson } from "@narrata/agents";
import { BusyError } from "../../src/orchestrator";
import { CTX, harness, type Harness } from "../support/harness";

const PROMPT = { story: "Dodavatel začal dodávat pozdě.", company: "Síť 5 prodejen." };

const open: Harness[] = [];
let schemas: Harness[] = [];
async function setup(opts: Parameters<typeof harness>[0] = {}) {
  const h = await harness(opts);
  open.push(h);
  if (!opts.schema) schemas.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open.splice(0).reverse()) await h.close().catch(() => undefined);
  for (const h of schemas) await h.drop();
  schemas = [];
});

async function drafted(h: Harness) {
  const { sessionId } = await h.orch.create(PROMPT, CTX);
  await h.idle(sessionId);
  return sessionId;
}

async function generated(h: Harness) {
  const id = await drafted(h);
  await h.orch.command(id, { type: "approve" }, CTX);
  await h.idle(id);
  return id;
}

const run = (h: Harness, id: string) => h.rt.sessions.runDir(id);

describe("L1 draft: prompt → timeline awaiting refinement", () => {
  it("runs the cascade until 04_story and pauses", async () => {
    const h = await setup();
    const id = await drafted(h);
    expect((await h.orch.get(id)).status).toBe("awaiting_refinement");
    expect(h.calls.produced).toEqual(["01_company", "02_model", "03_influences", "04_story"]);
    expect(await run(h, id).read("04_story.json")).toBeDefined();
  });

  it("the fake company card names actors, not entity ids", async () => {
    const h = await setup();
    const id = await drafted(h);
    const company = (await h.orch.artifact(id, "01_company")) as { actors: { name: string }[] };
    expect(company.actors.every((a) => !/^[A-Z]+-\d+$/.test(a.name))).toBe(true);
  });

  it("forwards cascade events to the session stream", async () => {
    const h = await setup();
    const id = await drafted(h);
    const steps = (await h.orch.events(id)).flatMap((e) =>
      e.type === "cascade" ? [`${e.event.type}:${"step" in e.event ? e.event.step : ""}`] : [],
    );
    expect(steps).toContain("step.done:04_story");
  });

  it("ends in failed with a readable error event when the cascade throws", async () => {
    const h = await setup({ failAt: "02_model" });
    const id = await drafted(h);
    const s = await h.orch.get(id);
    expect(s.status).toBe("failed");
    const err = (await h.orch.events(id)).find((e) => e.type === "error");
    // an unexpected error is not leaked verbatim to the client
    expect(err && "message" in err ? err.message : "").not.toContain("fake failure");
  });
});

describe("L2 refinement ⟲: edit an artifact → only later steps recompute", () => {
  it("keeps earlier artifacts, recomputes later ones, pauses again", async () => {
    const h = await setup();
    const id = await drafted(h);
    const company = await run(h, id).read("01_company.json");
    const res = await h.orch.command(
      id,
      { type: "edit_artifact", name: "03_influences", value: { edges: [] } },
      CTX,
    );
    expect(res.errors?.length).toBeGreaterThan(0); // invalid 03 (edges.min(1)) is rejected before anything runs

    h.calls.produced.length = 0;
    const story = {
      storyPoints: h.scenario.storyPoints,
      curves: h.scenario.curves,
      expectations: h.scenario.expectations,
    };
    await h.orch.command(id, { type: "edit_artifact", name: "04_story", value: story }, CTX);
    await h.idle(id);
    expect((await h.orch.get(id)).status).toBe("awaiting_refinement");
    expect(await run(h, id).read("01_company.json")).toBe(company);
    expect(h.calls.produced).toEqual([]); // 04 edited by user, nothing after it until approve
  });

  it("an edited 04_story gets the curve's scope as entity on a point added in the editor", async () => {
    const h = await setup();
    const id = await drafted(h);
    const [first, ...rest] = h.scenario.storyPoints;
    if (!first) throw new Error("fixture has story points");
    const { entity: _drop, ...added } = first;
    const story = {
      storyPoints: [added, ...rest],
      curves: h.scenario.curves,
      expectations: h.scenario.expectations,
    };
    const res = await h.orch.command(id, { type: "edit_artifact", name: "04_story", value: story }, CTX);
    expect(res.errors).toBeUndefined();
    await h.idle(id);
    const saved = (await readJson(run(h, id), "04_story.json")) as typeof story;
    const scope = h.scenario.curves.find((c) => c.segments.some((s) => s.storyPointId === first.id))?.scope;
    expect(saved.storyPoints[0]).toMatchObject({ entity: { name: "supplier", ids: scope?.ids } });
  });

  it("rejects an edited 04_story whose story refs cannot compile before any LLM call", async () => {
    const h = await setup();
    const id = await drafted(h);
    const [first, ...rest] = h.scenario.storyPoints;
    if (!first) throw new Error("fixture has story points");
    const story = {
      storyPoints: [{ ...first, entity: { name: "supplier", ids: ["SUP-042"] } }, ...rest],
      curves: h.scenario.curves,
      expectations: h.scenario.expectations,
    };
    const res = await h.orch.command(id, { type: "edit_artifact", name: "04_story", value: story }, CTX);
    expect(res.errors?.map((e) => e.path)).toContain("storyPoints[0].entity.ids[0]");
    expect((await h.orch.get(id)).status).toBe("awaiting_refinement");
  });

  it("an edit of 02_model deletes 03 and 04 and recomputes them", async () => {
    const h = await setup();
    const id = await drafted(h);
    h.calls.produced.length = 0;
    const model = await readJson(run(h, id), "02_model.json");
    await h.orch.command(id, { type: "edit_artifact", name: "02_model", value: model }, CTX);
    await h.idle(id);
    expect(h.calls.produced).toEqual(["03_influences", "04_story"]);
  });
});

describe("L3 generation: approve → dataset dat1 ready", () => {
  it("runs cascade to 05, engine, store, evidence; tables live in Postgres", async () => {
    const h = await setup();
    const id = await generated(h);
    const s = await h.orch.get(id);
    expect(s.status).toBe("ready");
    expect(s.datasets).toEqual([expect.objectContaining({ id: "dat1", parent: null, seed: 42 })]);
    expect(h.calls.noiserSeeds).toEqual([42]);
    expect((await h.orch.events(id)).some((e) => e.type === "dataset.ready" && e.datasetId === "dat1")).toBe(
      true,
    );
    expect(await h.orch.evidence(id, "dat1")).toBeTruthy();
    expect((await h.rt.datasets.tables(id, "dat1")).length).toBeGreaterThan(0);
  });
});

describe("L4 counterfactual ⟲: what-if / direct edit → new dataset + compare", () => {
  it("text question goes through cascade.whatIf, same seed, compared with parent", async () => {
    const h = await setup();
    const id = await generated(h);
    await h.orch.command(id, { type: "what_if", question: "Co kdyby od května?", from: "dat1" }, CTX);
    await h.idle(id);
    expect(h.calls.whatIf).toEqual(["Co kdyby od května?"]);
    expect((await h.orch.get(id)).datasets.at(-1)).toEqual(
      expect.objectContaining({ id: "dat2", parent: "dat1", seed: 42 }),
    );
    expect(await h.orch.compare(id, "dat2", "dat1")).toHaveLength(1);
  });

  it("direct scenario edit skips the LLM", async () => {
    const h = await setup();
    const id = await generated(h);
    await h.orch.command(id, { type: "edit_scenario", from: "dat1", scenario: h.scenario }, CTX);
    await h.idle(id);
    expect(h.calls.whatIf).toEqual([]);
    expect((await h.orch.get(id)).datasets.map((d) => d.id)).toEqual(["dat1", "dat2"]);
  });

  it("an invalid scenario is rejected and no dataset is created", async () => {
    const h = await setup();
    const id = await generated(h);
    const res = await h.orch.command(
      id,
      { type: "edit_scenario", from: "dat1", scenario: { meta: {} } },
      CTX,
    );
    expect(res.errors?.length).toBeGreaterThan(0);
    expect((await h.orch.get(id)).datasets).toHaveLength(1);
    expect((await h.orch.get(id)).status).toBe("ready");
  });
});

describe("L5 detective on demand", () => {
  it("runs only when asked and stores the result", async () => {
    const h = await setup();
    const id = await generated(h);
    expect(h.calls.detective).toBe(0);
    await h.orch.command(id, { type: "detect", datasetId: "dat1" }, CTX);
    await h.idle(id);
    expect(h.calls.detective).toBe(1);
    expect(await h.orch.detective(id, "dat1")).toEqual(expect.objectContaining({ score: expect.anything() }));
  });
});

describe("L6 control: busy, cancel, interrupt, resume", () => {
  it("rejects a second command while a job runs", async () => {
    let release!: () => void;
    const h = await setup({ gate: new Promise((r) => (release = r)) });
    const { sessionId: id } = await h.orch.create(PROMPT, CTX);
    await expect(h.orch.command(id, { type: "approve" }, CTX)).rejects.toThrow(BusyError);
    release();
    await h.idle(id);
  });

  it("cancel during drafting ends in cancelled (no stable state yet)", async () => {
    let release!: () => void;
    const h = await setup({ gate: new Promise((r) => (release = r)) });
    const { sessionId: id } = await h.orch.create(PROMPT, CTX);
    await h.orch.command(id, { type: "cancel" }, CTX);
    release();
    await h.idle(id);
    await expect.poll(async () => (await h.orch.get(id)).status).toBe("cancelled");
  });

  it("a worker that dies mid-job leaves the session interrupted; resume finishes without redoing done steps", async () => {
    // first process: the job hangs forever, and its heartbeat is too slow to matter
    const first = await harness({ gate: new Promise<void>(() => undefined), heartbeatMs: 3_600_000 });
    schemas.push(first);
    const { sessionId: id } = await first.orch.create(PROMPT, CTX);
    await expect.poll(async () => (await first.rt.jobs.active(id))?.state).toBe("running");
    await first.abandon(); // crash
    const second = await setup({ schema: first.schema, staleMs: 1000 });
    await sql`UPDATE jobs SET heartbeat_at = now() - interval '10 minutes'`.execute(second.rt.handle.db);
    await expect.poll(async () => (await second.orch.get(id)).status, { timeout: 5000 }).toBe("interrupted");
    await second.orch.command(id, { type: "resume" }, CTX);
    await second.idle(id);
    expect((await second.orch.get(id)).status).toBe("awaiting_refinement");
  });
});

describe("L6b recovery after a failed or cancelled job", () => {
  it("resume re-runs a failed draft, reusing the artifacts it already wrote", async () => {
    const first = await setup({ failAt: "03_influences" });
    const id = await drafted(first);
    expect((await first.orch.get(id)).status).toBe("failed");
    await first.close();
    open.splice(open.indexOf(first), 1);
    const second = await setup({ schema: first.schema });
    await second.orch.command(id, { type: "resume" }, CTX);
    await second.idle(id);
    expect((await second.orch.get(id)).status).toBe("awaiting_refinement");
    expect(second.calls.produced).toEqual(["03_influences", "04_story"]);
  });

  it("a failed approve can be retried with resume, keeping its settings", async () => {
    const first = await setup({ failAt: "05_scenario" });
    const id = await drafted(first);
    await first.orch.command(id, { type: "approve", settings: { seed: 7 } }, CTX);
    await first.idle(id);
    expect(await first.orch.get(id)).toMatchObject({
      status: "awaiting_refinement",
      error: expect.any(String),
    });
    await first.close();
    open.splice(open.indexOf(first), 1);
    const second = await setup({ schema: first.schema });
    expect((await second.orch.command(id, { type: "resume" }, CTX)).errors).toBeUndefined();
    await second.idle(id);
    expect((await second.orch.get(id)).status).toBe("ready");
    expect((await second.orch.get(id)).datasets[0]?.seed).toBe(7);
    // once it succeeded there is nothing left to retry
    expect((await second.orch.command(id, { type: "resume" }, CTX)).errors?.[0]?.message).toMatch(
      /Není co obnovit/,
    );
  });

  it("every event carries the server time", async () => {
    const h = await setup();
    const before = Date.now();
    const id = await drafted(h);
    for (const e of await h.orch.events(id)) expect(e.at).toBeGreaterThanOrEqual(before);
  });

  it("a finished job leaves nothing to resume", async () => {
    const h = await setup();
    const id = await drafted(h);
    expect((await h.orch.command(id, { type: "resume" }, CTX)).errors?.[0]?.message).toMatch(
      /Není co obnovit/,
    );
  });
});

describe("L3b approve with UI settings", () => {
  it("applies seed, kept hypotheses and noise to the dataset scenario, not to 05_scenario", async () => {
    const h = await setup();
    const id = await drafted(h);
    const keep = h.scenario.expectations.slice(0, 2).map((e) => e.id);
    await h.orch.command(
      id,
      {
        type: "approve",
        settings: { seed: 7, expectations: keep, noise: { missing: 2, duplicates: 1, hourJitter: true } },
      },
      CTX,
    );
    await h.idle(id);
    expect(await h.orch.get(id)).toMatchObject({ status: "ready", datasets: [{ id: "dat1", seed: 7 }] });
    expect(h.calls.noiserSeeds).toEqual([7]);
    const used = await h.orch.scenario(id, "dat1");
    expect(used.expectations.map((e) => e.id)).toEqual(keep);
    expect(used.noise?.hourJitter).toBe(true);
    expect(Object.keys(used.noise?.duplicates ?? {}).length).toBeGreaterThan(0);
    const designed = (await readJson(run(h, id), "05_scenario.json")) as typeof h.scenario;
    expect(designed.meta.seed).toBe(h.scenario.meta.seed);
  });

  it("a hypothesis switched off in the editor does not fail the A5 gate", async () => {
    const h = await setup({ gateFails: ["e2"] });
    const all = h.scenario.expectations.map((e) => e.id);
    expect(all).toContain("e2");
    const failing = await drafted(h);
    await h.orch.command(failing, { type: "approve" }, CTX);
    await h.idle(failing);
    expect((await h.orch.get(failing)).status).toBe("awaiting_refinement");

    const id = await drafted(h);
    const keep = all.filter((x) => x !== "e2");
    await h.orch.command(id, { type: "approve", settings: { expectations: keep } }, CTX);
    await h.idle(id);
    expect((await h.orch.get(id)).status).toBe("ready");
    expect(h.calls.keptExpectations.at(-1)).toEqual(keep);
  });

  it("rejects an approve that switches off every hypothesis before any cascade call", async () => {
    const h = await setup();
    const id = await drafted(h);
    const before = h.calls.produced.length;
    const res = await h.orch.command(id, { type: "approve", settings: { expectations: [] } }, CTX);
    expect(res.errors?.[0]?.path).toBe("settings.expectations");
    expect((await h.orch.get(id)).status).toBe("awaiting_refinement");
    expect(h.calls.produced.length).toBe(before);
  });

  it("applies a user period that contains the story", async () => {
    const h = await setup();
    const id = await drafted(h);
    await h.orch.command(
      id,
      { type: "approve", settings: { period: { start: "2024-06-01", end: "2026-06-30" } } },
      CTX,
    );
    await h.idle(id);
    expect((await h.orch.get(id)).status).toBe("ready");
    expect((await h.orch.scenario(id, "dat1")).meta).toMatchObject({
      start: "2024-06-01",
      end: "2026-06-30",
    });
  });

  it("rejects a period that cuts the story off before any cascade call", async () => {
    const h = await setup();
    const id = await drafted(h);
    const res = await h.orch.command(
      id,
      { type: "approve", settings: { period: { start: "2030-01-01", end: "2030-12-31" } } },
      CTX,
    );
    expect(res.errors?.[0]?.path).toBe("settings.period");
    expect((await h.orch.get(id)).status).toBe("awaiting_refinement");
  });
});

describe("L7 event log", () => {
  it("seq strictly increases and replay after a seq returns exactly the later events", async () => {
    const h = await setup();
    const id = await generated(h);
    const all = await h.orch.events(id);
    const seqs = all.map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    const mid = seqs[Math.floor(seqs.length / 2)] ?? 0;
    expect(await h.orch.events(id, mid)).toEqual(all.filter((e) => e.seq > mid));
  });
});

describe("limits", () => {
  it("a client cannot run more jobs at once than MAX_JOBS_PER_CLIENT", async () => {
    let release!: () => void;
    const h = await setup({ gate: new Promise((r) => (release = r)), env: { MAX_JOBS_PER_CLIENT: "1" } });
    const { sessionId } = await h.orch.create(PROMPT, CTX);
    await expect(h.orch.create(PROMPT, CTX)).rejects.toThrow(/nejvýš 1/);
    // another client is not affected
    const other = await h.orch.create(PROMPT, { ...CTX, clientHash: "other" });
    release();
    await h.idle(sessionId);
    await h.idle(other.sessionId);
  });

  it("job credentials are deleted when the job ends", async () => {
    const h = await setup();
    const id = await drafted(h);
    const left = await h.rt.handle.db.selectFrom("job_secrets").selectAll().execute();
    expect(left).toEqual([]);
    expect((await h.orch.get(id)).status).toBe("awaiting_refinement");
  });
});

describe("entity labels", () => {
  it("names entity ids before any data (02_model, default seed) and per dataset (its seed)", async () => {
    const h = await setup();
    const id = await drafted(h);
    const draft = await h.orch.labels(id);
    expect(draft["SUP-001"]).toEqual(expect.any(String));
    await h.orch.command(id, { type: "approve", settings: { seed: 42 } }, CTX);
    await h.idle(id);
    expect((await h.orch.labels(id, "dat1"))["SUP-001"]).toBe(draft["SUP-001"]);
  });
});
