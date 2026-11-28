import { describe, expect, it } from "vitest";
import { checkBaseUrl, guardedFetch, isPrivateAddress, LlmCredentials } from "../../src/providers";

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
    "::127.0.0.1",
    "64:ff9b::a9fe:a9fe",
    "0:0:0:0:0:ffff:10.0.0.1",
    "[::1]",
    "198.18.0.1",
    "not-an-ip",
  ])("%s is private", (a) => {
    expect(isPrivateAddress(a)).toBe(true);
  });

  it.each(["1.1.1.1", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])(
    "%s is public",
    (a) => {
      expect(isPrivateAddress(a)).toBe(false);
    },
  );
});

describe("checkBaseUrl", () => {
  it("accepts a public https endpoint", () => {
    expect(checkBaseUrl("https://api.example.com/v1")).toBeUndefined();
  });

  it.each([
    ["http://api.example.com/v1", /https/],
    ["https://169.254.169.254/latest", /private/],
    ["https://[::1]:8080/v1", /private/],
    ["https://user:pw@api.example.com", /credentials/],
    ["nonsense", /valid URL/],
  ])("rejects %s", (url, msg) => {
    expect(checkBaseUrl(url)).toMatch(msg);
  });
});

describe("guardedFetch", () => {
  it("refuses a private IP literal in hex-mapped IPv6 form", async () => {
    await expect(guardedFetch("https://[::ffff:7f00:1]/v1")).rejects.toThrow(/private/);
  });

  it("refuses a hostname that resolves to a loopback address before sending anything", async () => {
    await expect(guardedFetch("https://localhost:1/v1/chat/completions")).rejects.toThrow();
  });
});

describe("LlmCredentials", () => {
  it("requires a base URL for openai-compatible", () => {
    expect(LlmCredentials.safeParse({ provider: "openai-compatible", apiKey: "k" }).success).toBe(false);
    expect(
      LlmCredentials.safeParse({ provider: "openai-compatible", apiKey: "k", baseURL: "https://x.cz/v1" })
        .success,
    ).toBe(true);
  });

  it("rejects unknown providers and empty keys", () => {
    expect(LlmCredentials.safeParse({ provider: "cohere", apiKey: "k" }).success).toBe(false);
    expect(LlmCredentials.safeParse({ provider: "openai", apiKey: "  " }).success).toBe(false);
  });
});
