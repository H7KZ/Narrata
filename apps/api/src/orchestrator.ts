/**
 * Session service behind the REST routes (API side). It validates commands, persists state and
 * enqueues jobs; the worker (./worker) runs them. Reads come straight from Postgres, so any API replica
 * can serve any session.
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DEFAULT_SEED, readJson, writeJson } from "@narrata/agents";
import { checkStoryRefs, compileScenario, entityLabels, fillStoryEntities } from "@narrata/engine";
import type { CompileError } from "@narrata/schema/api";
import { ArtifactName, ArtifactSchemas, DataModel, StoryPlan } from "@narrata/schema/artifacts";
import { MetricDiff, TableInfo, TablePreview } from "@narrata/schema/evidence";
import { Scenario } from "@narrata/schema/scenario";
import type {
  DatasetEvidence,
  DetectiveResult,
  GalleryItem,
  SessionCommand,
  SessionEvent,
  SessionInput,
  SessionState,
  SessionStatus,
} from "@narrata/schema/api";
import { seal, type JobLlm } from "./credentials";
import { dashboardSurface, type DashboardSurface } from "./a2ui/dashboard";
import type { ExportFile, ExportFormat, Ports } from "./ports";
import { periodErrors } from "./settings";
import type { DatasetFiles } from "./store/datasetFiles";
import type { DatasetRepo } from "./store/datasets";
import { BusyError, type JobRepo, type JobSpec } from "./store/jobs";
import { NotFoundError, type SessionRepo } from "./store/sessions";

export { NotFoundError } from "./store/sessions";
export { BusyError } from "./store/jobs";

/** The client already runs as many jobs as allowed. */
export class TooManyJobsError extends Error {
  override name = "TooManyJobsError";
}

/** Gallery sessions are read-only. */
export class ReadOnlyError extends Error {
  override name = "ReadOnlyError";
}

export interface CommandResult {
  seq: number;
  /** Set when the command was rejected before any job started (invalid input or wrong state). */
  errors?: CompileError[];
}

/** Who sends a command and with which LLM. */
export interface RequestContext {
  clientHash: string;
  llm: JobLlm;
}

export interface Orchestrator {
  create(input: SessionInput, ctx: RequestContext): Promise<{ sessionId: string }>;
  /** Starts a job; BusyError if one is active (except `cancel`). */
  command(sessionId: string, cmd: SessionCommand, ctx: RequestContext): Promise<CommandResult>;
  get(sessionId: string): Promise<SessionState>;
  /** Persisted events with seq > afterSeq (SSE replay). */
  events(sessionId: string, afterSeq?: number): Promise<SessionEvent[]>;
  evidence(sessionId: string, datasetId: string): Promise<DatasetEvidence>;
  compare(sessionId: string, a: string, b: string): Promise<MetricDiff[]>;
  detective(sessionId: string, datasetId: string): Promise<DetectiveResult | null>;
  /** The scenario a dataset was generated from (what-if edits and approve settings applied). */
  scenario(sessionId: string, datasetId: string): Promise<Scenario>;
  /** Entity id → name ("STO-001" → "Praha"), display only. */
  labels(sessionId: string, datasetId?: string): Promise<Record<string, string>>;
  tables(sessionId: string, datasetId: string): Promise<TableInfo[]>;
  preview(sessionId: string, datasetId: string, table: string, limit: number): Promise<TablePreview>;
  exportDataset(sessionId: string, datasetId: string, format: ExportFormat): Promise<ExportFile>;
  /** Automatic dashboard of a dataset as an A2UI subtree (computed once, then cached). */
  dashboard(sessionId: string, datasetId: string): Promise<DashboardSurface>;
  /** Current cascade artifact; NotFoundError if not produced yet. */
  artifact(sessionId: string, name: ArtifactName): Promise<unknown>;
  gallery(): Promise<GalleryItem[]>;
}

export interface OrchestratorDeps {
  ports: Ports;
  sessions: SessionRepo;
  jobs: JobRepo;
  datasets: DatasetRepo;
  files: DatasetFiles;
  secret: Buffer;
  sessionTtlDays: number;
  maxJobsPerClient: number;
}

const ORDER = ArtifactName.options;

const zodErrors = (issues: { path: PropertyKey[]; message: string }[]): CompileError[] =>
  issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }));

const BUSY_STATUS: Record<JobSpec["kind"], SessionStatus> = {
  draft: "drafting",
  approve: "generating",
  what_if: "generating",
  edit_scenario: "generating",
  detect: "detecting",
};

export function createOrchestrator(deps: OrchestratorDeps): Orchestrator {
  const { sessions, jobs, datasets, files, ports } = deps;

  const reject = async (id: string, errors: CompileError[]): Promise<CommandResult> => ({
    seq: await sessions.emit(id, {
      type: "error",
      message: errors.map((e) => `${e.path}: ${e.message}`).join("; "),
      errors,
    }),
    errors,
  });

  async function start(id: string, job: JobSpec, ctx: RequestContext, status = BUSY_STATUS[job.kind]) {
    if ((await sessions.activeJobsOf(ctx.clientHash)) >= deps.maxJobsPerClient)
      throw new TooManyJobsError(
        `Najednou můžeš mít rozběhnuté nejvýš ${String(deps.maxJobsPerClient)} úlohy. Počkej, až některá doběhne.`,
      );
    await jobs.enqueue(id, job, seal(deps.secret, ctx.llm));
    await sessions.update(id, { status, error: null });
  }

  async function datasetOf(id: string, datasetId: string) {
    const s = await sessions.get(id);
    const info = s.datasets.find((x) => x.id === datasetId);
    if (!info) throw new NotFoundError(`Dataset "${datasetId}" neexistuje.`);
    return info;
  }

  async function dbOf(id: string, datasetId: string): Promise<{ dir: string; db: string }> {
    await datasetOf(id, datasetId);
    const dir = await files.dir(id, datasetId);
    return { dir, db: join(dir, "db.duckdb") };
  }

  /**
   * A user-edited 04_story goes into 05 verbatim, so A5 cannot repair it. Complete what the curve scope
   * already says, then check the story refs against the model now, before any LLM call.
   */
  async function editedStory(
    id: string,
    story: StoryPlan,
  ): Promise<{ story: StoryPlan; errors: CompileError[] }> {
    const model = DataModel.safeParse(await readJson(sessions.runDir(id), "02_model.json"));
    if (!model.success) return { story, errors: [] };
    const refs = { entities: model.data.entities, curves: story.curves, storyPoints: story.storyPoints };
    const filled = { ...story, storyPoints: fillStoryEntities(refs) };
    return { story: filled, errors: checkStoryRefs({ ...refs, storyPoints: filled.storyPoints }) };
  }

  async function editArtifact(
    id: string,
    name: ArtifactName,
    value: unknown,
  ): Promise<CompileError[] | null> {
    if (name === "05_scenario") {
      const res = compileScenario(value);
      if (!res.ok) return res.errors;
    } else if (name === "04_story") {
      const res = StoryPlan.safeParse(value);
      if (!res.success) return zodErrors(res.error.issues);
      const { story, errors } = await editedStory(id, res.data);
      if (errors.length) return errors;
      value = story;
    } else {
      const res = ArtifactSchemas[name].safeParse(value);
      if (!res.success) return zodErrors(res.error.issues);
    }
    const dir = sessions.runDir(id);
    await writeJson(dir, `${name}.json`, value);
    for (const later of ORDER.slice(ORDER.indexOf(name) + 1)) await dir.remove(`${later}.json`);
    return null;
  }

  const stableFallback = (s: SessionState): SessionStatus =>
    s.datasets.length ? "ready" : "awaiting_refinement";

  return {
    async create(input, ctx) {
      const id = randomUUID();
      if ((await sessions.activeJobsOf(ctx.clientHash)) >= deps.maxJobsPerClient)
        throw new TooManyJobsError(
          `Najednou můžeš mít rozběhnuté nejvýš ${String(deps.maxJobsPerClient)} úlohy. Počkej, až některá doběhne.`,
        );
      await sessions.create({
        id,
        status: "drafting",
        input,
        clientHash: ctx.clientHash,
        ttlDays: deps.sessionTtlDays,
      });
      await jobs.enqueue(id, { kind: "draft", fallback: "cancelled" }, seal(deps.secret, ctx.llm));
      await sessions.emit(id, { type: "status", status: "drafting" });
      return { sessionId: id };
    },

    async command(id, cmd, ctx) {
      const s = await sessions.get(id);
      if (s.gallery) throw new ReadOnlyError("Ukázkové sezení z galerie nejde měnit. Vytvoř si vlastní.");
      if (cmd.type === "cancel") {
        const res = await jobs.requestCancel(id);
        // a job that never started has no worker to report back: settle the status here
        if (res.queuedDropped) {
          const lastSpec = await jobs.lastUnfinished(id);
          await sessions.update(id, { status: lastSpec?.fallback ?? stableFallback(s) });
        }
        return { seq: await sessions.lastSeq(id) };
      }
      const active = await jobs.active(id);
      if (active) throw new BusyError(s.status);
      const wrongState = (message: string) => reject(id, [{ path: "type", message }]);

      switch (cmd.type) {
        case "approve": {
          if (s.status !== "awaiting_refinement")
            return wrongState(`"approve" jde jen ve stavu awaiting_refinement, ne ${s.status}.`);
          if (cmd.settings?.period) {
            // checked before A5 runs: a period that cuts the story off would waste the LLM calls
            const story = StoryPlan.safeParse(await readJson(sessions.runDir(id), "04_story.json"));
            const errors = story.success ? periodErrors(story.data, cmd.settings.period) : [];
            if (errors.length) return reject(id, errors);
          }
          if (cmd.settings?.expectations?.length === 0)
            return reject(id, [
              {
                path: "settings.expectations",
                message:
                  "Nech zapnutou aspoň jednu ověřovanou hypotézu, jinak nejde ověřit, že data příběh ukazují.",
              },
            ]);
          await start(id, { kind: "approve", command: cmd, fallback: "awaiting_refinement" }, ctx);
          break;
        }
        case "edit_artifact": {
          const errors = await editArtifact(id, cmd.name, cmd.value);
          if (errors) return reject(id, errors);
          await start(id, { kind: "draft", fallback: stableFallback(s) }, ctx, "refining");
          break;
        }
        case "what_if":
        case "edit_scenario":
        case "detect": {
          const from = cmd.type === "detect" ? cmd.datasetId : cmd.from;
          if (!s.datasets.some((d) => d.id === from)) return wrongState(`Dataset "${from}" neexistuje.`);
          if (cmd.type === "edit_scenario") {
            const res = compileScenario(cmd.scenario);
            if (!res.ok) return reject(id, res.errors);
          }
          await start(id, { kind: cmd.type, command: cmd, fallback: "ready" }, ctx);
          break;
        }
        case "resume": {
          const job = await jobs.lastUnfinished(id);
          const resumable: SessionStatus[] = ["interrupted", "failed", "cancelled"];
          // also a job that failed and fell back to a stable state (state.error is set until the next job)
          if (!job || !(resumable.includes(s.status) || s.error))
            return wrongState(`Není co obnovit (stav ${s.status}).`);
          await start(id, job, ctx);
          break;
        }
      }
      return { seq: await sessions.lastSeq(id) };
    },

    get: (id) => sessions.get(id),

    async artifact(id, name) {
      await sessions.row(id);
      const value = await readJson(sessions.runDir(id), `${name}.json`);
      if (value === undefined) throw new NotFoundError(`Artefakt ${name} zatím neexistuje.`);
      return value;
    },

    async events(id, afterSeq = 0) {
      await sessions.row(id);
      return sessions.events(id, afterSeq);
    },

    async evidence(id, datasetId) {
      await datasetOf(id, datasetId);
      const e = await datasets.evidence(id, datasetId);
      if (!e) throw new NotFoundError(`Dataset "${datasetId}" neexistuje.`);
      return e;
    },

    async compare(id, a, b) {
      await datasetOf(id, a);
      await datasetOf(id, b);
      const stored = await datasets.compare(id, a, b);
      if (stored) return stored;
      const [da, db] = await Promise.all([dbOf(id, a), dbOf(id, b)]);
      const diff = MetricDiff.array().parse(await ports.dataer.compare(db.db, da.db));
      await datasets.setCompare(id, a, b, diff);
      return diff;
    },

    async labels(id, datasetId) {
      if (datasetId) {
        const info = await datasetOf(id, datasetId);
        const sc = Scenario.parse(await datasets.scenario(id, datasetId));
        return entityLabels(sc.entities, {
          seed: info.seed,
          start: sc.meta.start,
          end: sc.meta.end,
          curves: sc.curves,
        });
      }
      await sessions.row(id);
      const model = DataModel.safeParse(await readJson(sessions.runDir(id), "02_model.json"));
      return model.success ? entityLabels(model.data.entities, { seed: DEFAULT_SEED }) : {};
    },

    async scenario(id, datasetId) {
      await datasetOf(id, datasetId);
      return Scenario.parse(await datasets.scenario(id, datasetId));
    },

    async tables(id, datasetId) {
      return TableInfo.array().parse(await ports.dataer.tables((await dbOf(id, datasetId)).db));
    },

    async preview(id, datasetId, table, limit) {
      const { db } = await dbOf(id, datasetId);
      if (!(await ports.dataer.tables(db)).some((t) => t.name === table))
        throw new NotFoundError(`Tabulka "${table}" v datasetu ${datasetId} neexistuje.`);
      return TablePreview.parse(await ports.dataer.preview(db, table, limit));
    },

    async exportDataset(id, datasetId, format) {
      const { dir, db } = await dbOf(id, datasetId);
      const out = await ports.dataer.export(db, format, join(dir, "export"));
      const ext = out.filename.slice(out.filename.indexOf("."));
      return { ...out, filename: `narrata-${id.slice(0, 8)}-${datasetId}${ext}` };
    },

    async dashboard(id, datasetId) {
      await datasetOf(id, datasetId);
      let data = await datasets.dashboard(id, datasetId);
      if (!data) {
        data = await ports.dataer.dashboard((await dbOf(id, datasetId)).db);
        await datasets.setDashboard(id, datasetId, data);
      }
      return dashboardSurface(data, await this.labels(id, datasetId));
    },

    async detective(id, datasetId) {
      await datasetOf(id, datasetId);
      return datasets.detective(id, datasetId);
    },

    async gallery() {
      return (await sessions.gallery())
        .filter((g) => g.status === "ready")
        .map((g) => ({
          slug: g.slug,
          sessionId: g.id,
          input: g.input,
          datasets: g.datasets,
          title: g.meta?.title ?? g.slug,
          summary: g.meta?.summary ?? "",
          tags: g.meta?.tags ?? [],
        }));
    },
  };
}
