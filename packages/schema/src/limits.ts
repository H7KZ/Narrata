/**
 * Hard resource limits of a hosted Narrata instance (docs/decisions.md, "Productization").
 * Enforced at every boundary: API input (zod), compiler (scenario shape), engine (rows), SQL sandbox.
 */
export const LIMITS = {
  /** Characters of the free-text story a user types. */
  storyChars: 4000,
  /** Characters of the company description. */
  companyChars: 1000,
  /** Characters of a what-if question. */
  questionChars: 1000,
  /** Scenario period length in days, both ends included (3 years). */
  periodDays: 1096,
  /** Distinct tables a scenario may produce. */
  tables: 40,
  /** Rows across all generated tables of one dataset. */
  rows: 2_000_000,
  /** Upper bound of `meta.scale`. */
  scale: 10,
  /** Wall clock limit of one SQL statement in the sandbox, ms. */
  sqlTimeoutMs: 5000,
  /** DuckDB memory limit of the SQL sandbox. */
  sqlMemory: "512MB",
} as const;
