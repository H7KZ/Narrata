import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stopEngineWorker } from "@narrata/engine";
import { seedGallery } from "../../src/gallery";
import { realPorts } from "../../src/adapters";
import { CTX, harness, type Harness } from "../support/harness";

const noLlm = () => {
  throw new Error("the gallery never calls an LLM");
};

let h: Harness;
beforeAll(async () => {
  h = await harness({ worker: false, ports: realPorts(noLlm) });
});
afterAll(async () => {
  await stopEngineWorker();
  await h.close();
  await h.drop();
});

describe("gallery seed (real engine, no LLM)", { timeout: 180_000 }, () => {
  it("seeds every case with datasets, what-ifs and a scored detective report; reseeding is a no-op", async () => {
    const seeded = await seedGallery(h.rt, h.cfg.scenariosDir);
    expect(seeded.length).toBeGreaterThanOrEqual(3);
    const items = await h.orch.gallery();
    expect(items.map((i) => i.slug).sort()).toEqual([...seeded].sort());
    const first = items[0];
    if (!first) throw new Error("no gallery items");
    expect(first.title.length).toBeGreaterThan(0);
    const s = await h.orch.get(first.sessionId);
    expect(s).toMatchObject({ status: "ready", gallery: first.slug });
    expect(s.datasets.length).toBeGreaterThanOrEqual(2);
    const ev = await h.orch.evidence(first.sessionId, "dat1");
    expect(ev.expectations.every((e) => e.pass)).toBe(true);
    const det = await h.orch.detective(first.sessionId, "dat1");
    expect(det?.score.recall).toBeGreaterThan(0);
    expect((await h.orch.tables(first.sessionId, "dat1")).length).toBeGreaterThan(1);
    expect(await seedGallery(h.rt, h.cfg.scenariosDir)).toEqual([]);
  });

  it("gallery sessions are read-only", async () => {
    const [item] = await h.orch.gallery();
    if (!item) throw new Error("no gallery items");
    await expect(h.orch.command(item.sessionId, { type: "detect", datasetId: "dat1" }, CTX)).rejects.toThrow(
      /galerie/,
    );
  });
});
