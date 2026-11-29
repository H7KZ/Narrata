import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Traefik's PathPrefix is a plain string prefix: `PathPrefix(`/api`)` also captures web pages such as
 * `/api-docs`, which then 404 on the API. The API router must match `/api` and `/api/...` only.
 */
const environments = ["development", "production"] as const;

function apiRule(environment: (typeof environments)[number]): string {
  const file = fileURLToPath(
    new URL(`../../../../deployment/${environment}/docker-compose.${environment}.yml`, import.meta.url),
  );
  const line = readFileSync(file, "utf8")
    .split("\n")
    .find((l) => l.includes("routers.narrata-api-") && l.includes(".rule="));
  if (!line) throw new Error(`no API router rule in ${file}`);
  return line;
}

describe.each(environments)("%s Traefik API router", (environment) => {
  it("routes /api and /api/* but not web pages that merely start with /api", () => {
    const rule = apiRule(environment);
    expect(rule).not.toContain("PathPrefix(`/api`)");
    expect(rule).toContain("PathPrefix(`/api/`)");
    expect(rule).toContain("Path(`/api`)");
  });
});
