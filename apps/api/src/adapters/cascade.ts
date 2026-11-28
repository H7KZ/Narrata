/** Cascade adapter: agents A1–A5 and what-if, with the job's LLM. */
import { runCascade, storyGate, whatIf } from "@narrata/agents";
import type { Ports } from "../ports";
import type { LlmFactory } from "./llm";

export function cascadePort(llmFor: LlmFactory): Ports["cascade"] {
  return {
    async run(input, { dir, runId, until, onEvent, signal, expectations, llm }) {
      await runCascade(input, {
        llm: llmFor(llm),
        dir,
        runId,
        until,
        onEvent,
        signal,
        // A5 is accepted only when the story shows in the data (engine + expectations + flat baseline)
        verify: storyGate,
        // hypotheses switched off in the story editor do not gate A5
        ...(expectations && { keepExpectations: expectations }),
      });
    },
    whatIf: (question, base, { onEvent, signal, llm }) =>
      whatIf(llmFor(llm), question, base, { onEvent, signal }),
  };
}
