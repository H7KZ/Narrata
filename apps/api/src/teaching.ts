/**
 * Výuka: assignments over a generated dataset. Students address an assignment by its id only (never the
 * session id, which would expose the story, artifacts and evidence). The lecturer proves ownership with a
 * secret manage token; only its SHA-256 is stored.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { sql } from "kysely";
import type { Finding } from "@narrata/schema/detective";
import { DetectiveScore } from "@narrata/schema/detective";
import type { TableInfo, TablePreview } from "@narrata/schema/evidence";
import { Scenario } from "@narrata/schema/scenario";
import {
  StudentFinding,
  SubmissionReview,
  type OwnSubmission,
  type AssignmentCreate,
  type AssignmentCreated,
  type AssignmentManage,
  type AssignmentPublic,
  type SubmissionCreate,
  type SubmissionResult,
} from "@narrata/schema/teaching";
import type { Db } from "./db/client";
import type { ExportFile, ExportFormat, Ports } from "./ports";
import type { DatasetFiles } from "./store/datasetFiles";
import type { DatasetRepo } from "./store/datasets";
import { NotFoundError, type SessionRepo } from "./store/sessions";

export class ForbiddenError extends Error {
  override name = "ForbiddenError";
}

/** The story is revealed: answers would no longer be blind. */
export class ClosedError extends Error {
  override name = "ClosedError";
}

/** Well-formed but inconsistent input (e.g. a verdict count that does not match the findings). */
export class InvalidError extends Error {
  override name = "InvalidError";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const today = () => new Date().toISOString().slice(0, 10);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));

/** Constant-time comparison of a presented secret with a stored SHA-256. */
function matches(token: string | undefined, stored: string | null): boolean {
  if (!token || !stored) return false;
  const given = Buffer.from(hash(token), "hex");
  const want = Buffer.from(stored, "hex");
  return given.length === want.length && timingSafeEqual(given, want);
}

/** A CSV cell: quoted, and a leading = + - @ neutralised so a spreadsheet never runs it as a formula. */
export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const parseReview = (v: unknown) => (v === null || v === undefined ? null : SubmissionReview.parse(v));

export interface TeachingDeps {
  db: Db;
  ports: Ports;
  sessions: SessionRepo;
  datasets: DatasetRepo;
  files: DatasetFiles;
}

export function teaching(deps: TeachingDeps) {
  const { db, ports, sessions, datasets, files } = deps;

  async function row(id: string) {
    if (!UUID.test(id)) throw new NotFoundError("Zadání neexistuje.");
    const r = await db.selectFrom("assignments").selectAll().where("id", "=", id).executeTakeFirst();
    if (!r) throw new NotFoundError("Zadání neexistuje.");
    return r;
  }

  const isRevealed = (r: { revealed: boolean; reveal_at: string | null }) =>
    r.revealed || (r.reveal_at !== null && r.reveal_at <= today());

  async function story(r: { session_id: string; dataset_id: string }) {
    const sc = Scenario.parse(await datasets.scenario(r.session_id, r.dataset_id));
    return sc.storyPoints.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      start: p.start,
      entityIds: p.entity?.ids ?? [],
      segmentValues: p.segment?.values.map(String) ?? [],
    }));
  }

  async function publicView(r: Awaited<ReturnType<typeof row>>): Promise<AssignmentPublic> {
    const revealed = isRevealed(r);
    return {
      id: r.id,
      title: r.title,
      brief: r.brief,
      showScore: r.show_score,
      revealed,
      revealAt: r.reveal_at,
      story: revealed ? await story(r) : null,
      createdAt: iso(r.created_at),
    };
  }

  async function authorize(id: string, token: string | undefined) {
    const r = await row(id);
    if (!matches(token, r.manage_hash)) throw new ForbiddenError("Neplatný odkaz pro správu zadání.");
    return r;
  }

  /** A submission of this assignment, or 404 (never another assignment's, whatever the token). */
  async function submission(id: string, sid: string) {
    if (!UUID.test(sid)) throw new NotFoundError("Odevzdání neexistuje.");
    const s = await db
      .selectFrom("submissions")
      .selectAll()
      .where("id", "=", sid)
      .where("assignment_id", "=", id)
      .executeTakeFirst();
    if (!s) throw new NotFoundError("Odevzdání neexistuje.");
    return s;
  }

  async function dbPath(r: { session_id: string; dataset_id: string }) {
    return join(await files.dir(r.session_id, r.dataset_id), "db.duckdb");
  }

  return {
    async create(input: AssignmentCreate): Promise<AssignmentCreated> {
      const s = await sessions.get(input.sessionId);
      if (!s.datasets.some((d) => d.id === input.datasetId))
        throw new NotFoundError(`Dataset "${input.datasetId}" v tomto sezení neexistuje.`);
      const id = randomUUID();
      const manageToken = randomBytes(24).toString("base64url");
      await db.transaction().execute(async (tx) => {
        await tx
          .insertInto("assignments")
          .values({
            id,
            session_id: input.sessionId,
            dataset_id: input.datasetId,
            title: input.title,
            brief: input.brief,
            show_score: input.showScore,
            reveal_at: input.revealAt ?? null,
            manage_hash: hash(manageToken),
          })
          .execute();
        // an assignment keeps its dataset alive (no 30-day expiry)
        await tx.updateTable("sessions").set({ pinned: true }).where("id", "=", input.sessionId).execute();
      });
      return { id, manageToken };
    },

    async get(id: string): Promise<AssignmentPublic> {
      return publicView(await row(id));
    },

    async tables(id: string): Promise<TableInfo[]> {
      return ports.dataer.tables(await dbPath(await row(id)));
    },

    async preview(id: string, table: string, limit: number): Promise<TablePreview> {
      const path = await dbPath(await row(id));
      if (!(await ports.dataer.tables(path)).some((t) => t.name === table))
        throw new NotFoundError(`Tabulka "${table}" neexistuje.`);
      return ports.dataer.preview(path, table, limit);
    },

    async exportDataset(id: string, format: ExportFormat): Promise<ExportFile> {
      const r = await row(id);
      const dir = await files.dir(r.session_id, r.dataset_id);
      const out = await ports.dataer.export(join(dir, "db.duckdb"), format, join(dir, "export"));
      const ext = out.filename.slice(out.filename.indexOf("."));
      return { ...out, filename: `narrata-zadani-${id.slice(0, 8)}${ext}` };
    },

    async submit(id: string, input: SubmissionCreate): Promise<SubmissionResult> {
      const r = await row(id);
      if (isRevealed(r)) throw new ClosedError("Příběh už je odhalený, odevzdávání je uzavřené.");
      const findings: Finding[] = input.findings.map((f) => ({ ...f, supportingSql: "" }));
      const { score } = await ports.dataer.score(await dbPath(r), { narrative: "", findings });
      const submissionId = randomUUID();
      const receiptToken = randomBytes(24).toString("base64url");
      await db
        .insertInto("submissions")
        .values({
          id: submissionId,
          assignment_id: id,
          name: input.name,
          findings: JSON.stringify(input.findings),
          score: JSON.stringify(score),
          receipt_hash: hash(receiptToken),
        })
        .execute();
      return { id: submissionId, score: r.show_score || isRevealed(r) ? score : null, receiptToken };
    },

    /** The student's own submission, proven by the receipt token; the review only after the reveal. */
    async own(id: string, sid: string, receipt: string | undefined): Promise<OwnSubmission> {
      const r = await row(id);
      const s = await submission(id, sid);
      if (!matches(receipt, s.receipt_hash)) throw new ForbiddenError("Neplatné potvrzení odevzdání.");
      const revealed = isRevealed(r);
      return {
        id: s.id,
        name: s.name,
        createdAt: iso(s.created_at),
        findings: StudentFinding.array().parse(s.findings),
        score: r.show_score || revealed ? DetectiveScore.parse(s.score) : null,
        review: revealed ? parseReview(s.review) : null,
      };
    },

    /** The lecturer's rating of one submission (replaces an earlier one). */
    async review(
      id: string,
      token: string | undefined,
      sid: string,
      input: SubmissionReview,
    ): Promise<SubmissionReview> {
      await authorize(id, token);
      const s = await submission(id, sid);
      const findings = StudentFinding.array().parse(s.findings);
      if (input.verdicts.length !== findings.length)
        throw new InvalidError(
          `Hodnocení má ${String(input.verdicts.length)} verdiktů, odevzdání má ${String(findings.length)} zjištění.`,
        );
      if (input.points !== null && input.maxPoints !== null && input.points > input.maxPoints)
        throw new InvalidError("Body nesmí být víc než maximum.");
      await db
        .updateTable("submissions")
        .set({ review: JSON.stringify(input), reviewed_at: new Date() })
        .where("id", "=", sid)
        .execute();
      return input;
    },

    async manage(id: string, token: string | undefined): Promise<AssignmentManage> {
      const r = await authorize(id, token);
      const subs = await db
        .selectFrom("submissions")
        .selectAll()
        .where("assignment_id", "=", id)
        .orderBy("created_at", "desc")
        .limit(500)
        .execute();
      return {
        assignment: await publicView(r),
        story: await story(r),
        submissions: subs.map((s) => ({
          id: s.id,
          name: s.name,
          createdAt: iso(s.created_at),
          findings: StudentFinding.array().parse(s.findings),
          score: DetectiveScore.parse(s.score),
          review: parseReview(s.review),
          reviewedAt: s.reviewed_at ? iso(s.reviewed_at) : null,
        })),
      };
    },

    /** All submissions as CSV (UTF-8 with BOM, so Czech Excel opens it right). */
    async resultsCsv(id: string, token: string | undefined): Promise<{ filename: string; body: string }> {
      const m = await this.manage(id, token);
      const head = [
        "jméno",
        "odevzdáno",
        "nalezené body příběhu",
        "recall",
        "precision",
        "body",
        "max. bodů",
        "přijatá zjištění",
        "zamítnutá zjištění",
        "komentář",
      ];
      const lines = m.submissions.map((s) => {
        const v = s.review?.verdicts ?? [];
        return [
          s.name,
          s.createdAt,
          new Set(s.score.matched.map((x) => x.storyPointId)).size,
          s.score.recall.toFixed(2),
          s.score.precision.toFixed(2),
          s.review?.points ?? "",
          s.review?.maxPoints ?? "",
          v.filter((x) => x === "accepted").length,
          v.filter((x) => x === "rejected").length,
          s.review?.comment ?? "",
        ]
          .map(csvCell)
          .join(",");
      });
      return {
        filename: `narrata-vysledky-${id.slice(0, 8)}.csv`,
        body: `\uFEFF${[head.map(csvCell).join(","), ...lines].join("\r\n")}\r\n`,
      };
    },

    async reveal(id: string, token: string | undefined, revealed: boolean): Promise<AssignmentPublic> {
      await authorize(id, token);
      await db.updateTable("assignments").set({ revealed }).where("id", "=", id).execute();
      return publicView(await row(id));
    },

    async remove(id: string, token: string | undefined): Promise<void> {
      const r = await authorize(id, token);
      await db.deleteFrom("assignments").where("id", "=", id).execute();
      // the dataset expires again once no assignment and no gallery entry needs it
      const left = await db
        .selectFrom("assignments")
        .select(sql<string>`count(*)`.as("n"))
        .where("session_id", "=", r.session_id)
        .executeTakeFirstOrThrow();
      if (Number(left.n) === 0)
        await db
          .updateTable("sessions")
          .set({ pinned: false })
          .where("id", "=", r.session_id)
          .where("gallery_slug", "is", null)
          .execute();
    },
  };
}

export type Teaching = ReturnType<typeof teaching>;
