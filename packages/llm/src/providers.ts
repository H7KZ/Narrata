/**
 * LLM providers and per-request credentials (BYOK, docs/decisions.md "Productization").
 * A model id is always "<provider>:<model>" (it is part of the cache key). Credentials come from the
 * user per request; without them the provider's env key is used (CLI, local development).
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP } from "node:net";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createMistral } from "@ai-sdk/mistral";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { Agent, fetch as undiciFetch } from "undici";
import { z } from "zod";

export const PROVIDERS = [
  "anthropic",
  "openai",
  "google",
  "groq",
  "mistral",
  "openrouter",
  "openai-compatible",
] as const;
export const Provider = z.enum(PROVIDERS);
export type Provider = z.infer<typeof Provider>;

/** Groq and OpenRouter speak the OpenAI Chat Completions API. */
export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export const LlmCredentials = z
  .object({
    provider: Provider,
    apiKey: z.string().trim().min(1).max(512),
    /** Only for "openai-compatible" (Ollama, vLLM, a university endpoint): https URL of the /v1 root. */
    baseURL: z
      .url({ protocol: /^https?$/ })
      .max(512)
      .optional(),
  })
  .refine((c) => c.provider !== "openai-compatible" || c.baseURL !== undefined, {
    error: "openai-compatible needs a base URL",
    path: ["baseURL"],
  });
export type LlmCredentials = z.infer<typeof LlmCredentials>;

export function providerOf(modelId: string): string {
  return modelId.split(":")[0] ?? "";
}

const ENV_KEY: Partial<Record<Provider, string>> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  groq: "GROQ_API_KEY",
  mistral: "MISTRAL_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

/** "anthropic:claude-sonnet-5-5" → provider model instance, keyed by `creds` or the env key. */
export function resolveModel(id: string, creds?: LlmCredentials): LanguageModel {
  const provider = Provider.safeParse(providerOf(id));
  if (!provider.success) throw new Error(`Unknown LLM provider in "${id}"`);
  const name = id.slice(provider.data.length + 1);
  if (creds && creds.provider !== provider.data)
    throw new Error(`The key is for ${creds.provider}, but the model is ${provider.data}.`);
  const envName = ENV_KEY[provider.data];
  const apiKey = creds?.apiKey ?? (envName ? process.env[envName] : undefined);
  switch (provider.data) {
    case "anthropic":
      return createAnthropic({ apiKey })(name);
    case "openai":
      return createOpenAI({ apiKey })(name);
    case "google":
      return createGoogle({ apiKey })(name);
    case "mistral":
      return createMistral({ apiKey })(name);
    case "groq":
      return createOpenAI({ name: "groq", baseURL: GROQ_BASE_URL, apiKey }).chat(name);
    case "openrouter":
      return createOpenAI({ name: "openrouter", baseURL: OPENROUTER_BASE_URL, apiKey }).chat(name);
    case "openai-compatible": {
      const baseURL = creds?.baseURL ?? process.env.OPENAI_COMPATIBLE_BASE_URL;
      if (!baseURL) throw new Error("openai-compatible needs a base URL.");
      return createOpenAI({
        name: "openai-compatible",
        baseURL,
        apiKey: apiKey ?? process.env.OPENAI_COMPATIBLE_API_KEY,
        fetch: guardedFetch,
      }).chat(name);
    }
  }
}

// ---------- SSRF guard for user-supplied base URLs ----------

/** Reserved, private, loopback, link-local, CGNAT, benchmark, documentation, multicast and metadata ranges. */
const BLOCKED = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  BLOCKED.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 128],
  ["::1", 128],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const)
  BLOCKED.addSubnet(net, bits, "ipv6");

/** The 8 groups of an IPv6 address (a dotted IPv4 tail counts as two groups). */
function ipv6Groups(address: string): number[] | undefined {
  let s =
    address
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .split("%")[0] ?? "";
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s)?.[1];
  if (tail) {
    const [a = 0, b = 0, c = 0, d = 0] = tail.split(".").map(Number);
    s = `${s.slice(0, -tail.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", rest] = s.split("::");
  const left = head ? head.split(":") : [];
  const right = rest ? rest.split(":") : [];
  const fill = rest === undefined ? 0 : 8 - left.length - right.length;
  const groups = [...left, ...Array<string>(Math.max(fill, 0)).fill("0"), ...right].map((g) =>
    parseInt(g, 16),
  );
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff)
    ? groups
    : undefined;
}

/** IPv4 embedded in ::ffff:0:0/96 (mapped), ::/96 (compatible) or 64:ff9b::/96 (NAT64). */
function embeddedIpv4(groups: readonly number[]): string | undefined {
  const g = (i: number) => groups[i] ?? 0;
  const zeros5 = [0, 1, 2, 3, 4].every((i) => g(i) === 0);
  const mapped = zeros5 && g(5) === 0xffff;
  const compatible = zeros5 && g(5) === 0 && (g(6) !== 0 || g(7) > 1);
  const nat64 = g(0) === 0x64 && g(1) === 0xff9b && [2, 3, 4, 5].every((i) => g(i) === 0);
  if (!mapped && !compatible && !nat64) return undefined;
  return [g(6) >> 8, g(6) & 0xff, g(7) >> 8, g(7) & 0xff].join(".");
}

/** True for any address a user-supplied endpoint must not reach (and for anything that is not an IP). */
export function isPrivateAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, "");
  const v = isIP(bare);
  if (v === 4) return BLOCKED.check(bare, "ipv4");
  if (v === 6) {
    const groups = ipv6Groups(bare);
    if (!groups) return true;
    const v4 = embeddedIpv4(groups);
    if (v4) return BLOCKED.check(v4, "ipv4");
    return BLOCKED.check(groups.map((x) => x.toString(16)).join(":"), "ipv6");
  }
  return true;
}

/** Private targets are allowed only when the operator opts in (local Ollama in development). */
const allowPrivate = () => process.env.LLM_ALLOW_PRIVATE_BASE_URL === "1";

/** Rejects a base URL before any request: https only (unless private targets are allowed), no credentials in it. */
export function checkBaseUrl(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Base URL is not a valid URL.";
  }
  if (url.username || url.password) return "Base URL must not contain credentials.";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && allowPrivate()))
    return "Base URL must use https.";
  if (
    isIP(url.hostname.replace(/^\[|\]$/g, "")) &&
    isPrivateAddress(url.hostname.replace(/^\[|\]$/g, "")) &&
    !allowPrivate()
  )
    return "Base URL points to a private or internal address.";
  return undefined;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * DNS lookup that refuses private addresses. Used as the socket's lookup, so the address that is
 * checked is the address that is connected to (no DNS-rebinding window between check and connect).
 */
function guardedLookup(hostname: string, options: object, callback: LookupCallback): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) {
      callback(err, []);
      return;
    }
    const list = addresses;
    const bad = list.find((a) => isPrivateAddress(a.address));
    if (bad && !allowPrivate()) {
      const e: NodeJS.ErrnoException = new Error(`Refusing to connect to private address ${bad.address}`);
      e.code = "EPRIVATE";
      callback(e, []);
      return;
    }
    const all = (options as { all?: boolean }).all === true;
    if (all) {
      callback(null, list);
      return;
    }
    const first = list[0];
    if (!first) {
      callback(new Error(`No address for ${hostname}`), []);
      return;
    }
    callback(null, first.address, first.family);
  });
}

const guardedAgent = new Agent({ connect: { lookup: guardedLookup } });

const MAX_REDIRECTS = 3;

/**
 * fetch for user-supplied endpoints. Every hop (the URL and each redirect target) passes
 * `checkBaseUrl`, which rejects private IP literals; every DNS name is resolved by `guardedLookup`,
 * which rejects private addresses at connect time. Redirects are followed by hand for that reason.
 */
export const guardedFetch: typeof fetch = async (input, init) => {
  let url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  for (let hop = 0; ; hop++) {
    const problem = checkBaseUrl(url);
    if (problem) throw new Error(problem);
    const res = await undiciFetch(url, { ...(init as object), redirect: "manual", dispatcher: guardedAgent });
    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !location) return res as unknown as Response;
    if (hop >= MAX_REDIRECTS) throw new Error("Too many redirects from the LLM endpoint.");
    url = new URL(location, url).href;
  }
};
