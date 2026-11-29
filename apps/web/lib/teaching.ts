/**
 * Výuka client: REST calls and the lecturer's list of assignments in this browser. The manage token
 * lives in localStorage and in the manage link's #hash (never in a query string a server could log).
 */
import { useSyncExternalStore } from "react";
import type {
  AssignmentCreate,
  AssignmentCreated,
  AssignmentManage,
  AssignmentPublic,
  OwnSubmission,
  SubmissionCreate,
  SubmissionResult,
  SubmissionReview,
} from "@narrata/schema/teaching";
import type { TableInfo, TablePreview } from "@narrata/schema/evidence";
import { apiUrl } from "./api";
import { downloadFile } from "./download";

export type ApiError = { message: string; status?: number; errors?: { path: string; message: string }[] };

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${apiUrl()}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers as Record<string, string> | undefined) },
  });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as
    (T & { error?: string; errors?: ApiError["errors"] }) | null;
  if (!res.ok) {
    const err: ApiError = {
      message: body?.error ?? body?.errors?.[0]?.message ?? `HTTP ${String(res.status)}`,
      status: res.status,
      ...(body?.errors ? { errors: body.errors } : {}),
    };
    throw Object.assign(new Error(err.message), err);
  }
  return body as T;
}

export const teachingApi = {
  create: (input: AssignmentCreate) =>
    call<AssignmentCreated>("/assignments", { method: "POST", body: JSON.stringify(input) }),
  get: (id: string) => call<AssignmentPublic>(`/assignments/${encodeURIComponent(id)}`),
  tables: (id: string) => call<{ tables: TableInfo[] }>(`/assignments/${encodeURIComponent(id)}/tables`),
  preview: (id: string, table: string, limit = 200) =>
    call<TablePreview>(
      `/assignments/${encodeURIComponent(id)}/tables/${encodeURIComponent(table)}?limit=${String(limit)}`,
    ),
  exportUrl: (id: string, format: string) =>
    `${apiUrl()}/assignments/${encodeURIComponent(id)}/export?format=${format}`,
  submit: (id: string, input: SubmissionCreate) =>
    call<SubmissionResult>(`/assignments/${encodeURIComponent(id)}/submissions`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  manage: (id: string, token: string) =>
    call<AssignmentManage>(`/assignments/${encodeURIComponent(id)}/manage`, {
      headers: { "x-manage-token": token },
    }),
  reveal: (id: string, token: string, revealed: boolean) =>
    call<AssignmentPublic>(`/assignments/${encodeURIComponent(id)}/reveal`, {
      method: "POST",
      headers: { "x-manage-token": token },
      body: JSON.stringify({ revealed }),
    }),
  own: (id: string, sid: string, receipt: string) =>
    call<OwnSubmission>(`/assignments/${encodeURIComponent(id)}/submissions/${encodeURIComponent(sid)}`, {
      headers: { "x-receipt-token": receipt },
    }),
  review: (id: string, token: string, sid: string, review: SubmissionReview) =>
    call<SubmissionReview>(
      `/assignments/${encodeURIComponent(id)}/submissions/${encodeURIComponent(sid)}/review`,
      { method: "PUT", headers: { "x-manage-token": token }, body: JSON.stringify(review) },
    ),
  /** The token goes in a header, so the CSV is fetched and saved as a blob (never a URL with a secret). */
  downloadResults: (id: string, token: string) =>
    downloadFile(`${apiUrl()}/assignments/${encodeURIComponent(id)}/results.csv`, {
      headers: { "x-manage-token": token },
    }),
  remove: (id: string, token: string) =>
    call<undefined>(`/assignments/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "x-manage-token": token },
    }),
};

// ---------- lecturer's assignments in this browser ----------

export type OwnedAssignment = { id: string; title: string; token: string; createdAt: string };

const KEY = "narrata.assignments";
const listeners = new Set<() => void>();
const EMPTY: OwnedAssignment[] = [];
let cached: { raw: string | null | undefined; value: OwnedAssignment[] } = { raw: undefined, value: EMPTY };

export function loadOwned(): OwnedAssignment[] {
  if (typeof window === "undefined") return EMPTY;
  const raw = window.localStorage.getItem(KEY);
  if (raw === cached.raw) return cached.value;
  let value: OwnedAssignment[];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    value = Array.isArray(parsed)
      ? (parsed as OwnedAssignment[]).filter((a) => typeof a.id === "string" && typeof a.token === "string")
      : EMPTY;
  } catch {
    value = EMPTY;
  }
  cached = { raw, value };
  return value;
}

export function saveOwned(a: OwnedAssignment): void {
  const next = [a, ...loadOwned().filter((x) => x.id !== a.id)].slice(0, 50);
  window.localStorage.setItem(KEY, JSON.stringify(next));
  for (const fn of listeners) fn();
}

export function forgetOwned(id: string): void {
  window.localStorage.setItem(KEY, JSON.stringify(loadOwned().filter((x) => x.id !== id)));
  for (const fn of listeners) fn();
}

export function useOwned(): OwnedAssignment[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    loadOwned,
    () => EMPTY,
  );
}

export const studentLink = (id: string) =>
  `${typeof window === "undefined" ? "" : window.location.origin}/vyuka/a/${id}`;
export const manageLink = (id: string, token: string) =>
  `${typeof window === "undefined" ? "" : window.location.origin}/vyuka/spravovat/${id}#t=${encodeURIComponent(token)}`;

// ---------- student: receipt and draft in this browser ----------

/** Read and write localStorage without ever throwing (private mode, full quota, blocked storage). */
function readJson(key: string): unknown {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: the work simply is not kept
  }
}

export type Receipt = { id: string; token: string; at: string };
const receiptKey = (assignmentId: string) => `narrata.receipt.${assignmentId}`;

export const loadReceipt = (assignmentId: string): Receipt | null => {
  const r = readJson(receiptKey(assignmentId)) as Receipt | null;
  return r && typeof r.id === "string" && typeof r.token === "string" ? r : null;
};
export const saveReceipt = (assignmentId: string, r: Receipt | null) => {
  writeJson(receiptKey(assignmentId), r);
};

export type DraftFinding = { claim: string; start: string; affected: string };
export type Draft = { name: string; findings: DraftFinding[]; savedAt: string };
const draftKey = (assignmentId: string) => `narrata.draft.${assignmentId}`;

export const loadDraft = (assignmentId: string): Draft | null => {
  const d = readJson(draftKey(assignmentId)) as Draft | null;
  return d && typeof d.name === "string" && Array.isArray(d.findings) && d.findings.length > 0 ? d : null;
};
export const saveDraft = (assignmentId: string, d: Draft | null) => {
  writeJson(draftKey(assignmentId), d);
};
