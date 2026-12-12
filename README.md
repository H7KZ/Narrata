# Narrata

**Z příběhu firmy propojené tabulky. A důkaz, že se v nich ten příběh opravdu stal.**
Studentský projekt · FIS VŠE

Narrata turns a business story ("from March one supplier starts delivering late") into linked relational
data in which that story causally happened, and proves it: SQL hypotheses on an isolated copy of the data
and a blind detective that has to find the story without hints.

- **Generátor**: story → agents draft a causal model and an editable timeline → deterministic engine →
  dataset with evidence, automatic dashboard, tables, detective, what-if comparisons and exports
  (CSV, Parquet, Excel, DuckDB).
- **Galerie**: curated stories with real data, explorable without a key.
- **Výuka**: a lecturer turns a dataset into an assignment; students submit findings that are scored
  against the hidden story; the story is revealed when the lecturer decides.
- **API**: the same REST endpoints, documented as OpenAPI 3.1 (`/api/openapi.json`, `/api-docs`).
- **Bring your own key**: Anthropic, OpenAI, Google, Mistral, Groq, OpenRouter or any
  OpenAI-compatible server. The key stays in the browser; the server holds it encrypted only while a job runs.

## How it works

```mermaid
flowchart LR
    story["Story + company"] --> agents["Agents A1–A5<br/>(your LLM key)"]
    agents --> scenario[("scenario.json")]
    scenario --> engine["Deterministic engine<br/>seed → same data"]
    engine --> pg[("Postgres<br/>Parquet blobs")]
    pg --> evidence["Evidence<br/>SQL on a sandbox"]
    pg --> dashboard["Dashboard<br/>A2UI from the server"]
    pg --> detective["Blind detective"]
    pg --> teaching["Výuka<br/>scored submissions"]
```

Three rules hold everything together:

1. **The LLM writes only configuration**, never data rows or code.
2. **The engine is deterministic**: same scenario + seed ⇒ the same data.
3. **The story lives only in curves on parameters.** Outcomes (revenue, complaints) must emerge.

## Repository

| Path                 | What                                                                       |
| -------------------- | -------------------------------------------------------------------------- |
| `apps/web`           | Next.js 16 UI (design system, studio, gallery, Výuka, API docs, settings)  |
| `apps/api`           | Hono REST + SSE API **and** the worker (one image, two commands), Postgres |
| `packages/schema`    | zod contract, single source of truth                                       |
| `packages/engine`    | compiler + pure deterministic engine                                       |
| `packages/agents`    | LLM agents A1–A5, what-if                                                  |
| `packages/analytics` | DuckDB compute: evidence, dashboard, detective, exports, Parquet packing   |
| `packages/llm`       | the only LLM entry point: providers, BYOK, SSRF guard, cache               |
| `deployment/`        | production compose, toolkit, backups                                       |

## Develop

```sh
pnpm install
make up                  # Postgres 17 on 127.0.0.1:45432 (docker-compose.local.yml)
pnpm dev                 # API + worker :4000, UI :3000
pnpm verify:fast         # boundaries, typecheck, lint, unit tests
pnpm verify              # + format, all tests (needs Postgres), build
pnpm test:e2e            # Playwright: smoke, full flow, Výuka, screenshot review
pnpm evals               # replay the recorded agent runs offline
```

Without a key, only recorded examples replay (no LLM spend). Add your key in the app under
**Nastavení**, or for local development set `ALLOW_ENV_KEYS=1` and a provider key in `.env`.

## Deploy

Same pattern as the other H7KZ services: GHCR images, the pinned toolkit, Traefik on the shared VPS.
Production deploys by a manual **Deploy** run; there is no deployed development environment. Runbook:
[docs/deploy.md](docs/deploy.md).

## More

- [AGENTS.md](AGENTS.md): rules for contributors and coding agents
- [docs/decisions.md](docs/decisions.md): decisions log
- [SPEC.md](SPEC.md): the scenario contract and engine semantics
