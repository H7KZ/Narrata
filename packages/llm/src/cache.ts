import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface CacheEntry {
  key: string;
  model: string;
  schemaName: string;
  output: unknown;
}

/** Key = hash(model, instructions, prompt, JSON schema) — SPEC §2 rule 10. */
export function cacheKey(parts: {
  model: string;
  instructions: string;
  prompt: string;
  jsonSchema: unknown;
}): string {
  return createHash("sha256")
    .update(JSON.stringify([parts.model, parts.instructions, parts.prompt, parts.jsonSchema]))
    .digest("hex")
    .slice(0, 32);
}

/** Where recorded LLM outputs live. Sync or async, so the disk cache and Postgres share one interface. */
export interface LlmCache {
  get(key: string): CacheEntry | undefined | Promise<CacheEntry | undefined>;
  set(entry: CacheEntry): void | Promise<void>;
}

/**
 * Reads from each cache in order, writes to `write` only. The API reads Postgres first, then the
 * read-only recordings shipped in the image (gallery and demo replays), and records into Postgres.
 */
export class LayeredCache implements LlmCache {
  constructor(
    private readonly read: readonly LlmCache[],
    private readonly write: LlmCache,
  ) {}

  async get(key: string): Promise<CacheEntry | undefined> {
    for (const c of this.read) {
      const hit = await c.get(key);
      if (hit) return hit;
    }
    return undefined;
  }

  async set(entry: CacheEntry): Promise<void> {
    await this.write.set(entry);
  }
}

export class DiskCache implements LlmCache {
  /** `trace`: a file that gets the key of every hit appended (LLM_CACHE_TRACE), to commit only what a replay reads. */
  constructor(
    private readonly dir: string,
    private readonly trace?: string,
  ) {}

  private file(key: string): string {
    return join(this.dir, `${key}.json`);
  }

  get(key: string): CacheEntry | undefined {
    const f = this.file(key);
    if (!existsSync(f)) return undefined;
    try {
      const entry = JSON.parse(readFileSync(f, "utf8")) as CacheEntry;
      if (this.trace)
        appendFileSync(
          this.trace,
          `${key}
`,
        );
      return entry;
    } catch {
      return undefined; // corrupt entry = miss
    }
  }

  set(entry: CacheEntry): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.file(entry.key), `${JSON.stringify(entry, null, 2)}\n`);
  }
}
