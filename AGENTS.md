# AGENTS.md — Narrata

Production product (ex Story2Data, 4FIS Hackathon 2026). Decisions: `docs/decisions.md` (start with
"Productization"). Contract and engine semantics: `SPEC.md` sections 2 and 4.

## What this is

Generator of linked relational datasets in which a business story is causally encoded in the records.
Pipeline: LLM agents A1–A5 (user's own key) → `scenario.json` → deterministic engine → DuckDB (temporary)
→ Parquet blobs in Postgres → evidence / dashboard / detective / compare / Výuka → Next.js UI.

## Monorepo map (pnpm + Turborepo)

| Workspace             | What                                                                                    | May import                             |
| --------------------- | --------------------------------------------------------------------------------------- | -------------------------------------- |
| `packages/schema`     | zod contract, **single source of truth** (scenario, evidence, api, dashboard, teaching) | nothing internal                       |
| `packages/llm`        | the only LLM entry point: providers, BYOK credentials, SSRF guard, cache                | —                                      |
| `packages/test-utils` | fixtures, temp dirs, `fakeGenerate` (tests only)                                        | —                                      |
| `packages/engine`     | compiler (`src/compiler`) + pure deterministic engine (`src/engine`)                    | `schema`                               |
| `packages/analytics`  | DuckDB compute: store, evidence, dashboard, detective, exports, Parquet pack/unpack     | `schema`, `llm`                        |
| `packages/agents`     | agents A1–A5, what-if, repair loops, `RunDir`                                           | `schema`, `llm`, `engine`, `analytics` |
| `apps/api`            | Hono REST + SSE (`src/server.ts`) and the job worker (`src/worker.ts`), Postgres        | everything                             |
| `apps/web`            | Next.js UI, talks to the API over REST                                                  | **type-only** from `api`               |

Boundaries are enforced by `eslint.config.js` and `.dependency-cruiser.cjs`: fix the design, don't silence them.

## Architecture rules

- **Postgres is the only store.** No state on local disk: DuckDB files exist only in temp dirs while a
  step runs. Schema changes are add-only migrations in `apps/api/src/db/migrations.ts` (never edit an
  applied one; rollback-safe). Use `json`, not `jsonb`, wherever key order matters (scenarios).
- **API is stateless, the worker runs jobs** (queue on Postgres, SKIP LOCKED, heartbeat, NOTIFY).
- **BYOK**: keys come in `x-llm-*` headers, are sealed (AES-256-GCM) in `job_secrets` only while a job
  runs and deleted after. Never log a key, never put one in a URL, never write one in plain text.
- **Custom LLM endpoints never touch the shared cache** and go through `guardedFetch` (SSRF guard).
- **Zod contract JSON schemas are LLM cache keys.** Tightening a schema the agents see invalidates every
  recording; put resource limits in the compiler instead. CI replays the recordings (`pnpm evals`).
- **Students never see a session id** (it exposes the story); Výuka routes address assignments only.
- Every user-visible string goes through next-intl (`apps/web/messages/{cs,en}.json`, parity tested).

## Git workflow

- Trunk `main`; every change through a PR with green CI (`verify.yml`), squash merge.
- Branches `feat/…`, `fix/…`, `chore/…`. Rebase on `origin/main` before pushing.
- `.cache/llm/` is regenerated, not hand-merged. Never commit `.env`, `out/`, `data/`.

## Agent autonomy

Agents may edit code and tests on their branch, run `pnpm verify:fast` and targeted tests, and commit.
Ask first before: pushing to `main`, anything that calls a paid LLM API (agents never spend the owner's
key: new recordings are authored by hand through the cache), touching secrets or production. Agents must
not read `.env` files (denied in `.claude/settings.json`).

## Commands

```
make up                      # local Postgres (docker-compose.local.yml)
pnpm dev                     # API + worker :4000 + UI :3000
pnpm verify:fast             # boundaries + typecheck + lint + unit tests — after every change
pnpm verify                  # format + boundaries + lint + typecheck + all tests + build — before a PR
pnpm test:e2e                # Playwright (own ports 4310/3310, fake services, TEST_DATABASE_URL)
pnpm evals                   # replay agent recordings offline
pnpm --filter @narrata/api cli migrate | gen <scenario.json> | cascade "<story>" "<company>"
```

## Hard rules (never violate)

1. **LLM never produces data rows or code.** Only scenario config / artifacts validated by zod.
2. **Engine (`packages/engine/src/engine/`) is pure and deterministic.** No `Math.random`, `Date.now`, `new Date()` without explicit arguments, fs, network, or LLM imports (eslint-enforced). Randomness only via `rng.ts` streams derived from `hash(seed, processId)`.
3. **Story only through curves on parameters.** Never write outcome metrics directly; they must emerge from the process chain.
4. **Every derived record carries FKs to its source.** Referential integrity is tested after every run.
5. **`analytics/src/evidence` and `analytics/src/detective` read only DuckDB.** Never import the scenario there (only `@narrata/schema/evidence|detective|run`, never the `@narrata/schema` barrel). LLM-written SQL (expectations, detective) runs ONLY on a sandbox DB: `exportSandbox()` + `openSandbox()` (main tables only, read-only, no external access, config locked). SQL keyword filters are not a security boundary.
6. **`packages/schema` is the single source of truth.** Change the contract there first, then compiler, then engine. Never define parallel types elsewhere; use `z.infer`.
7. **All LLM calls go through `@narrata/llm`** (disk cache keyed by model+instructions+prompt+schema). Demo must run offline from cache (`LLM_OFFLINE=1`).
8. **Never commit** `.env`, `out/`. Do commit `.cache/llm/` entries used for the demo.
9. **Engine faker:** never the global `faker`; use `new Faker({ locale })` seeded from the process RNG stream (eslint-enforced).

## Conventions

- TypeScript strict (+ `noUncheckedIndexedAccess`), no `any`, ESM, named exports, `import type` for types.
- Validate at boundaries (`Schema.parse`) — file load, LLM output, API input, env.
- Compiler errors are `{ path, message }[]` — they are fed back to agent A5, so messages must say what is wrong AND what is valid.
- Identifiers and code in English; user-facing UI text and generated data in Czech (`cs-CZ`).
- Dates are ISO `YYYY-MM-DD` in the contract; the engine works with integer day indices (`engine/days.ts`). Curve segments: `start` inclusive, `end` exclusive.
- Process ids and table names are snake_case (`Ident`); record ids are `<process_id>-000001`, entity ids `<idPrefix>-001`.
- Several processes may write the same table (same visibility); `writeRun` concatenates them, missing columns become NULL.
- Keep files small; one process type per file in `packages/engine/src/engine/processes/`.
- No new dependencies without a clear reason.

## TDD workflow

1. Pick the next `it.todo` (engine backlog: `packages/engine/tests/unit/engine.test.ts`, golden: `tests/golden/`).
2. Turn it into a failing test → minimal code → green → refactor. Keep `pnpm test:watch` running.
3. Test folders per workspace:
   - `tests/unit/` — pure, no I/O, fast (part of `verify:fast` and the agent hook)
   - `tests/integration/` — real DuckDB / filesystem / in-process HTTP
   - `tests/property/` — fast-check invariants (determinism, isolation, integrity)
   - `tests/golden/` — pinned table hashes for reference scenarios
   - `tests/evals/` — LLM agent evals (cascade only, `pnpm evals`)
   - `apps/web/tests/e2e/` — Playwright smoke
4. Never use the network in unit tests: inject `fakeGenerate` from `@narrata/test-utils` into `createLlm`.

## Definition of done (for coding agents)

- [ ] A test proves the change (new or updated), and it failed before the change.
- [ ] `pnpm verify:fast` is green. The pre-commit hook (`.husky/pre-commit`) runs it on every commit, and the Claude Code Stop hook in `.claude/settings.json` blocks finishing otherwise. Agents must not use `--no-verify`.
- [ ] Contract changes started in `packages/schema` and the compiler validates them.
- [ ] Before opening or updating the PR: `pnpm verify` is green.
- [ ] If you touched prompts: `pnpm evals` (offline) still passes; re-record with `EVAL_LIVE=1` if the cache key changed.

## Verification for LLM agents (cascade)

Gates per eval case (`packages/agents/tests/evals/`):

1. every artifact 01–05 validates (zod, enforced by `@narrata/llm`),
2. `05_scenario.json` compiles,
3. expectations pass at `--seed 42` and ≥ 4/5 seeds of 1..5,
4. detective recall ≥ 0.6 vs `truth.story_points`.

## How to add things

**New FieldGen / Cond / process type:** add to the zod union in `packages/schema/src/scenario.ts` → handle in `packages/engine/src/compiler/validate.ts` (reference checks) → implement in `packages/engine/src/engine/` → unit test with a fixed seed.

**New scenario:** add `scenarios/<id>.json`; it must compile, pass `pnpm gen` and all its `expectations`. Add it to the golden tests.

**New agent step:** artifact schema in `packages/schema/src/artifacts.ts`, function in `packages/agents/src/steps.ts` (or `aN_*.ts`) returning the parsed object, register in `cascade.ts` (writes `runs/<runId>/NN_name.json`), unit test with `fakeGenerate`.

**New demo case (UI `?demo`):** `scenarios/<id>.json` + `scenarios/demo/<id>.json`, then `pnpm demo:record <id>`, golden hashes, commit `apps/web/public/demo/` with it. Details: `docs/demo-data.md`.

**New API route:** `apps/api/src/routes/<name>.ts` returning a chained `Hono` (keeps the client typed), mount in `app.ts`, integration test with `testClient`.

## Required tests

- **Determinism:** same scenario + seed → identical table hashes.
- **Stream isolation:** changing one curve's parameter leaves tables of unrelated processes identical.
- **Integrity:** every FK resolves; no negative flow if `min: 0`.
- **Story:** all `expectations` of `supplier_delay` pass at `--seed 42` and at least 4/5 seeds of 1..5.

## Known gotchas

Short list of mistakes that already happened or are easy to make. Full list: `docs/gotchas.md`. Add an entry there when something bites twice.

- Importing the `@narrata/schema` barrel from `analytics/src/evidence` or `analytics/src/detective` breaks the isolation rule; import the subpath instead.
- `pnpm test:watch` runs all workspaces; for a single file use `pnpm vitest run <path>`.
- The Stop hook runs `pnpm verify:fast` after code changes; a red run blocks the agent from finishing.
