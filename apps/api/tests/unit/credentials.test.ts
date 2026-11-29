import { describe, expect, it } from "vitest";
import { credentialsFromHeaders, parseSecret, seal, unseal } from "../../src/credentials";

const headers = (h: Record<string, string>) => (n: string) => h[n];

describe("credentialsFromHeaders", () => {
  it("no provider header: replay in production, env keys in development", () => {
    expect(credentialsFromHeaders(headers({}), { allowEnvKeys: false })).toEqual({
      ok: true,
      llm: { mode: "replay" },
    });
    expect(credentialsFromHeaders(headers({}), { allowEnvKeys: true })).toEqual({
      ok: true,
      llm: { mode: "env" },
    });
  });

  it("builds a BYOK model id in cache-key form", () => {
    const res = credentialsFromHeaders(
      headers({ "x-llm-provider": "openai", "x-llm-model": "gpt-5", "x-llm-key": "sk-1" }),
      { allowEnvKeys: false },
    );
    expect(res).toEqual({
      ok: true,
      llm: { mode: "byok", model: "openai:gpt-5", credentials: { provider: "openai", apiKey: "sk-1" } },
    });
  });

  it.each([
    [{ "x-llm-provider": "nope", "x-llm-model": "m", "x-llm-key": "k" }, /Neznámý/],
    [{ "x-llm-provider": "openai", "x-llm-key": "k" }, /model/],
    [{ "x-llm-provider": "openai", "x-llm-model": "m" }, /./],
    [{ "x-llm-provider": "openai", "x-llm-model": "bad model;", "x-llm-key": "k" }, /model/],
    [
      {
        "x-llm-provider": "openai-compatible",
        "x-llm-model": "m",
        "x-llm-key": "k",
        "x-llm-base-url": "https://10.0.0.1/v1",
      },
      /private/,
    ],
    [
      {
        "x-llm-provider": "openai",
        "x-llm-model": "m",
        "x-llm-key": "k",
        "x-llm-base-url": "https://x.cz/v1",
      },
      /OpenAI-kompatibiln/,
    ],
  ])("rejects %j", (h, msg) => {
    const res = credentialsFromHeaders(headers(h), { allowEnvKeys: false });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(msg);
  });
});

describe("seal / unseal", () => {
  const secret = parseSecret("b".repeat(64));

  it("round-trips and hides the key", () => {
    const llm = {
      mode: "byok" as const,
      model: "anthropic:x",
      credentials: { provider: "anthropic" as const, apiKey: "sk-SECRET" },
    };
    const sealed = seal(secret, llm);
    expect(sealed.ciphertext.toString("utf8")).not.toContain("SECRET");
    expect(unseal(secret, sealed)).toEqual(llm);
  });

  it("fails on a tampered ciphertext or another secret", () => {
    const sealed = seal(secret, { mode: "replay" });
    const tampered = { ...sealed, ciphertext: Buffer.from(sealed.ciphertext.map((b) => b ^ 1)) };
    expect(() => unseal(secret, tampered)).toThrow();
    expect(() => unseal(parseSecret("c".repeat(64)), sealed)).toThrow();
  });
});
