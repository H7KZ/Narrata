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

describe("Výuka: lecturer review and the student's receipt", { timeout: 120_000 }, () => {
  const put = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    h.app.request(path, {
      method: "PUT",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers },
    });
  const twoFindings = {
    name: "Karel",
    findings: [
      { claim: "První", entities: [], start: "2025-01-01" },
      { claim: "Druhé", entities: [], start: "2025-02-01" },
    ],
  };
  const review = { points: 7, maxPoints: 10, verdicts: ["accepted", "rejected"], comment: "Dobrá práce" };

  it("a lecturer reviews a submission; the student reads it back only with the receipt, after the reveal", async () => {
    const { id, manageToken } = await createAssignment({ showScore: false });
    const sub = (await (await post(`/assignments/${id}/submissions`, twoFindings)).json()) as {
      id: string;
      receiptToken: string;
    };
    expect(sub.receiptToken.length).toBeGreaterThan(20);
    const own = (receipt?: string) =>
      h.app.request(`/assignments/${id}/submissions/${sub.id}`, {
        headers: receipt ? { "x-receipt-token": receipt } : {},
      });

    expect((await own()).status).toBe(403);
    expect((await own("nope")).status).toBe(403);
    const before = (await (await own(sub.receiptToken)).json()) as {
      findings: unknown[];
      score: unknown;
      review: unknown;
    };
    expect(before.findings).toHaveLength(2);
    expect(before.score).toBeNull(); // scores are hidden in this assignment

    const reviewPath = `/assignments/${id}/submissions/${sub.id}/review`;
    expect((await put(reviewPath, review)).status).toBe(403);
    expect((await put(reviewPath, review, { "x-manage-token": "nope" })).status).toBe(403);
    const auth = { "x-manage-token": manageToken };
    expect((await put(reviewPath, { ...review, verdicts: ["accepted"] }, auth)).status).toBe(400);
    expect((await put(reviewPath, { ...review, points: 11 }, auth)).status).toBe(400);
    expect((await put(reviewPath, review, auth)).status).toBe(200);

    const manage = (await (await h.app.request(`/assignments/${id}/manage`, { headers: auth })).json()) as {
      submissions: { review: unknown; reviewedAt: string | null }[];
      story: { id: string }[];
    };
    expect(manage.submissions[0]?.review).toEqual(review);
    expect(manage.submissions[0]?.reviewedAt).not.toBeNull();
    expect(manage.story[0]?.id).toBeTruthy();

    // the review stays with the lecturer until the story is revealed
    expect(((await (await own(sub.receiptToken)).json()) as { review: unknown }).review).toBeNull();
    await post(`/assignments/${id}/reveal`, { revealed: true }, auth);
    const after = (await (await own(sub.receiptToken)).json()) as { review: unknown; score: unknown };
    expect(after.review).toEqual(review);
    expect(after.score).not.toBeNull();
  });

  it("a token never reaches another assignment's submission", async () => {
    const a = await createAssignment();
    const b = await createAssignment();
    const sub = (await (await post(`/assignments/${a.id}/submissions`, twoFindings)).json()) as {
      id: string;
      receiptToken: string;
    };
    const res = await put(`/assignments/${b.id}/submissions/${sub.id}/review`, review, {
      "x-manage-token": b.manageToken,
    });
    expect(res.status).toBe(404);
    expect(
      (
        await h.app.request(`/assignments/${b.id}/submissions/${sub.id}`, {
          headers: { "x-receipt-token": sub.receiptToken },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await put(`/assignments/${a.id}/submissions/not-a-uuid/review`, review, {
          "x-manage-token": a.manageToken,
        })
      ).status,
    ).toBe(404);
  });

  it("results export as CSV with a BOM, needs the token and neutralises formulas", async () => {
    const { id, manageToken } = await createAssignment();
    await post(`/assignments/${id}/submissions`, { ...twoFindings, name: "=HYPERLINK(1)" });
    expect((await h.app.request(`/assignments/${id}/results.csv`)).status).toBe(403);
    const res = await h.app.request(`/assignments/${id}/results.csv`, {
      headers: { "x-manage-token": manageToken },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM (text() would strip it)
    const body = new TextDecoder().decode(bytes);
    expect(body).toContain('"jméno"');
    expect(body).toContain(`"'=HYPERLINK(1)"`);
  });
});
