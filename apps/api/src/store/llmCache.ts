/** LLM response cache in Postgres (`@narrata/llm` LlmCache). Entries expire after LLM_CACHE_TTL_DAYS. */
import { sql } from "kysely";
import type { CacheEntry, LlmCache } from "@narrata/llm";
import type { Db } from "../db/client";

export function pgLlmCache(db: Db): LlmCache & { prune(ttlDays: number): Promise<number> } {
  return {
    async get(key) {
      const r = await db
        .selectFrom("llm_cache")
        .select(["key", "model", "schema_name", "output"])
        .where("key", "=", key)
        .executeTakeFirst();
      return r
        ? ({ key: r.key, model: r.model, schemaName: r.schema_name, output: r.output } satisfies CacheEntry)
        : undefined;
    },
    async set(entry) {
      const output = JSON.stringify(entry.output);
      await db
        .insertInto("llm_cache")
        .values({ key: entry.key, model: entry.model, schema_name: entry.schemaName, output })
        .onConflict((oc) => oc.column("key").doUpdateSet({ output, created_at: sql`now()` }))
        .execute();
    },
    async prune(ttlDays) {
      const r = await db
        .deleteFrom("llm_cache")
        .where(sql<boolean>`created_at < now() - make_interval(days => ${ttlDays})`)
        .executeTakeFirst();
      return Number(r.numDeletedRows);
    },
  };
}
