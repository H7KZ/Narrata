/**
 * OpenAPI 3.1 description of the public API, generated from the same zod contracts the routes validate
 * with (one source of truth). Served at GET /openapi.json and rendered by the web's /api-docs page.
 */
import { z } from "zod";
import {
  DatasetEvidence,
  DetectiveResult,
  GalleryItem,
  SessionCommand,
  SessionEvent,
  SessionInput,
  SessionState,
} from "@narrata/schema/api";
import { DashboardData } from "@narrata/schema/dashboard";
import { MetricDiff, TableInfo, TablePreview } from "@narrata/schema/evidence";
import {
  AssignmentCreate,
  AssignmentCreated,
  AssignmentManage,
  AssignmentPublic,
  SubmissionCreate,
  SubmissionResult,
} from "@narrata/schema/teaching";
import { EXPORT_FORMATS } from "./ports";

const schema = (s: z.ZodType) =>
  z.toJSONSchema(s, { io: "output", unrepresentable: "any", target: "draft-2020-12" });
const input = (s: z.ZodType) =>
  z.toJSONSchema(s, { io: "input", unrepresentable: "any", target: "draft-2020-12" });

const json = (s: z.ZodType, description = "OK") => ({
  description,
  content: { "application/json": { schema: schema(s) } },
});
const body = (s: z.ZodType) => ({ required: true, content: { "application/json": { schema: input(s) } } });
const error = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { error: { type: "string" } } } } },
});

const sessionId = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };
const datasetId = { name: "d", in: "path", required: true, schema: { type: "string", example: "dat1" } };
const assignmentId = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };
const byok = [
  {
    name: "x-llm-provider",
    in: "header",
    schema: {
      type: "string",
      enum: ["anthropic", "openai", "google", "groq", "mistral", "openrouter", "openai-compatible"],
    },
  },
  { name: "x-llm-model", in: "header", schema: { type: "string", example: "claude-sonnet-5-5" } },
  {
    name: "x-llm-key",
    in: "header",
    schema: { type: "string" },
    description: "Your provider key. Never stored in readable form.",
  },
  {
    name: "x-llm-base-url",
    in: "header",
    schema: { type: "string", format: "uri" },
    description: "openai-compatible only (https).",
  },
];
const manageToken = { name: "x-manage-token", in: "header", required: true, schema: { type: "string" } };

export function openApiDocument(version: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Narrata API",
      version,
      summary: "Business story to linked relational datasets, with proof the story is in the data.",
      description:
        "Jobs that call an LLM (creating a session, approve, what-if, detective, artifact edits) use your own key, sent in the x-llm-* headers. Without them only recorded examples replay. Events stream as Server-Sent Events.",
      license: { name: "Open source", url: "https://github.com/H7KZ/Narrata" },
    },
    servers: [{ url: "/api", description: "This deployment" }],
    tags: [
      { name: "Sessions", description: "A story, its agents' artifacts and the datasets generated from it." },
      { name: "Datasets", description: "Tables, evidence, dashboard, detective and exports of one dataset." },
      { name: "Teaching", description: "Assignments over a dataset; students submit findings." },
      { name: "Meta", description: "Health and the gallery." },
    ],
    paths: {
      "/health": { get: { tags: ["Meta"], summary: "Liveness", responses: { 200: { description: "OK" } } } },
      "/gallery": {
        get: {
          tags: ["Meta"],
          summary: "Curated read-only example sessions",
          responses: { 200: json(z.object({ items: z.array(GalleryItem) })) },
        },
      },
      "/sessions": {
        post: {
          tags: ["Sessions"],
          summary: "Start a story (agents draft the model and timeline)",
          parameters: byok,
          requestBody: body(SessionInput),
          responses: {
            201: json(z.object({ sessionId: z.string() }), "Created"),
            400: error("Invalid input or BYOK headers"),
            429: error("Too many jobs or requests"),
          },
        },
      },
      "/sessions/{id}": {
        get: {
          tags: ["Sessions"],
          summary: "Session state",
          parameters: [sessionId],
          responses: { 200: json(SessionState), 404: error("Not found") },
        },
      },
      "/sessions/{id}/commands": {
        post: {
          tags: ["Sessions"],
          summary: "Approve, edit, what-if, detect, resume or cancel",
          parameters: [sessionId, ...byok],
          requestBody: body(SessionCommand),
          responses: {
            202: json(z.object({ ok: z.literal(true), seq: z.number() }), "Accepted"),
            409: error("A job is already running"),
            422: error("Rejected before any job started ({path,message}[] in errors)"),
          },
        },
      },
      "/sessions/{id}/events": {
        get: {
          tags: ["Sessions"],
          summary: "Server-Sent Events (Last-Event-ID or ?after= replays)",
          parameters: [sessionId, { name: "after", in: "query", schema: { type: "integer" } }],
          responses: {
            200: {
              description: "text/event-stream of SessionEvent",
              content: { "text/event-stream": { schema: schema(SessionEvent) } },
            },
          },
        },
      },
      "/sessions/{id}/datasets/{d}/tables": {
        get: {
          tags: ["Datasets"],
          summary: "Observed tables",
          parameters: [sessionId, datasetId],
          responses: { 200: json(z.object({ tables: z.array(TableInfo) })) },
        },
      },
      "/sessions/{id}/datasets/{d}/tables/{t}": {
        get: {
          tags: ["Datasets"],
          summary: "First rows of a table (limit 1–200)",
          parameters: [
            sessionId,
            datasetId,
            { name: "t", in: "path", required: true, schema: { type: "string" } },
            { name: "limit", in: "query", schema: { type: "integer" } },
          ],
          responses: { 200: json(TablePreview) },
        },
      },
      "/sessions/{id}/datasets/{d}/evidence": {
        get: {
          tags: ["Datasets"],
          summary: "SQL hypotheses and standard series",
          parameters: [sessionId, datasetId],
          responses: { 200: json(DatasetEvidence) },
        },
      },
      "/sessions/{id}/datasets/{d}/dashboard": {
        get: {
          tags: ["Datasets"],
          summary: "Automatic dashboard (A2UI subtree + data)",
          parameters: [sessionId, datasetId],
          responses: {
            200: json(
              z.object({
                dashboard: z.object({
                  components: z.array(z.record(z.string(), z.unknown())),
                  dataModel: DashboardData,
                }),
              }),
            ),
          },
        },
      },
      "/sessions/{id}/datasets/{d}/compare/{other}": {
        get: {
          tags: ["Datasets"],
          summary: "Metric differences against another dataset",
          parameters: [
            sessionId,
            datasetId,
            { name: "other", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: { 200: json(z.object({ diff: z.array(MetricDiff) })) },
        },
      },
      "/sessions/{id}/datasets/{d}/detective": {
        get: {
          tags: ["Datasets"],
          summary: "Blind detective result (null until run)",
          parameters: [sessionId, datasetId],
          responses: { 200: json(z.object({ result: DetectiveResult.nullable() })) },
        },
      },
      "/sessions/{id}/datasets/{d}/export": {
        get: {
          tags: ["Datasets"],
          summary: "Download the observed tables",
          parameters: [
            sessionId,
            datasetId,
            { name: "format", in: "query", schema: { type: "string", enum: [...EXPORT_FORMATS] } },
          ],
          responses: { 200: { description: "File attachment" } },
        },
      },
      "/assignments": {
        post: {
          tags: ["Teaching"],
          summary: "Create an assignment (returns the secret manage token once)",
          requestBody: body(AssignmentCreate),
          responses: { 201: json(AssignmentCreated, "Created") },
        },
      },
      "/assignments/{id}": {
        get: {
          tags: ["Teaching"],
          summary: "Assignment as students see it",
          parameters: [assignmentId],
          responses: { 200: json(AssignmentPublic) },
        },
        delete: {
          tags: ["Teaching"],
          summary: "Delete (lecturer)",
          parameters: [assignmentId, manageToken],
          responses: { 204: { description: "Deleted" }, 403: error("Wrong token") },
        },
      },
      "/assignments/{id}/submissions": {
        post: {
          tags: ["Teaching"],
          summary: "Submit findings (scored against the hidden story)",
          parameters: [assignmentId],
          requestBody: body(SubmissionCreate),
          responses: {
            201: json(SubmissionResult, "Created"),
            409: error("The story is revealed; submissions are closed"),
          },
        },
      },
      "/assignments/{id}/manage": {
        get: {
          tags: ["Teaching"],
          summary: "Story and submissions (lecturer)",
          parameters: [assignmentId, manageToken],
          responses: { 200: json(AssignmentManage), 403: error("Wrong token") },
        },
      },
    },
  };
}
