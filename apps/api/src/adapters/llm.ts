/**
 * Builds the `Llm` a job runs with.
 *
 * Cache trust: the shared Postgres cache is read by every user, so only outputs of first-party
 * provider endpoints are written to it. A custom OpenAI-compatible endpoint is controlled by whoever
 * supplied its URL and could return anything, so its calls neither read nor write the shared cache.
 * Replay mode (gallery, demo, no key) reads the recordings shipped with the image before Postgres.
 */
import { createLlm, DiskCache, LayeredCache, type CacheEntry, type Llm, type LlmCache } from "@narrata/llm";
import type { JobLlm } from "../credentials";

/** The model every recording in the gallery and demo was made with (all steps pinned to it). */
export const REPLAY_MODEL = "anthropic:claude-sonnet-5-5";

export type LlmFactory = (llm: JobLlm) => Llm;

/** Per-job memory cache: a retry inside one job may reuse an answer, nobody else sees it. */
function jobCache(): LlmCache {
  const entries = new Map<string, CacheEntry>();
  return {
    get: (key) => entries.get(key),
    set: (entry) => {
      entries.set(entry.key, entry);
    },
  };
}

export function llmFactory(opts: { cache: LlmCache; recordingsDir: string }): LlmFactory {
  const recordings = new DiskCache(opts.recordingsDir);
  const shared = new LayeredCache([opts.cache, recordings], opts.cache);
  const replay = new LayeredCache([recordings, opts.cache], opts.cache);
  return (llm) => {
    switch (llm.mode) {
      case "replay":
        return createLlm({ cache: replay, offline: true, model: REPLAY_MODEL, modelBySchema: {} });
      case "byok":
        return createLlm({
          // trust follows the endpoint: anything with a user-supplied URL stays out of the shared cache
          cache:
            llm.credentials.provider === "openai-compatible" || llm.credentials.baseURL !== undefined
              ? jobCache()
              : shared,
          offline: false,
          model: llm.model,
          modelBySchema: {},
          credentials: llm.credentials,
        });
      case "env":
        return createLlm({ cache: shared });
    }
  };
}
