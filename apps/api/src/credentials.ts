/**
 * BYOK credentials (docs/decisions.md "Productization"). The browser sends the user's provider, model
 * and key in headers with every request that starts an LLM job. The key is never logged and never
 * stored in plain text: the worker needs it while the job runs, so it is kept AES-256-GCM encrypted
 * in `job_secrets` (key from CREDENTIALS_SECRET) and deleted the moment the job ends.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { checkBaseUrl, LlmCredentials, Provider } from "@narrata/llm";

export const HEADERS = {
  provider: "x-llm-provider",
  model: "x-llm-model",
  key: "x-llm-key",
  baseUrl: "x-llm-base-url",
} as const;

/** What a job runs with: the user's model and key, or a replay of the recorded cache (gallery, demo). */
export const JobLlm = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("byok"),
    /** "<provider>:<model>" (cache key form). */
    model: z.string().min(3).max(200),
    credentials: LlmCredentials,
  }),
  z.object({ mode: z.literal("replay") }),
  /** Server env keys (local development and CLI only; disabled in production). */
  z.object({ mode: z.literal("env") }),
]);
export type JobLlm = z.infer<typeof JobLlm>;

export type CredentialsResult = { ok: true; llm: JobLlm } | { ok: false; message: string };

/**
 * Reads the BYOK headers. No provider header → replay (the recorded cache) or, when the server allows
 * env keys, env mode. A provider header without a key or model is an error, never a silent fallback.
 */
export function credentialsFromHeaders(
  header: (name: string) => string | undefined,
  opts: { allowEnvKeys: boolean },
): CredentialsResult {
  const provider = header(HEADERS.provider)?.trim();
  if (!provider) return { ok: true, llm: opts.allowEnvKeys ? { mode: "env" } : { mode: "replay" } };
  if (provider === "replay") return { ok: true, llm: { mode: "replay" } };
  const p = Provider.safeParse(provider);
  if (!p.success) return { ok: false, message: `Neznámý poskytovatel LLM "${provider}".` };
  const model = header(HEADERS.model)?.trim();
  if (!model) return { ok: false, message: "Chybí model (hlavička x-llm-model)." };
  if (!/^[\w./:@-]{1,200}$/.test(model)) return { ok: false, message: "Neplatný název modelu." };
  const baseURL = header(HEADERS.baseUrl)?.trim() || undefined;
  if (baseURL && p.data !== "openai-compatible")
    return {
      ok: false,
      message: "Vlastní adresu serveru lze zadat jen u OpenAI-kompatibilního poskytovatele.",
    };
  if (baseURL) {
    const problem = checkBaseUrl(baseURL);
    if (problem) return { ok: false, message: problem };
  }
  const creds = LlmCredentials.safeParse({ provider: p.data, apiKey: header(HEADERS.key) ?? "", baseURL });
  if (!creds.success)
    return { ok: false, message: creds.error.issues[0]?.message ?? "Neplatné přihlašovací údaje k LLM." };
  return { ok: true, llm: { mode: "byok", model: `${p.data}:${model}`, credentials: creds.data } };
}

/** 32-byte key from CREDENTIALS_SECRET (base64 or hex). */
export function parseSecret(raw: string): Buffer {
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("CREDENTIALS_SECRET must be 32 bytes (64 hex chars or base64).");
  return key;
}

export interface Sealed {
  ciphertext: Buffer;
  iv: Buffer;
  tag: Buffer;
}

export function seal(secret: Buffer, value: JobLlm): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

export function unseal(secret: Buffer, sealed: Sealed): JobLlm {
  const decipher = createDecipheriv("aes-256-gcm", secret, sealed.iv);
  decipher.setAuthTag(sealed.tag);
  const text = Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]).toString("utf8");
  return JobLlm.parse(JSON.parse(text));
}
