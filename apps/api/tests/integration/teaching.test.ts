import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stopEngineWorker } from "@narrata/engine";
import { realPorts } from "../../src/adapters";
import { seedGallery } from "../../src/gallery";
import { harness, type Harness } from "../support/harness";

const noLlm = () => {
  throw new Error("teaching never calls an LLM");
};

let h: Harness;
let sessionId = "";
beforeAll(async () => {
  h = await harness({ worker: false, ports: realPorts(noLlm) });
  await seedGallery(h.rt, h.cfg.scenariosDir);
  const [item] = await h.orch.gallery();
  if (!item) throw new Error("no gallery case");
  sessionId = item.sessionId;
}, 180_000);
afterAll(async () => {
  await stopEngineWorker();
  await h.close();
  await h.drop();
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  h.app.request(path, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });

async function createAssignment(extra: Record<string, unknown> = {}) {
  const res = await post("/assignments", {
    sessionId,
    datasetId: "dat1",
    title: "Najděte, co se stalo",
    brief: "Prozkoumejte data a popište změnu.",
    ...extra,
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; manageToken: string };
}

describe("Výuka: assignments", { timeout: 120_000 }, () => {
  it("students see the brief and the data, never the story until the reveal", async () => {
    const { id } = await createAssignment();
    const view = (await (await h.app.request(`/assignments/${id}`)).json()) as {
      title: string;
      revealed: boolean;
      story: unknown;
    };
    expect(view).toMatchObject({ title: "Najděte, co se stalo", revealed: false, story: null });
    expect(JSON.stringify(view)).not.toContain(sessionId);
    const tables = (await (await h.app.request(`/assignments/${id}/tables`)).json()) as {
      tables: { name: string }[];
    };
    expect(tables.tables.length).toBeGreaterThan(1);
    const first = tables.tables[0]?.name ?? "";
    expect((await h.app.request(`/assignments/${id}/tables/${first}?limit=3`)).status).toBe(200);
    // ground truth tables are not reachable through the assignment
    expect((await h.app.request(`/assignments/${id}/tables/story_points`)).status).toBe(404);
    expect((await h.app.request(`/assignments/${id}/export?format=csv`)).status).toBe(200);
  });

  it("a submission naming the story's entity at the right time scores; a wrong one does not", async () => {
    const { id, manageToken } = await createAssignment();
    const manage = (await (
      await h.app.request(`/assignments/${id}/manage`, { headers: { "x-manage-token": manageToken } })
    ).json()) as { story: { start: string; entityIds: string[]; segmentValues: string[] }[] };
    const point = manage.story.find((p) => p.entityIds.length + p.segmentValues.length > 0);
    if (!point) throw new Error("case has no story points");
    const good = await post(`/assignments/${id}/submissions`, {
      name: "Jana",
      findings: [
        {
          claim: "Tady se to zlomilo",
          entities: [...point.entityIds, ...point.segmentValues],
          start: point.start,
        },
      ],
    });
    expect(good.status).toBe(201);
    const goodScore = ((await good.json()) as { score: { recall: number } }).score;
    expect(goodScore.recall).toBeGreaterThan(0);
    const bad = await post(`/assignments/${id}/submissions`, {
      name: "Petr",
      findings: [{ claim: "Nic", entities: [], start: "2000-01-01" }],
    });
    expect(((await bad.json()) as { score: { recall: number } }).score.recall).toBe(0);
    const after = (await (
      await h.app.request(`/assignments/${id}/manage`, { headers: { "x-manage-token": manageToken } })
    ).json()) as { submissions: { name: string }[] };
    expect(after.submissions.map((s) => s.name).sort()).toEqual(["Jana", "Petr"]);
  });

  it("hidden scores stay hidden until the lecturer reveals the story", async () => {
    const { id, manageToken } = await createAssignment({ showScore: false });
    const res = await post(`/assignments/${id}/submissions`, {
      name: "Eva",
      findings: [{ claim: "x", entities: [], start: "2025-01-01" }],
    });
    expect(((await res.json()) as { score: unknown }).score).toBeNull();
    const revealed = await post(
      `/assignments/${id}/reveal`,
      { revealed: true },
      { "x-manage-token": manageToken },
    );
    expect(revealed.status).toBe(200);
    const view = (await (await h.app.request(`/assignments/${id}`)).json()) as {
      revealed: boolean;
      story: unknown[];
    };
    expect(view.revealed).toBe(true);
    expect(view.story.length).toBeGreaterThan(0);
    // once the story is out, answers are no longer blind: submissions are closed
    const late = await post(`/assignments/${id}/submissions`, {
      name: "Opozdilec",
      findings: [{ claim: "x", entities: [], start: "2025-01-01" }],
    });
    expect(late.status).toBe(409);
  });

  it("the manage endpoints refuse a wrong or missing token; bad input is a 400", async () => {
    const { id } = await createAssignment();
    expect((await h.app.request(`/assignments/${id}/manage`)).status).toBe(403);
    expect(
      (await h.app.request(`/assignments/${id}/manage`, { headers: { "x-manage-token": "nope" } })).status,
    ).toBe(403);
    expect(
      (await post(`/assignments/${id}/reveal`, { revealed: true }, { "x-manage-token": "nope" })).status,
    ).toBe(403);
    expect((await h.app.request(`/assignments/${id}`, { method: "DELETE" })).status).toBe(403);
    expect((await post("/assignments", { sessionId, datasetId: "dat1", title: "", brief: "x" })).status).toBe(
      400,
    );
    expect((await post(`/assignments/${id}/submissions`, { name: "x", findings: [] })).status).toBe(400);
    expect((await h.app.request("/assignments/not-a-uuid")).status).toBe(404);
  });

  it("deleting an assignment needs the token and removes its submissions", async () => {
    const { id, manageToken } = await createAssignment();
    const del = await h.app.request(`/assignments/${id}`, {
      method: "DELETE",
      headers: { "x-manage-token": manageToken },
    });
    expect(del.status).toBe(204);
    expect((await h.app.request(`/assignments/${id}`)).status).toBe(404);
  });
});
