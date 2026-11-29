"use client";

import { CircleCheck, Eye, EyeOff, KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import { cn } from "../../lib/cn";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import {
  clearLlmSettings,
  maskKey,
  PROVIDERS,
  readLlmSettings,
  saveLlmSettings,
  useLlmSettings,
  type ProviderId,
} from "../../lib/llmSettings";
import { LocaleSwitch } from "../shell/controls";
import { Button } from "../ui/button";
import { Field, Input } from "../ui/field";
import { Select, Switch } from "../ui/primitives";

export function LlmSettingsForm() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const current = useLlmSettings();
  // initial form values from storage once (the hook value is null during SSR)
  const [initial] = useState(() => (typeof window === "undefined" ? null : readLlmSettings()));
  const [provider, setProvider] = useState<ProviderId>(initial?.provider ?? "anthropic");
  const [model, setModel] = useState(initial?.model ?? "claude-sonnet-5-5");
  const [apiKey, setApiKey] = useState(initial?.apiKey ?? "");
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? "");
  const [remember, setRemember] = useState(initial?.remember ?? false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];
  const compatible = provider === "openai-compatible";

  function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!model.trim() || !apiKey.trim() || (compatible && !baseUrl.trim())) {
      setError(t("invalid"));
      return;
    }
    if (compatible && !/^https:\/\//i.test(baseUrl.trim())) {
      setError(t("baseUrlHint"));
      return;
    }
    setError(null);
    saveLlmSettings({
      provider,
      model: model.trim(),
      apiKey: apiKey.trim(),
      ...(compatible ? { baseUrl: baseUrl.trim() } : {}),
      remember,
    });
    toast.success(t("saved"));
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
      <form onSubmit={submit} className="flex max-w-xl flex-col gap-5" noValidate>
        <p
          className={cn(
            "flex items-start gap-2.5 rounded-[var(--radius-panel)] border px-4 py-3 text-[15px]",
            current
              ? "border-teal/30 bg-teal-wash text-teal-strong"
              : "border-rule bg-surface-2 text-ink-soft",
          )}
          aria-live="polite"
        >
          {current ? (
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <KeyRound className="mt-0.5 size-4 shrink-0 text-slate" aria-hidden />
          )}
          {current
            ? t("current", {
                provider: PROVIDERS.find((p) => p.id === current.provider)?.label ?? current.provider,
                model: current.model,
                key: maskKey(current.apiKey),
              })
            : t("noKey")}
        </p>
        <Field id="provider" label={t("provider")}>
          <Select
            id="provider"
            value={provider}
            onValueChange={(v) => {
              const next = v as ProviderId;
              setProvider(next);
              setModel(PROVIDERS.find((p) => p.id === next)?.models[0] ?? "");
            }}
            options={PROVIDERS.map((p) => ({ value: p.id, label: p.label }))}
          />
        </Field>
        <Field id="model" label={t("model")} hint={t("modelHint")}>
          <Input
            id="model"
            list="model-suggestions"
            value={model}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setModel(e.target.value);
            }}
          />
          <datalist id="model-suggestions">
            {info.models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>
        {compatible && (
          <Field id="baseUrl" label={t("baseUrl")} hint={t("baseUrlHint")}>
            <Input
              id="baseUrl"
              type="url"
              inputMode="url"
              placeholder="https://"
              value={baseUrl}
              spellCheck={false}
              onChange={(e) => {
                setBaseUrl(e.target.value);
              }}
            />
          </Field>
        )}
        <Field id="apiKey" label={t("apiKey")} hint={t("apiKeyHint")}>
          <div className="relative">
            <Input
              id="apiKey"
              type={show ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              className="pr-11 font-mono"
              onChange={(e) => {
                setApiKey(e.target.value);
              }}
            />
            <button
              type="button"
              aria-label={show ? t("hide") : t("show")}
              className="absolute right-1 top-1 inline-flex size-8 items-center justify-center rounded-[var(--radius-control)] text-slate hover:text-ink"
              onClick={() => {
                setShow((v) => !v);
              }}
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
        <div className="flex items-start gap-3">
          <Switch id="remember" checked={remember} onCheckedChange={setRemember} />
          <label htmlFor="remember" className="text-[15px]">
            <span className="font-semibold text-ink">{t("remember")}</span>
            <span className="block text-slate">{t("rememberHint")}</span>
          </label>
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit">{tc("save")}</Button>
          {current && (
            <Button
              variant="secondary"
              onClick={() => {
                clearLlmSettings();
                setApiKey("");
                toast(t("cleared"));
              }}
            >
              <Trash2 />
              {t("clear")}
            </Button>
          )}
        </div>
      </form>
      <aside className="flex flex-col gap-8">
        <section>
          <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
            <ShieldCheck className="size-5 text-teal" aria-hidden />
            {t("privacyTitle")}
          </h2>
          <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-[15px] leading-relaxed text-ink-soft marker:text-fis">
            <li>{t("privacy1")}</li>
            <li>{t("privacy2")}</li>
            <li>{t("privacy3")}</li>
          </ul>
        </section>
        <section>
          <h2 className="text-lg font-bold text-ink">{t("appearance")}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <LocaleSwitch />
          </div>
        </section>
      </aside>
    </div>
  );
}
