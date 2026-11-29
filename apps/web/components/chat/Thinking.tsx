"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { PHRASE_MS, phraseAt } from "../../lib/chat/phrases";
import { StoryLoader } from "../brand/StoryLoader";

/** "The machine is working": fixed step label + rotating phrase (principle 4). */
export function Thinking({
  step,
  onCancel,
  onSkip,
}: {
  step: string;
  onCancel?: (() => void) | undefined;
  onSkip?: (() => void) | undefined;
}) {
  const tc = useTranslations("common");
  const t = useTranslations("chat");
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
    <div className="thinking">
      <StoryLoader size={32} label={step} />
      <span>
        <strong>{step}</strong>
        <span key={tick} className="phrase" aria-hidden="true" suppressHydrationWarning>
          {phraseAt(tick)}
        </span>
      </span>
      {onSkip && (
        <button type="button" className="thinking-cancel" onClick={onSkip}>
          {t("skip")}
        </button>
      )}
      {onCancel && (
        <button type="button" className="thinking-cancel" onClick={onCancel}>
          {tc("cancel")}
        </button>
      )}
    </div>
  );
}
