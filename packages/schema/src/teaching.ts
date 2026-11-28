/**
 * Výuka (teaching): a lecturer turns a generated dataset into an assignment. Students get the data and
 * a brief, never the story; they submit findings that are scored against the hidden ground truth with
 * the same scoring as the blind detective. The lecturer manages it through a secret link.
 */
import { z } from "zod";
import { DetectiveScore } from "./detective";

const IsoDate = z.iso.date();
/** An entity id (SUP-002) or a category value ("kampaň"): what a finding says was affected. */
const Affected = z.string().trim().min(1).max(80);

export const AssignmentCreate = z.object({
  sessionId: z.uuid(),
  datasetId: z.string().regex(/^(dat|d)[0-9]+$/),
  title: z.string().trim().min(1).max(160),
  brief: z.string().trim().min(1).max(4000),
  /** Students see their score right after submitting (otherwise only after the reveal). */
  showScore: z.boolean().default(true),
  /** The story is revealed to students from this day on; omitted = only when the lecturer reveals it. */
  revealAt: IsoDate.optional(),
});
export type AssignmentCreate = z.infer<typeof AssignmentCreate>;

export const AssignmentCreated = z.object({
  id: z.uuid(),
  /** Secret; shown once. The server stores only its hash. */
  manageToken: z.string(),
});
export type AssignmentCreated = z.infer<typeof AssignmentCreated>;

/** A story point as revealed to students after the reveal. */
export const RevealedPoint = z.object({
  title: z.string(),
  description: z.string(),
  start: IsoDate,
  entityIds: z.array(z.string()),
  /** Category values of a segment story point (e.g. a customer group). */
  segmentValues: z.array(z.string()),
});

export const AssignmentPublic = z.object({
  id: z.uuid(),
  title: z.string(),
  brief: z.string(),
  showScore: z.boolean(),
  revealed: z.boolean(),
  revealAt: IsoDate.nullable(),
  /** Only once revealed. */
  story: z.array(RevealedPoint).nullable(),
  createdAt: z.string(),
});
export type AssignmentPublic = z.infer<typeof AssignmentPublic>;

export const StudentFinding = z.object({
  claim: z.string().trim().min(1).max(500),
  entities: z.array(Affected).max(20).default([]),
  start: IsoDate,
  end: IsoDate.optional(),
});
export type StudentFinding = z.infer<typeof StudentFinding>;

export const SubmissionCreate = z.object({
  name: z.string().trim().min(1).max(80),
  findings: z.array(StudentFinding).min(1).max(10),
});
export type SubmissionCreate = z.infer<typeof SubmissionCreate>;

export const SubmissionResult = z.object({
  id: z.uuid(),
  /** Null when the lecturer hides scores until the reveal. */
  score: DetectiveScore.nullable(),
});
export type SubmissionResult = z.infer<typeof SubmissionResult>;

export const SubmissionView = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.string(),
  findings: z.array(StudentFinding),
  score: DetectiveScore,
});

export const AssignmentManage = z.object({
  assignment: AssignmentPublic,
  /** The whole story, always visible to the lecturer. */
  story: z.array(RevealedPoint),
  submissions: z.array(SubmissionView),
});
export type AssignmentManage = z.infer<typeof AssignmentManage>;
