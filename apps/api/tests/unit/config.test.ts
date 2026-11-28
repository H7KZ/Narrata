import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config";

describe("loadConfig", () => {
  it("applies defaults and derives folders from the repo root", () => {
    const cfg = loadConfig({}, "/repo");
    expect(cfg.port).toBe(4000);
    expect(cfg.scenariosDir.replaceAll("\\", "/")).toBe("/repo/scenarios");
  });

  it("uses real ports unless API_FAKE lists services to fake", () => {
    expect(loadConfig({}, "/repo").fake).toEqual([]);
    expect(loadConfig({ API_FAKE: "cascade, dataer" }, "/repo").fake).toEqual(["cascade", "dataer"]);
    expect(loadConfig({ API_FAKE: "all" }, "/repo").fake).toEqual(["cascade", "noiser", "dataer"]);
    expect(() => loadConfig({ API_FAKE: "llm" }, "/repo")).toThrow(/API_FAKE/);
  });

  it("production needs CREDENTIALS_SECRET and never allows server env keys", () => {
    expect(() => loadConfig({ NODE_ENV: "production" }, "/repo")).toThrow(/CREDENTIALS_SECRET/);
    const secret = "a".repeat(64);
    expect(loadConfig({ NODE_ENV: "production", CREDENTIALS_SECRET: secret }, "/repo").allowEnvKeys).toBe(
      false,
    );
    expect(() =>
      loadConfig({ NODE_ENV: "production", CREDENTIALS_SECRET: secret, ALLOW_ENV_KEYS: "1" }, "/repo"),
    ).toThrow(/ALLOW_ENV_KEYS/);
    expect(loadConfig({}, "/repo").allowEnvKeys).toBe(false);
    expect(loadConfig({ ALLOW_ENV_KEYS: "1" }, "/repo").allowEnvKeys).toBe(true);
  });

  it("rejects a credentials secret that is not 32 bytes", () => {
    expect(() => loadConfig({ CREDENTIALS_SECRET: "short" }, "/repo")).toThrow(/32 bytes/);
  });

  it("CORS_ORIGIN takes a comma list", () => {
    expect(loadConfig({}, "/repo").corsOrigin).toEqual(["http://localhost:3000"]);
    expect(
      loadConfig({ CORS_ORIGIN: "http://localhost:3000, http://localhost:3310" }, "/repo").corsOrigin,
    ).toEqual(["http://localhost:3000", "http://localhost:3310"]);
  });

  it("fails fast on an invalid port", () => {
    expect(() => loadConfig({ API_PORT: "abc" }, "/repo")).toThrow(/API_PORT/);
  });
});
