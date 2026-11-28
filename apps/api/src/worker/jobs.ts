/**
 * What one job does (worker side). Same steps as the hackathon orchestrator, but artifacts live in
 * Postgres (`RunDir`), generated tables are packed to Parquet and stored, and DuckDB files exist only
 * in a temp folder for the duration of the step that needs them.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readJson } from "@narrata/agents";
import { compileScenario } from "@narrata/engine";
import type { CascadeEvent } from "@narrata/schema/artifacts";
import { DatasetEvidence, DetectiveResult, type DatasetInfo, type SessionStatus } from "@narrata/schema/api";
import { MetricDiff } from "@narrata/schema/evidence";
import type { Scenario } from "@narrata/schema/scenario";
import type { JobLlm } from "../credentials";
import type { Ports } from "../ports";
import { applySettings } from "../settings";
import type { DatasetFiles } from "../store/datasetFiles";
import type { DatasetRepo } from "../store/datasets";
import type { JobSpec } from "../store/jobs";
import type { SessionRepo } from "../store/sessions";

export interface JobDeps {
  ports: Ports;
  sessions: SessionRepo;
  datasets: DatasetRepo;
  files: DatasetFiles;
}

function compiled(raw: unknown): Scenario {
  const res = compileScenario(raw);
  if (!res.ok) throw Object.assign(new Error("Scénář neprošel kompilací."), { errors: res.errors });
  return res.scenario;
}

async function withTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "narrata-job-"));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Generates, stores and evaluates one dataset; returns its info (already appended to the session). */
export async function createDataset(
  deps: JobDeps,
  id: string,
  scenario: Scenario,
  info: Omit<DatasetInfo, "id" | "seed">,
  seed: number,
  signal: AbortSignal,
): Promise<DatasetInfo> {
  const { ports, sessions, datasets, files } = deps;
  const datasetId = `dat${String((await sessions.get(id)).datasets.length + 1)}`;
  const run = await ports.noiser.run(scenario, seed);
  signal.throwIfAborted();
  const { evidence, tables } = await withTemp(async (tmp) => {
    const db = join(tmp, "db.duckdb");
    await ports.dataer.store(run, db);
    const ev = DatasetEvidence.parse(await ports.dataer.evidence(db, scenario.expectations));
    return { evidence: ev, tables: await ports.dataer.pack(db) };
  });
  signal.throwIfAborted();
  await datasets.insert({ sessionId: id, id: datasetId, scenario, evidence, tables });
  const dataset: DatasetInfo = { id: datasetId, seed, ...info };
  if (dataset.parent) {
    const [parentDir, childDir] = await Promise.all([
      files.dir(id, dataset.parent),
      files.dir(id, datasetId),
    ]);
    const diff = MetricDiff.array().parse(
      await ports.dataer.compare(join(parentDir, "db.duckdb"), join(childDir, "db.duckdb")),
    );
    await datasets.setCompare(id, datasetId, dataset.parent, diff);
  }
  await sessions.update(id, { datasets: [...(await sessions.get(id)).datasets, dataset] });
  await sessions.emit(id, { type: "dataset.ready", datasetId });
  return dataset;
}

async function parentOf(deps: JobDeps, id: string, datasetId: string) {
  const info = (await deps.sessions.get(id)).datasets.find((d) => d.id === datasetId);
  if (!info) throw new Error(`Dataset "${datasetId}" neexistuje.`);
  return { info, scenario: compiled(await deps.datasets.scenario(id, datasetId)) };
}

/** Runs a job to completion and returns the session status it ends in. */
export async function runJob(
  deps: JobDeps,
  id: string,
  job: JobSpec,
  llm: JobLlm,
  signal: AbortSignal,
): Promise<SessionStatus> {
  const { ports, sessions } = deps;
  // events are written in order; a failed write must not be lost silently, so they are chained
  // a failed write is kept and re-thrown at the next flush (never an unhandled rejection)
  let chain = Promise.resolve();
  let failed: unknown;
  const onEvent = (event: CascadeEvent) => {
    chain = chain
      .then(() => sessions.emit(id, { type: "cascade", event }))
      .then(
        () => undefined,
        (err: unknown) => {
          failed ??= err;
        },
      );
  };
  const flush = async () => {
    await chain;
    if (failed !== undefined)
      throw failed instanceof Error ? failed : new Error("Writing a job event failed.", { cause: failed });
  };
  const cmd = job.command;
  const input = (await sessions.get(id)).input;
  const dir = sessions.runDir(id);
  try {
    switch (job.kind) {
      case "draft": {
        await ports.cascade.run(input, { dir, runId: id, until: "04_story", onEvent, signal, llm });
        return "awaiting_refinement";
      }
      case "approve": {
        const settings = cmd?.type === "approve" ? cmd.settings : undefined;
        await ports.cascade.run(input, {
          dir,
          runId: id,
          until: "05_scenario",
          onEvent,
          signal,
          llm,
          // only the kept hypotheses gate A5
          ...(settings?.expectations && { expectations: settings.expectations }),
        });
        await flush();
        // UI settings (seed, scale, noise, which hypotheses) apply on top of the cascade output
        const designed = compiled(await readJson(dir, "05_scenario.json"));
        const scenario = compiled(applySettings(designed, settings));
        signal.throwIfAborted();
        await createDataset(
          deps,
          id,
          scenario,
          { parent: null, origin: "approve" },
          scenario.meta.seed,
          signal,
        );
        return "ready";
      }
      case "what_if": {
        if (cmd?.type !== "what_if") throw new Error("invalid job");
        const parent = await parentOf(deps, id, cmd.from);
        const next = compiled(
          await ports.cascade.whatIf(cmd.question, parent.scenario, { onEvent, signal, llm }),
        );
        await flush();
        signal.throwIfAborted();
        await createDataset(
          deps,
          id,
          next,
          { parent: cmd.from, origin: "what_if", question: cmd.question },
          parent.info.seed,
          signal,
        );
        return "ready";
      }
      case "edit_scenario": {
        if (cmd?.type !== "edit_scenario") throw new Error("invalid job");
        const parent = await parentOf(deps, id, cmd.from);
        await createDataset(
          deps,
          id,
          compiled(cmd.scenario),
          { parent: cmd.from, origin: "edit_scenario" },
          parent.info.seed,
          signal,
        );
        return "ready";
      }
      case "detect": {
        if (cmd?.type !== "detect") throw new Error("invalid job");
        const datasetDir = await deps.files.dir(id, cmd.datasetId);
        const result = await ports.dataer.detective(join(datasetDir, "db.duckdb"), { onEvent, signal, llm });
        await flush();
        await deps.datasets.setDetective(id, cmd.datasetId, DetectiveResult.parse(result));
        await sessions.emit(id, { type: "detective.done", datasetId: cmd.datasetId });
        return "ready";
      }
    }
  } finally {
    await flush().catch(() => undefined);
  }
}
