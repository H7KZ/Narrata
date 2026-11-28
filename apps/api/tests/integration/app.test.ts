import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testClient } from "hono/testing";
import { loadScenarioFixture } from "@narrata/test-utils";
import { harness, type Harness } from "../support/harness";

let h: Harness;
let client: ReturnType<typeof testClient<Harness["app"]>>;
beforeAll(async () => {
  h = await harness({ worker: false, env: { APP_VERSION: "test-1" } });
  client = testClient(h.app);
});
afterAll(async () => {
  await h.close();
  await h.drop();
});

describe("api", () => {
  it("GET /health and /ready", async () => {
    const res = await client.health.$get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", version: "test-1" });
    expect((await h.app.request("/ready")).status).toBe(200);
  });

  it("sends security headers", async () => {
    const res = await h.app.request("/health");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBeTruthy();
  });

  it("GET /gallery lists curated sessions (none yet)", async () => {
    const res = await h.app.request("/gallery");
    expect(await res.json()).toEqual({ items: [] });
  });

  it("GET /scenarios lists scenario files", async () => {
    const res = await client.scenarios.$get();
    expect((await res.json()).ids).toContain("supplier_delay");
  });

  it("GET /scenarios/:id returns 404 for unknown or unsafe ids", async () => {
    expect((await client.scenarios[":id"].$get({ param: { id: "nope" } })).status).toBe(404);
    expect((await client.scenarios[":id"].$get({ param: { id: "..%2Fpackage" } })).status).toBe(404);
  });

  it("POST /scenarios/validate: 200 valid, 422 actionable errors, 400 malformed, 413 huge", async () => {
    const post = (body: string) =>
      h.app.request("/scenarios/validate", {
        method: "POST",
        body,
        headers: { "content-type": "application/json" },
      });
    expect((await post(JSON.stringify(loadScenarioFixture("supplier_delay")))).status).toBe(200);
    const bad = await post(JSON.stringify({ meta: {} }));
    expect(bad.status).toBe(422);
    expect(((await bad.json()) as { errors: unknown[] }).errors.length).toBeGreaterThan(0);
    expect((await post("{not json")).status).toBe(400);
    expect((await post(`"${"x".repeat(3 * 1024 * 1024)}"`)).status).toBe(413);
  });

  it("GET /openapi.json describes every public route with schemas from the contracts", async () => {
    const doc = (await (await h.app.request("/openapi.json")).json()) as {
      openapi: string;
      paths: Record<
        string,
        Record<string, { requestBody?: { content: Record<string, { schema: { properties?: object } }> } }>
      >;
    };
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining(["/sessions", "/sessions/{id}/commands", "/assignments/{id}/submissions"]),
    );
    const create = doc.paths["/sessions"]?.post?.requestBody?.content["application/json"]?.schema;
    expect(create?.properties).toHaveProperty("story");
  });

  it("unknown routes → JSON 404", async () => {
    const res = await h.app.request("/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });
});
