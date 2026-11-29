import { afterEach, describe, expect, it } from "vitest";
import { testClient } from "hono/testing";
import { harness, type Harness } from "../support/harness";

const PROMPT = { story: "Dodavatel začal dodávat pozdě.", company: "Síť 5 prodejen." };

const open: Harness[] = [];
async function setup(opts: Parameters<typeof harness>[0] = {}) {
  const h = await harness(opts);
  open.push(h);
  return { h, client: testClient(h.app) };
}
afterEach(async () => {
  for (const h of open.splice(0)) {
    await h.close();
    await h.drop();
  }
});

async function create(client: ReturnType<typeof testClient<Harness["app"]>>, h: Harness) {
  const res = await client.sessions.$post({ json: PROMPT });
  if (res.status !== 201) throw new Error(`create failed: ${String(res.status)}`);
  const { sessionId } = await res.json();
  await h.idle(sessionId);
  return sessionId;
}

/** Reads SSE frames until `until` matches, then closes the stream. */
async function readSse(res: Response, until: (frame: string) => boolean): Promise<string[]> {
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const frames: string[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop() ?? "";
    frames.push(...parts.filter((p) => p.includes("data:")));
    if (frames.some(until)) break;
  }
  await reader.cancel();
  return frames;
}

describe("sessions REST", () => {
  it("POST /sessions → draft → GET state and the 04_story timeline", async () => {
    const { client, h } = await setup();
    const id = await create(client, h);
    const state = await (await client.sessions[":id"].$get({ param: { id } })).json();
    expect(state).toMatchObject({ id, status: "awaiting_refinement" });
    const art = await client.sessions[":id"].artifacts[":name"].$get({ param: { id, name: "04_story" } });
    expect(art.status).toBe(200);
  });

  it("POST /sessions rejects an empty prompt and a story over the limit with 400", async () => {
    const { client } = await setup();
    expect((await client.sessions.$post({ json: { story: "", company: "x" } })).status).toBe(400);
    expect((await client.sessions.$post({ json: { story: "x".repeat(5000), company: "x" } })).status).toBe(
      400,
    );
  });

  it("BYOK headers: unknown provider or missing key → 400, nothing stored", async () => {
    const { h } = await setup();
    const post = (headers: Record<string, string>) =>
      h.app.request("/sessions", {
        method: "POST",
        body: JSON.stringify(PROMPT),
        headers: { "content-type": "application/json", ...headers },
      });
    expect((await post({ "x-llm-provider": "cohere", "x-llm-model": "m", "x-llm-key": "k" })).status).toBe(
      400,
    );
    expect((await post({ "x-llm-provider": "openai", "x-llm-model": "gpt" })).status).toBe(400);
    const ssrf = await post({
      "x-llm-provider": "openai-compatible",
      "x-llm-model": "m",
      "x-llm-key": "k",
      "x-llm-base-url": "http://169.254.169.254/v1",
    });
    expect(ssrf.status).toBe(400);
    const sessions = await h.rt.handle.db.selectFrom("sessions").selectAll().execute();
    expect(sessions).toEqual([]);
  });

  it("BYOK key is sealed in job_secrets while the job is queued, never stored in plain text", async () => {
    let release!: () => void;
    const { h } = await setup({ gate: new Promise((r) => (release = r)) });
    const res = await h.app.request("/sessions", {
      method: "POST",
      body: JSON.stringify(PROMPT),
      headers: {
        "content-type": "application/json",
        "x-llm-provider": "anthropic",
        "x-llm-model": "claude-sonnet-5-5",
        "x-llm-key": "sk-ant-SECRET-123",
      },
    });
    expect(res.status).toBe(201);
    const { sessionId } = (await res.json()) as { sessionId: string };
    const secrets = await h.rt.handle.db.selectFrom("job_secrets").selectAll().execute();
    expect(secrets).toHaveLength(1);
    expect(secrets[0]?.ciphertext.toString("utf8")).not.toContain("SECRET");
    const jobs = await h.rt.handle.db.selectFrom("jobs").select("spec").execute();
    expect(JSON.stringify(jobs)).not.toContain("SECRET");
    release();
    await h.idle(sessionId);
    expect(await h.rt.handle.db.selectFrom("job_secrets").selectAll().execute()).toEqual([]);
  });

  it("PUT an invalid artifact → 422 with {path,message}[]", async () => {
    const { client, h } = await setup();
    const id = await create(client, h);
    const res = await client.sessions[":id"].artifacts[":name"].$put(
      { param: { id, name: "03_influences" } },
      { init: { body: JSON.stringify({ edges: [] }), headers: { "content-type": "application/json" } } },
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { errors: { path: string; message: string }[] };
    expect(body.errors[0]).toEqual({ path: expect.any(String), message: expect.any(String) });
  });

  it("approve via /commands → 202, dataset evidence readable", async () => {
    const { client, h } = await setup();
    const id = await create(client, h);
    const res = await client.sessions[":id"].commands.$post({ param: { id }, json: { type: "approve" } });
    expect(res.status).toBe(202);
    await h.idle(id);
    const ev = await client.sessions[":id"].datasets[":d"].evidence.$get({ param: { id, d: "dat1" } });
    expect(ev.status).toBe(200);
  });

  it("GET tables lists observed tables; GET tables/:t previews rows; unknown table → 404", async () => {
    const { client, h } = await setup();
    const id = await create(client, h);
    await client.sessions[":id"].commands.$post({ param: { id }, json: { type: "approve" } });
    await h.idle(id);
    const list = await client.sessions[":id"].datasets[":d"].tables.$get({ param: { id, d: "dat1" } });
    expect(list.status).toBe(200);
    const { tables } = await list.json();
    expect(tables.map((t) => t.name)).toContain("objednavky");
    const prev = await client.sessions[":id"].datasets[":d"].tables[":t"].$get({
      param: { id, d: "dat1", t: "objednavky" },
      query: { limit: "3" },
    });
    expect(prev.status).toBe(200);
    const body = (await prev.json()) as { rows: number; rowsShown: unknown[] };
    expect(body.rowsShown).toHaveLength(3);
    const missing = await client.sessions[":id"].datasets[":d"].tables[":t"].$get({
      param: { id, d: "dat1", t: "truth_table" },
      query: {},
    });
    expect(missing.status).toBe(404);
  });

  it("GET export sends the dataset as an attachment named after session and dataset", async () => {
    const { client, h } = await setup();
    const id = await create(client, h);
    await client.sessions[":id"].commands.$post({ param: { id }, json: { type: "approve" } });
    await h.idle(id);
    const res = await client.sessions[":id"].datasets[":d"].export.$get({
      param: { id, d: "dat1" },
      query: { format: "csv" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="narrata-${id.slice(0, 8)}-dat1.csv"`,
    );
    expect(await res.text()).toBe("fake csv export");
    const bad = await client.sessions[":id"].datasets[":d"].export.$get({
      param: { id, d: "dat1" },
      query: { format: "exe" as "csv" },
    });
    expect(bad.status).toBe(400);
  });

  it("GET dashboard returns a server-built A2UI subtree with bound values, cached after the first call", async () => {
    const { client, h } = await setup();
    const id = await create(client, h);
    await client.sessions[":id"].commands.$post({ param: { id }, json: { type: "approve" } });
    await h.idle(id);
    const res = await h.app.request(`/sessions/${id}/datasets/dat1/dashboard`);
    expect(res.status).toBe(200);
    const { dashboard } = (await res.json()) as {
      dashboard: {
        components: { id: string; component: string; value?: unknown }[];
        dataModel: { kpis: unknown[] };
      };
    };
    expect(dashboard.components[0]).toMatchObject({ id: "db-root", component: "Column" });
    const kpi = dashboard.components.find((n) => n.component === "Kpi");
    expect(kpi?.value).toEqual({ "@path": "/dashboard/kpis/0/value" });
    expect(dashboard.components.some((n) => n.component === "Heatmap")).toBe(true);
    expect(await h.rt.datasets.dashboard(id, "dat1")).not.toBeNull();
    expect((await h.app.request(`/sessions/${id}/datasets/dat9/dashboard`)).status).toBe(404);
  });

  it("a command while busy → 409, cancel always accepted", async () => {
    let release!: () => void;
    const { client, h } = await setup({ gate: new Promise((r) => (release = r)) });
    const created = await client.sessions.$post({ json: PROMPT });
    if (created.status !== 201) throw new Error("create failed");
    const { sessionId: id } = await created.json();
    const busy = await client.sessions[":id"].commands.$post({ param: { id }, json: { type: "approve" } });
    expect(busy.status).toBe(409);
    const cancel = await client.sessions[":id"].commands.$post({ param: { id }, json: { type: "cancel" } });
    expect(cancel.status).toBe(202);
    release();
    await h.idle(id);
  });

  it("unknown or unsafe ids → 404", async () => {
    const { client, h } = await setup();
    expect((await client.sessions[":id"].$get({ param: { id: "nope" } })).status).toBe(404);
    expect((await h.app.request("/sessions/..%2F..%2Fpackage")).status).toBe(404);
    const id = await create(client, h);
    const res = await client.sessions[":id"].datasets[":d"].evidence.$get({ param: { id, d: "..%2Fx" } });
    expect(res.status).toBe(404);
  });

  it("GET /events replays after Last-Event-ID as SSE frames", async () => {
    const { client, h } = await setup();
    const id = await create(client, h);
    const all = await h.orch.events(id);
    const res = await h.app.request(`/sessions/${id}/events`, { headers: { "Last-Event-ID": "2" } });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const lastSeq = all.at(-1)?.seq ?? 0;
    const frames = await readSse(res, (f) => f.includes(`id: ${String(lastSeq)}`));
    expect(frames[0]).toContain("id: 3");
    expect(frames).toHaveLength(all.length - 2);
  });

  it("GET /events streams live events written by the worker (LISTEN/NOTIFY)", async () => {
    const { client, h } = await setup();
    const id = await create(client, h);
    const res = await h.app.request(
      `/sessions/${id}/events?after=${String((await h.orch.events(id)).at(-1)?.seq ?? 0)}`,
    );
    const reading = readSse(res, (f) => f.includes("dataset.ready"));
    await client.sessions[":id"].commands.$post({ param: { id }, json: { type: "approve" } });
    const frames = await reading;
    expect(frames.some((f) => f.includes('"type":"dataset.ready"'))).toBe(true);
    // unnamed events, so EventSource.onmessage receives them
    expect(frames.every((f) => !f.includes("event:"))).toBe(true);
    await h.idle(id);
  });

  it("rate limits the job-starting routes per client", async () => {
    const { client } = await setup({ env: { JOB_RATE_LIMIT_PER_HOUR: "2", MAX_JOBS_PER_CLIENT: "20" } });
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await client.sessions.$post({ json: PROMPT })).status);
    expect(statuses).toEqual([201, 201, 429]);
  });
});
