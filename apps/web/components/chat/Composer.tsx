"use client";

import { ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type KeyboardEvent } from "react";

/** Chat input: Enter sends, Shift+Enter = new line. Quick replies live at the end of the thread. */
export function Composer({ disabled, onSend }: { disabled: boolean; onSend: (text: string) => void }) {
  const t = useTranslations("chat");
  const [text, setText] = useState("");
  const send = (value = text) => {
    const v = value.trim();
    if (!v || disabled) return;
    onSend(v);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };
  return (
    <div className="composer">
      <form
        className="composer-box"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label htmlFor="chat-input" className="sr-only">
          {t("message")}
        </label>
        <textarea
          id="chat-input"
          rows={1}
          placeholder={disabled ? t("working") : t("placeholder")}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onKeyDown={onKey}
        />
        <button type="submit" className="send" aria-label={t("send")} disabled={disabled || !text.trim()}>
          <ArrowUp className="size-[18px]" strokeWidth={2.5} aria-hidden />
        </button>
      </form>
    </div>
  );
}
