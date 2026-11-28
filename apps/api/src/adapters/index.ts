/** Real ports, with the services listed in API_FAKE swapped for deterministic fakes. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Scenario } from "@narrata/schema/scenario";
import type { ApiConfig } from "../config";
import type { Ports } from "../ports";
import { cascadePort } from "./cascade";
import { dataerPort } from "./dataer";
import { fakePorts } from "./fake";
import type { LlmFactory } from "./llm";
import { noiserPort } from "./noiser";

export function realPorts(llmFor: LlmFactory): Ports {
  return { cascade: cascadePort(llmFor), noiser: noiserPort(), dataer: dataerPort(llmFor) };
}

/**
 * Real ports, with the services listed in API_FAKE swapped for fakes seeded from
 * scenarios/supplier_delay.json (API_FAKE_DELAY_MS per step, so a UI can show progress).
 */
export function portsFor(
  cfg: Pick<ApiConfig, "fake" | "fakeDelayMs" | "scenariosDir">,
  llmFor: LlmFactory,
): Ports {
  const real = realPorts(llmFor);
  if (!cfg.fake.length) return real;
  const raw: unknown = JSON.parse(readFileSync(join(cfg.scenariosDir, "supplier_delay.json"), "utf8"));
  const fake = fakePorts({ scenario: Scenario.parse(raw), delayMs: cfg.fakeDelayMs }).ports;
  const pick = <K extends keyof Ports>(k: K): Ports[K] => (cfg.fake.includes(k) ? fake[k] : real[k]);
  return { cascade: pick("cascade"), noiser: pick("noiser"), dataer: pick("dataer") };
}
