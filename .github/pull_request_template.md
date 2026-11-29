## What and why

<!-- One or two sentences. Link the issue or SPEC section if relevant. -->

## Area

<!-- Which workspace(s): packages/schema, engine, analytics, agents, llm, apps/api, apps/web, deployment, ... -->

## Definition of done

- [ ] A test proves the change (new or updated); it failed before the change.
- [ ] `pnpm verify:fast` is green locally.
- [ ] `pnpm verify` is green locally.
- [ ] Contract change in `packages/schema`? It does not tighten what agents see (LLM cache keys), or recordings were re-authored.
- [ ] Prompts touched? `pnpm evals` (offline) still passes.
- [ ] No `.env`, `out/`, `data/` or unrelated generated files in the diff; migrations only add.
- [ ] Branch rebased on `main`; no force push used.

## Notes for reviewer

<!-- Anything non-obvious: trade-offs, what you deliberately did not do. -->

---

🤖 Generated with [Claude Code](https://claude.com/claude-code)
