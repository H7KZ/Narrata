/**
 * Curated gallery: hand-written cases (scenarios/demo/<id>.json + scenarios/<id>.json) become
 * read-only sessions with their artifacts, a generated dataset per answered what-if and a scored
 * detective report. No LLM is involved, so a fresh deployment shows real, explorable datasets before
 * anyone enters a key. Idempotent: a case is reseeded only when its files change.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeJson } from "@narrata/agents";
import { compileScenario } from "@narrata/engine";
import { DetectiveResult, type GalleryMeta } from "@narrata/schema/api";
import { DemoCase } from "@narrata/schema/demo";
import type { Scenario } from "@narrata/schema/scenario";
import { createDataset, type JobDeps } from "./worker/jobs";

function compiled(raw: unknown, what: string): Scenario {
  const res = compileScenario(raw);
  if (!res.ok) throw new Error(`${what} does not compile: ${JSON.stringify(res.errors.slice(0, 3))}`);
  return res.scenario;
}

export async function seedGallery(
  deps: JobDeps,
  scenariosDir: string,
  log: (m: string) => void = () => undefined,
): Promise<string[]> {
  const demoDir = join(scenariosDir, "demo");
  if (!existsSync(demoDir)) return [];
  // a case counts as seeded only when it finished (a restart mid-seed leaves it incomplete)
  const existing = new Map(
    (await deps.sessions.gallery()).map((g) => [g.slug, g.status === "ready" ? g.meta?.hash : "incomplete"]),
  );
  const seeded: string[] = [];
  for (const file of readdirSync(demoDir)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const caseText = readFileSync(join(demoDir, file), "utf8");
    const c = DemoCase.parse(JSON.parse(caseText));
    const scenarioText = readFileSync(join(scenariosDir, c.scenario), "utf8");
    const hash = createHash("sha256").update(caseText).update(scenarioText).digest("hex").slice(0, 16);
    if (existing.get(c.id) === hash) continue;
    if (existing.has(c.id)) await deps.sessions.deleteGallery(c.id);
    await seedCase(deps, c, compiled(JSON.parse(scenarioText), c.scenario), {
      title: c.title,
      summary: c.summary,
      tags: c.tags,
      hash,
    });
    seeded.push(c.id);
    log(`gallery: seeded ${c.id}`);
  }
  return seeded;
}

async function seedCase(deps: JobDeps, c: DemoCase, scenario: Scenario, meta: GalleryMeta): Promise<void> {
  const { sessions, ports, files } = deps;
  const id = randomUUID();
  await sessions.create({
    id,
    status: "generating",
    input: c.input,
    clientHash: "gallery",
    ttlDays: 36_500,
    gallerySlug: c.id,
    galleryMeta: meta,
  });
  const dir = sessions.runDir(id);
  await writeJson(dir, "00_input.json", c.input);
  await writeJson(dir, "01_company.json", c.company);
  await writeJson(dir, "02_model.json", {
    entities: scenario.entities,
    flows: scenario.flows,
    processes: scenario.processes,
  });
  await writeJson(dir, "03_influences.json", c.influences);
  await writeJson(dir, "04_story.json", {
    storyPoints: scenario.storyPoints,
    curves: scenario.curves,
    expectations: scenario.expectations,
  });
  await writeJson(dir, "05_scenario.json", scenario);

  const signal = new AbortController().signal;
  const seed = scenario.meta.seed;
  await createDataset(deps, id, scenario, { parent: null, origin: "approve" }, seed, signal);
  // each answered what-if: the same scenario with its curves replaced, same seed, compared with dat1
  for (const w of c.whatIfs) {
    const byId = new Map(w.curves.map((cv) => [cv.id, cv]));
    const next = compiled(
      { ...scenario, curves: scenario.curves.map((cv) => byId.get(cv.id) ?? cv) },
      `${c.id} what-if "${w.question}"`,
    );
    await createDataset(
      deps,
      id,
      next,
      { parent: "dat1", origin: "what_if", question: w.question },
      seed,
      signal,
    );
  }
  for (const [datasetId, report] of Object.entries(c.detective)) {
    if (!(await sessions.get(id)).datasets.some((d) => d.id === datasetId)) continue;
    const db = join(await files.dir(id, datasetId), "db.duckdb");
    await deps.datasets.setDetective(
      id,
      datasetId,
      DetectiveResult.parse(await ports.dataer.score(db, report)),
    );
  }
  await sessions.update(id, { status: "ready" });
}
