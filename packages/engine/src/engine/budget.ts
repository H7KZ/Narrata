import { LIMITS } from "@narrata/schema/limits";
import { EngineError } from "./errors";

/**
 * Rows one run may produce across entities, process records and flow snapshots (LIMITS.rows).
 * Every producer takes from it before it allocates, so an oversized scenario fails fast with a
 * readable error instead of exhausting memory.
 */
export class RowBudget {
  private used = 0;

  constructor(readonly limit: number = LIMITS.rows) {}

  take(n: number, path: string): void {
    this.used += n;
    if (this.used > this.limit)
      throw new EngineError(
        path,
        `The scenario generates more than ${String(this.limit)} rows. Lower meta.scale, entity counts, arrival rates or the period.`,
      );
  }
}
