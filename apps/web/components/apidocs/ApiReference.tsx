"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { apiUrl } from "../../lib/api";
import { cn } from "../../lib/cn";
import { CopyButton } from "../ui/copy";
import { Badge } from "../ui/primitives";

type Schema = {
  type?: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  description?: string;
  enum?: unknown[];
  format?: string;
  items?: Schema;
  maxLength?: number;
};
type Param = { name: string; in: string; required?: boolean; description?: string; schema?: Schema };
type Operation = {
  tags?: string[];
  summary?: string;
  parameters?: Param[];
  requestBody?: { content: Record<string, { schema: Schema }> };
  responses: Record<string, { description: string }>;
};
type Doc = {
  info: { title: string; version: string; description?: string };
  tags: { name: string; description: string }[];
  paths: Record<string, Record<string, Operation>>;
};

const METHOD: Record<string, string> = {
  get: "bg-teal-wash text-teal-strong",
  post: "bg-saffron-wash text-saffron-ink",
  put: "bg-surface-2 text-ink",
  delete: "bg-danger-wash text-danger",
};

const typeOf = (s?: Schema): string => {
  if (!s) return "";
  if (s.enum) return s.enum.map(String).join(" | ");
  const t = Array.isArray(s.type) ? s.type.join(" | ") : (s.type ?? "object");
  return s.format ? `${t} (${s.format})` : t === "array" && s.items ? `${typeOf(s.items)}[]` : t;
};

function Fields({ schema }: { schema: Schema }) {
  const props = Object.entries(schema.properties ?? {});
  if (!props.length) return null;
  return (
    <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1.5 text-sm">
      {props.map(([name, s]) => (
        <div key={name} className="contents">
          <dt className="font-mono text-xs text-ink">
            {name}
            {schema.required?.includes(name) && <span className="text-danger">*</span>}
          </dt>
          <dd className="text-xs text-ink-soft">
            <span className="font-mono text-slate">{typeOf(s)}</span>
            {s.maxLength ? <span className="text-slate"> · max {s.maxLength}</span> : null}
            {s.description ? <span className="block">{s.description}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Endpoint({ path, method, op }: { path: string; method: string; op: Operation }) {
  const t = useTranslations("apiDocs");
  const bodySchema = op.requestBody?.content["application/json"]?.schema;
  const params = (op.parameters ?? []).filter((p) => p.in !== "header" || p.name.startsWith("x-manage"));
  const byok = (op.parameters ?? []).some((p) => p.name === "x-llm-key");
  return (
    <article id={`${method}-${path}`} className="border-t border-rule py-5">
      <header className="flex flex-wrap items-center gap-3">
        <span
          className={cn(
            "rounded-[var(--radius-control)] px-2 py-0.5 font-mono text-xs font-semibold uppercase",
            METHOD[method],
          )}
        >
          {method}
        </span>
        <code className="font-mono text-sm text-ink">{path}</code>
        {byok && <Badge tone="story">BYOK</Badge>}
      </header>
      {op.summary && <p className="mt-2 text-sm text-ink-soft">{op.summary}</p>}
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        {params.length > 0 && (
          <section>
            <h4 className="text-xs font-medium text-slate">{t("parameters")}</h4>
            <ul className="mt-1.5 flex flex-col gap-1 text-xs">
              {params.map((p) => (
                <li key={`${p.in}-${p.name}`}>
                  <code className="font-mono text-ink">{p.name}</code>{" "}
                  <span className="text-slate">
                    ({p.in}) {typeOf(p.schema)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {bodySchema && (
          <section>
            <h4 className="mb-1.5 text-xs font-medium text-slate">{t("body")}</h4>
            <Fields schema={bodySchema} />
          </section>
        )}
        <section>
          <h4 className="text-xs font-medium text-slate">{t("responses")}</h4>
          <ul className="mt-1.5 flex flex-col gap-1 text-xs">
            {Object.entries(op.responses).map(([code, r]) => (
              <li key={code}>
                <code className={cn("font-mono", code.startsWith("2") ? "text-teal" : "text-danger")}>
                  {code}
                </code>{" "}
                <span className="text-ink-soft">{r.description}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </article>
  );
}

const CURL = `curl -X POST https://narrata.jankominek.com/api/sessions \\
  -H "content-type: application/json" \\
  -H "x-llm-provider: anthropic" \\
  -H "x-llm-model: claude-sonnet-5-5" \\
  -H "x-llm-key: $ANTHROPIC_API_KEY" \\
  -d '{"company":"Síť 5 prodejen elektroniky","story":"Od března začne jeden dodavatel zpožďovat dodávky."}'`;

export function ApiReference() {
  const t = useTranslations("apiDocs");
  const q = useQuery({
    queryKey: ["openapi"],
    queryFn: async () => (await (await fetch(`${apiUrl()}/openapi.json`)).json()) as Doc,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-ink">{t("quickstart")}</h2>
          <p className="max-w-[70ch] text-sm leading-relaxed text-ink-soft">{t("quickstartBody")}</p>
          <div className="relative">
            <pre className="overflow-x-auto rounded-[var(--radius-panel)] bg-ink p-4 pr-28 font-mono text-xs leading-relaxed text-paper">
              {CURL}
            </pre>
            <CopyButton value={CURL} size="sm" className="absolute right-2 top-2" />
          </div>
          <p className="text-sm text-ink-soft">{t("events")}</p>
        </section>
        {q.data &&
          q.data.tags.map((tag) => {
            const ops = Object.entries(q.data.paths).flatMap(([path, methods]) =>
              Object.entries(methods)
                .filter(([, op]) => op.tags?.includes(tag.name))
                .map(([method, op]) => ({ path, method, op })),
            );
            if (!ops.length) return null;
            return (
              <section key={tag.name} id={tag.name} className="mt-12 scroll-mt-6">
                <h2 className="text-xl font-semibold text-ink">{tag.name}</h2>
                <p className="mt-1 text-sm text-slate">{tag.description}</p>
                <div className="mt-4">
                  {ops.map((o) => (
                    <Endpoint key={`${o.method}-${o.path}`} {...o} />
                  ))}
                </div>
              </section>
            );
          })}
        {q.isError && <p className="mt-8 text-sm text-danger">{t("error")}</p>}
      </div>
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <nav aria-label={t("contents")} className="flex flex-col gap-1 text-sm">
          {q.data?.tags.map((tag) => (
            <a
              key={tag.name}
              href={`#${tag.name}`}
              className="rounded-[var(--radius-control)] px-2 py-1 text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              {tag.name}
            </a>
          ))}
          <a
            href={`${apiUrl()}/openapi.json`}
            className="mt-3 px-2 text-sm font-medium text-teal hover:underline"
          >
            openapi.json
          </a>
          {q.data && <span className="px-2 text-xs text-slate">v{q.data.info.version}</span>}
        </nav>
      </aside>
    </div>
  );
}
