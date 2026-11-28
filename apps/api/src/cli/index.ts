/**
 * CLI entry: `pnpm <command> ...` from the repo root (see root package.json).
 *   gen <scenario.json> [--seed N] [--scale X]
 *   cascade "<story>" "<company>"
 *   evidence <db> | detective <db> | compare <dbA> <dbB>
 *   migrate               (apply database migrations)
 */
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createLlm } from "@narrata/llm";
import { runCascade, storyGate } from "@narrata/agents";
import { loadConfig } from "../config";
import { dataerPort } from "../adapters/dataer";
import { DiskCache } from "@narrata/llm";
import { llmFactory } from "../adapters/llm";
import { createDb } from "../db/client";
import { migrate } from "../db/migrations";
import { gen } from "./gen";
import { compareCmd, detectiveCmd, evidenceCmd } from "./inspect";

const [command, ...rest] = process.argv.slice(2);
const cfg = loadConfig();
/** The CLI runs with the server env keys (LLM_MODEL, provider keys) and the disk cache. */
const cliLlm = llmFactory({ cache: new DiskCache(cfg.recordingsDir), recordingsDir: cfg.recordingsDir });

async function main(): Promise<number> {
  switch (command) {
    case "gen": {
      const { positionals, values } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { seed: { type: "string" }, scale: { type: "string" } },
      });
      const file = positionals[0];
      if (!file) return usage("gen <scenario.json> [--seed N] [--scale X]");
      const res = await gen({
        file: resolve(cfg.root, file),
        outDir: resolve(cfg.root, "out"),
        ...(values.seed === undefined ? {} : { seed: Number(values.seed) }),
        ...(values.scale === undefined ? {} : { scale: Number(values.scale) }),
      });
      return res.ok ? 0 : 1;
    }
    case "cascade": {
      const { positionals, values } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { run: { type: "string" } },
      });
      const [story, company] = positionals;
      if (!story || !company) return usage('cascade "<story>" "<company>" [--run <runId>]');
      // --run <id> resumes an existing run: hand-edited artifacts are kept, later steps recomputed
      const runId = values.run ?? `run-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      const res = await runCascade(
        { story, company },
        {
          llm: createLlm(),
          runsDir: resolve(cfg.root, "runs"),
          runId,
          verify: storyGate,
          onEvent: (e) => {
            if (e.type === "step.done") console.log(`${e.step}: ${e.cached ? "cached" : "done"}`);
            else if (e.type === "loop.iteration")
              console.log(`${e.step} #${e.n}: ${e.ok ? "ok" : `${e.feedback.length} errors`}`);
            else if (e.type === "log") console.log(e.message);
          },
        },
      );
      console.log(`artifacts in ${res.dir}`);
      return 0;
    }
    case "evidence": {
      const { positionals, values } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { scenario: { type: "string" } },
      });
      const db = positionals[0];
      if (!db) return usage("evidence <db> [--scenario <scenario.json>]");
      const ok = await evidenceCmd(dataerPort(cliLlm), resolve(cfg.root, db), {
        ...(values.scenario === undefined ? {} : { scenario: resolve(cfg.root, values.scenario) }),
      });
      return ok ? 0 : 1;
    }
    case "compare": {
      const [a, b] = rest;
      if (!a || !b) return usage("compare <dbA> <dbB>");
      await compareCmd(dataerPort(cliLlm), resolve(cfg.root, a), resolve(cfg.root, b));
      return 0;
    }
    case "detective": {
      const [db] = rest;
      if (!db) return usage("detective <db>");
      await detectiveCmd(dataerPort(cliLlm), resolve(cfg.root, db));
      return 0;
    }
    case "migrate": {
      const handle = createDb(cfg.databaseUrl);
      try {
        const applied = await migrate(handle.db as never);
        console.log(applied.length ? `applied: ${applied.join(", ")}` : "up to date");
      } finally {
        await handle.close();
      }
      return 0;
    }
    default:
      return usage("<gen|cascade|evidence|detective|compare|migrate> ...");
  }
}

function usage(text: string): number {
  console.error(`usage: pnpm ${text}`);
  return 64;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
