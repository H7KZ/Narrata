import { describe, expect, it } from "vitest";
import { z } from "zod";
import { makeTempDir } from "@narrata/test-utils";
import type { CacheEntry, LlmCache } from "@narrata/llm";
import { llmFactory } from "../../src/adapters/llm";

function memoryCache(): LlmCache & { entries: Map<string, CacheEntry> } {
  const entries = new Map<string, CacheEntry>();
  return {
    entries,
    get: (k) => entries.get(k),
    set: (e) => {
      entries.set(e.key, e);
    },
  };
}

describe("llmFactory cache trust", () => {
  it("a custom openai-compatible endpoint never reads or writes the shared cache", async () => {
    const tmp = makeTempDir();
    const shared = memoryCache();
    const llmFor = llmFactory({ cache: shared, recordingsDir: tmp.dir });
    const llm = llmFor({
      mode: "byok",
      model: "openai-compatible:m",
      credentials: { provider: "openai-compatible", apiKey: "k", baseURL: "https://127.0.0.1:1/v1" },
    });
    // the request itself fails (no server); what matters is that nothing reached the shared cache
    await expect(
      llm.object({ schemaName: "t", schema: z.object({ a: z.number() }), prompt: "p" }),
    ).rejects.toThrow();
    expect(shared.entries.size).toBe(0);
    tmp.cleanup();
  });

  it("replay mode is offline: a miss is an error, never a network call", async () => {
    const tmp = makeTempDir();
    const llm = llmFactory({ cache: memoryCache(), recordingsDir: tmp.dir })({ mode: "replay" });
    await expect(
      llm.object({ schemaName: "t", schema: z.object({ a: z.number() }), prompt: "p" }),
    ).rejects.toThrow(/no cache entry/);
    tmp.cleanup();
  });
});
