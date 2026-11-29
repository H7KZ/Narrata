"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { PHRASE_MS, phraseAt } from "../../lib/chat/phrases";
import { StoryLoader } from "../brand/StoryLoader";

/** "The machine is working": fixed step label + rotating phrase (principle 4). */
export function Thinking({ step, onCancel }: { step: string; onCancel?: (() => void) | undefined }) {
  const tc = useTranslations("common");
  // start where the clock is, so each new step does not open with the same phrase
  const [tick, setTick] = useState(() => Math.floor(Date.now() / PHRASE_MS));
  useEffect(() => {
    const t = setInterval(() => {
      setTick((n) => n + 1);
    }, PHRASE_MS);
    return () => {
      clearInterval(t);
    };
  }, []);
  return (
    <div className="thinking" aria-live="polite">
      <StoryLoader size={32} label={step} />
      <span>
        <strong>{step}</strong>
        <span key={tick} className="phrase" suppressHydrationWarning>
          {phraseAt(tick)}
        </span>
      </span>
      {onCancel && (
        <button type="button" className="thinking-cancel" onClick={onCancel}>
          {tc("cancel")}
        </button>
      )}
    </div>
  );
}
