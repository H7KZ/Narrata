/**
 * Cascade orchestrator (SPEC §3.A). Every step writes `NN_name.json` into the run dir (`RunDir`).
 * An existing artifact file is reused instead of calling the agent again, so a hand-edited
 * artifact re-runs only the steps after it (SPEC §2 rule 9) — delete later files to recompute them.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { z } from "zod";
import { LlmCacheMiss, LlmOutputInvalid, type Llm } from "@narrata/llm";
import { checkStoryRefs, fillStoryEntities } from "@narrata/engine";
import { CompanySpec, DataModel, Influences, StoryPlan, type ArtifactName } from "@narrata/schema/artifacts";
import { Scenario } from "@narrata/schema/scenario";
import type { CompileError } from "@narrata/schema/api";
import { a5Detail } from "./a5_detail";
import { onlyExpectations, seedRobust } from "./gate";
import {
  checkCurveScopes,
  checkExpectationTables,
  checkInfluenceRefs,
  checkModelShape,
  checkStoryPlan,
} from "./checks";
import type { OnEvent } from "./events";
import {
  attemptRank,
  formatFeedback,
  withSchemaRetry,
  type Attempt,
  type RejectedAnswer,
  type Feedback,
  type Stage,
} from "./loop";
import { fsRunDir, writeJson, type RunDir } from "./runDir";
import { a1Company, a2Model, a3Influences, a4Story, type CascadeInput } from "./steps";

export interface CascadeOptions {
  llm: Llm;
  /** Where the artifacts live (Postgres in the API). Default: the folder `runsDir/runId` (CLI, tests). */
  dir?: RunDir;
  runsDir?: string;
  runId: string;
  /** Stop after this step (inclusive). Default: 05_scenario. */
  until?: ArtifactName;
  onEvent?: OnEvent;
  /** Checked between steps and between A5 iterations (a running LLM call is not interrupted). */
  signal?: AbortSignal;
  /** Story gate for A5 (gate.ts `storyGate`): engine + expectations; failures go back to the agent. */
  verify?: (scenario: Scenario) => Promise<CompileError[]>;
  /**
   * Ids of the expectations the user kept (story editor "Ověřované hypotézy"); only those reach
   * `verify`. The A5 prompt is unchanged, so the default (undefined = all) keeps its cache keys.
   */
  keepExpectations?: readonly string[];
}

/** Artifacts the cascade writes, in order (A1 company -> A2 model -> A3 influences -> A4 story -> A5 detail). */
export const CASCADE_STEPS: readonly ArtifactName[] = [
  "01_company",
  "02_model",
  "03_influences",
  "04_story",
  "05_scenario",
];

/** An agent step could not produce its artifact (invalid LLM output, or no cache entry offline). */
export class CascadeStepError extends Error {
  constructor(
    readonly step: ArtifactName,
    cause: Error,
  ) {
    super(cause.message, { cause });
    this.name = "CascadeStepError";
  }
}

/** The run dir belongs to another story/company. */
export class CascadeRunMismatch extends Error {
  constructor(runId: string) {
    super(`Run "${runId}" was created for a different story/company. Use a new runId.`);
    this.name = "CascadeRunMismatch";
  }
}

export async function runCascade(input: CascadeInput, opts: CascadeOptions) {
  if (!opts.dir && opts.runsDir === undefined) throw new Error("runCascade needs `dir` or `runsDir`.");
  const fsDir = opts.dir ? undefined : fsRunDir(join(opts.runsDir ?? "", opts.runId));
  const run: RunDir = opts.dir ?? (fsDir as RunDir);
  /** Folder of a filesystem run (CLI, evals); undefined for a Postgres-backed run. */
  const dir = fsDir?.path;
  const order = CASCADE_STEPS;
  const until = opts.until ?? "05_scenario";
  if (!order.includes(until))
    throw new CascadeStepError(until, new Error(`No step ${until}. Steps: ${order.join(", ")}.`));
  const shouldRun = (name: ArtifactName) => order.indexOf(name) <= order.indexOf(until);

  async function step<T>(name: ArtifactName, schema: z.ZodType<T>, produce: () => Promise<T>): Promise<T> {
    opts.signal?.throwIfAborted();
    const existing = await run.read(`${name}.json`);
    if (existing !== undefined) {
      opts.onEvent?.({ type: "step.done", step: name, cached: true });
      return schema.parse(JSON.parse(existing));
    }
    opts.onEvent?.({ type: "step.started", step: name });
    let value: T;
    try {
      value = await produce();
    } catch (err) {
      if (err instanceof LlmOutputInvalid || err instanceof LlmCacheMiss)
        throw new CascadeStepError(name, err);
      throw err;
    }
    await writeJson(run, `${name}.json`, value);
    opts.onEvent?.({ type: "step.done", step: name, cached: false });
    return value;
  }

  // Reusing a run dir with a different story would silently mix artifacts of two stories.
  const inputJson = `${JSON.stringify(input, null, 2)}\n`;
  const storedInput = await run.read("00_input.json");
  if (storedInput !== undefined && storedInput !== inputJson) throw new CascadeRunMismatch(opts.runId);
  await run.write("00_input.json", inputJson);

  const rejected =
    (name: ArtifactName, key?: string) =>
    async (n: number, value: unknown, feedback: Feedback, stage: Stage) => {
      // a schema-invalid answer may have no value at all; keep the file parseable for a resume
      await writeJson(run, `${name}.rejected-${n}.json`, value ?? null);
      if (key !== undefined)
        await writeJson(run, `${name}.rejected-${n}.feedback.json`, { key, stage, feedback });
    };
  // the last rejected answer of a step, so a retry after the step gave up continues from it
  const lastRejected = (name: ArtifactName) => `${name}.rejected-last.json`;
  const llm = async (name: ArtifactName, check?: (value: unknown) => CompileError[]) => {
    const stored = await run.read(lastRejected(name));
    const previous = stored === undefined ? undefined : (JSON.parse(stored) as RejectedAnswer);
    return withSchemaRetry(opts.llm, name, {
      onEvent: opts.onEvent,
      signal: opts.signal,
      check,
      resume: (key) => (previous?.key === key ? previous : undefined),
      onRejected: (answer) => writeJson(run, lastRejected(name), answer),
    });
  };

  const company = await step("01_company", CompanySpec, async () =>
    a1Company(await llm("01_company"), input),
  );
  if (!shouldRun("02_model")) return { dir, run, company };
  const model = await step("02_model", DataModel, async () =>
    a2Model(await llm("02_model", (v) => checkModelShape(DataModel.parse(v))), input, company),
  );
  if (!shouldRun("03_influences")) return { dir, run, company, model };
  const influences = await step("03_influences", Influences, async () =>
    a3Influences(
      await llm("03_influences", (v) => checkInfluenceRefs(Influences.parse(v), model)),
      input,
      company,
      model,
    ),
  );
  if (!shouldRun("04_story")) return { dir, run, company, model, influences };
  const drafted = await step("04_story", StoryPlan, async () =>
    a4Story(
      await llm("04_story", (v) => {
        const plan = StoryPlan.parse(v);
        // curves and story points go into 05 verbatim, so A5 cannot repair them: check them here
        return [
          ...checkStoryPlan(plan),
          ...checkCurveScopes(plan, model.entities),
          ...checkExpectationTables(plan.expectations, model),
          ...checkStoryRefs({ entities: model.entities, curves: plan.curves, storyPoints: plan.storyPoints }),
        ];
      }),
      input,
      model,
      influences,
    ),
  );
  // an edited 04_story (curve editor, by hand) skipped A4's checks and goes into 05 verbatim, where A5
  // cannot repair it (user run: a point added in the editor had no entity, A5 burnt 5 attempts on it).
  // Complete what the curve scopes already say, and fail before A5 on whatever is still wrong.
  const story = await completeStory(run, drafted, model.entities);
  if (!shouldRun("05_scenario")) return { dir, run, company, model, influences, story };
  const scenario = await step("05_scenario", Scenario, async () => {
    const storyErrors = checkStoryRefs({
      entities: model.entities,
      curves: story.curves,
      storyPoints: story.storyPoints,
    });
    if (storyErrors.length)
      throw new CascadeStepError(
        "05_scenario",
        new Error(
          `04_story does not fit the data model (fix it in the story editor):\n${formatFeedback(storyErrors)}`,
        ),
      );
    // a new run after A5 gave up continues from its best rejected attempt for the same story, with the
    // history of all of them: with the cache, starting over at attempt 1 would only replay the same answers
    const key = storyKey(story);
    const resume = await bestRejected(run, "05_scenario", key);
    const res = await a5Detail(
      opts.llm,
      { input, runId: opts.runId, model, influences, story },
      {
        onEvent: opts.onEvent,
        signal: opts.signal,
        // seed 42 alone can be luck: demand >= 4/5 of seeds 1..5 too
        verify: opts.verify && seedRobust(onlyExpectations(opts.verify, opts.keepExpectations)),
        // kept next to the artifacts so a failed A5 can be inspected, fixed by hand or resumed
        onRejected: rejected("05_scenario", key),
        ...(resume && {
          initial: { previous: resume.previous, feedback: resume.feedback, history: resume.history },
          firstN: resume.lastN + 1,
        }),
      },
    );
    if (res.ok) {
      if (res.misses?.length)
        opts.onEvent?.({
          type: "log",
          message: `Agent ani po ${String(res.iterations)} pokusech nesplnil všechny hypotézy (${String(res.misses.length)} kontrol neprošlo). Data vznikla z jeho nejlepší verze; které hypotézy neplatí, ukazuje záložka Důkazy.`,
        });
      return res.scenario;
    }
    opts.onEvent?.({
      type: "log",
      message: `Krok A5 ani po ${res.iterations} pokusech nesestavil platný scénář. Uprav příběh v editoru nebo zkus jiný model.`,
    });
    throw new CascadeStepError(
      "05_scenario",
      new Error(`Scenario does not compile:\n${formatFeedback(res.feedback)}`),
    );
  });
  return { dir, run, company, model, influences, story, scenario };
}

/** 04_story with entities filled from curve scopes; written back when that changed something. */
async function completeStory(
  run: RunDir,
  story: StoryPlan,
  entities: DataModel["entities"],
): Promise<StoryPlan> {
  const storyPoints = fillStoryEntities({ entities, curves: story.curves, storyPoints: story.storyPoints });
  if (JSON.stringify(storyPoints) === JSON.stringify(story.storyPoints)) return story;
  const done = { ...story, storyPoints };
  await writeJson(run, "04_story.json", done);
  return done;
}

/** Identity of the story an A5 attempt was made for (an edited 04_story must not resume old attempts). */
function storyKey(story: { storyPoints: unknown; curves: unknown; expectations: unknown }): string {
  return createHash("sha256")
    .update(JSON.stringify([story.storyPoints, story.curves, story.expectations]))
    .digest("hex")
    .slice(0, 16);
}

/**
 * The rejected attempts of `name` made for this story: the best one (stage reached, then fewest errors;
 * the later one on a tie) with its feedback, the history of all of them, and the highest attempt number.
 */
async function bestRejected(run: RunDir, name: ArtifactName, key: string) {
  const suffix = ".feedback.json";
  const prefix = `${name}.rejected-`;
  const ns = (await run.list())
    .filter((f) => f.startsWith(prefix) && f.endsWith(suffix))
    .map((f) => Number(f.slice(prefix.length, -suffix.length)))
    .filter((n) => Number.isInteger(n))
    .sort((a, b) => a - b);
  const history: Attempt[] = [];
  let best: { n: number; rank: number; feedback: Feedback; previous: unknown } | undefined;
  for (const n of ns) {
    const text = await run.read(`${prefix}${n}${suffix}`);
    if (text === undefined) continue;
    const side = JSON.parse(text) as { key: string; stage?: Stage; feedback: Feedback };
    if (side.key !== key) continue;
    // files written before stages were stored: an expectation failure means the story gate was reached
    const stage: Stage =
      side.stage ??
      (side.feedback.some((f) => typeof f !== "string" && f.path.startsWith("expectations"))
        ? "story gate"
        : "check");
    history.push({ n, stage, feedback: side.feedback });
    const rank = attemptRank({ stage, feedback: side.feedback });
    if (best && rank < best.rank) continue;
    let previous: unknown;
    try {
      previous = JSON.parse((await run.read(`${prefix}${n}.json`)) ?? "");
    } catch {
      continue; // an older run wrote "undefined" for an answer that had no value
    }
    best = { n, rank, feedback: side.feedback, previous };
  }
  if (!best) return undefined;
  return { previous: best.previous, feedback: best.feedback, history, lastN: history.at(-1)?.n ?? best.n };
}
