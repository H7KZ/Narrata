/** Progress events for the UI timeline. The contract lives in `@narrata/schema/artifacts`. */
import type { CascadeEvent } from "@narrata/schema/artifacts";

export type { CascadeEvent };
export type OnEvent = (e: CascadeEvent) => void;
