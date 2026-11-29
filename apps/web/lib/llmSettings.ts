/**
 * The user's own LLM key (BYOK, docs/decisions.md "Productization"). Lives only in this browser:
 * sessionStorage by default (gone when the tab closes), localStorage when the user opts in to
 * "remember". It is sent with requests that start LLM work and never stored by the server.
 */
import { useSyncExternalStore } from "react";

export const PROVIDERS = [
  {
    id: "anthropic",
    label: "Anthropic",
    models: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"],
  },
  { id: "openai", label: "OpenAI", models: ["gpt-5", "gpt-5-mini"] },
  { id: "google", label: "Google Gemini", models: ["gemini-2.5-pro", "gemini-2.5-flash"] },
  { id: "mistral", label: "Mistral", models: ["mistral-large-latest", "mistral-medium-latest"] },
  { id: "groq", label: "Groq", models: ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"] },
  { id: "openrouter", label: "OpenRouter", models: ["anthropic/claude-sonnet-5-5", "openai/gpt-5"] },
  { id: "openai-compatible", label: "Vlastní (OpenAI-kompatibilní)", models: [] },
] as const;

export type ProviderId = (typeof PROVIDERS)[number]["id"];

export interface LlmSettings {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string;
  /** true = localStorage (survives the browser closing), false = this tab only. */
  remember: boolean;
}

const KEY = "narrata.llm";
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: LlmSettings | null } = { raw: null, value: null };

function storageRaw(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(KEY) ?? window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): LlmSettings | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<LlmSettings>;
    if (!v.provider || !PROVIDERS.some((p) => p.id === v.provider) || !v.model || !v.apiKey) return null;
    return {
      provider: v.provider,
      model: v.model,
      apiKey: v.apiKey,
      ...(v.baseUrl ? { baseUrl: v.baseUrl } : {}),
      remember: v.remember === true,
    };
  } catch {
    return null;
  }
}

export function readLlmSettings(): LlmSettings | null {
  const raw = storageRaw();
  if (raw !== cached.raw) cached = { raw, value: parse(raw) };
  return cached.value;
}

export function saveLlmSettings(s: LlmSettings): void {
  const raw = JSON.stringify(s);
  window.sessionStorage.removeItem(KEY);
  window.localStorage.removeItem(KEY);
  (s.remember ? window.localStorage : window.sessionStorage).setItem(KEY, raw);
  for (const fn of listeners) fn();
}

export function clearLlmSettings(): void {
  window.sessionStorage.removeItem(KEY);
  window.localStorage.removeItem(KEY);
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) fn();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** Current settings, re-rendering when they change (also in other tabs for remembered keys). */
export function useLlmSettings(): LlmSettings | null {
  return useSyncExternalStore(subscribe, readLlmSettings, () => null);
}

/** Headers for requests that may start LLM work. No key = the server replays recordings only. */
export function llmHeaders(): Record<string, string> {
  const s = readLlmSettings();
  if (!s) return {};
  return {
    "x-llm-provider": s.provider,
    "x-llm-model": s.model,
    "x-llm-key": s.apiKey,
    ...(s.baseUrl ? { "x-llm-base-url": s.baseUrl } : {}),
  };
}

/** "sk-ant-…a1b2" for display; never render a full key. */
export function maskKey(key: string): string {
  return key.length <= 8 ? "••••" : `${key.slice(0, 4)}…${key.slice(-4)}`;
}
