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
  SubmissionCreate,
  SubmissionResult,
} from "@narrata/schema/teaching";
import type { TableInfo, TablePreview } from "@narrata/schema/evidence";
import { apiUrl } from "./api";

export type ApiError = { message: string; errors?: { path: string; message: string }[] };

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
