/** Sessions started in this browser (localStorage; the API has no session list). Newest first, max 30. */
import { useSyncExternalStore } from "react";

export type HistoryEntry = {
  id: string;
  company: string;
  story: string;
  createdAt: string;
};

const KEY = "narrata.sessions";
const MAX = 30;
const listeners = new Set<() => void>();
const EMPTY: HistoryEntry[] = [];
let cached: { raw: string | null | undefined; value: HistoryEntry[] } = { raw: undefined, value: EMPTY };

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadHistory(): HistoryEntry[] {
  const raw = storage()?.getItem(KEY) ?? null;
  if (raw === cached.raw) return cached.value;
  let value: HistoryEntry[] = EMPTY;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      value = Array.isArray(parsed)
        ? (parsed as HistoryEntry[]).filter((e) => typeof e.id === "string" && typeof e.company === "string")
        : EMPTY;
    } catch {
      value = EMPTY;
    }
  }
  cached = { raw, value };
  return value;
}

function write(next: HistoryEntry[]): HistoryEntry[] {
  storage()?.setItem(KEY, JSON.stringify(next));
  for (const fn of listeners) fn();
  return next;
}

export function remember(entry: HistoryEntry): HistoryEntry[] {
  return write([entry, ...loadHistory().filter((e) => e.id !== entry.id)].slice(0, MAX));
}

/** Removes the session from this browser's list only; it stays on the server until it expires. */
export function forget(id: string): HistoryEntry[] {
  return write(loadHistory().filter((e) => e.id !== id));
}

export function findEntry(id: string): HistoryEntry | undefined {
  return loadHistory().find((e) => e.id === id);
}

export function useHistory(): HistoryEntry[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    loadHistory,
    () => EMPTY,
  );
}

/** URL of a session in the studio. */
export const chatHref = (e: Pick<HistoryEntry, "id">) => `/studio?s=${encodeURIComponent(e.id)}`;
