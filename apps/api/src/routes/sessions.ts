/**
 * Session REST + SSE. Commands: typed JSON. Events: SSE with Last-Event-ID replay from Postgres;
 * new events arrive through LISTEN/NOTIFY (EventHub), so any replica can stream any session.
 */
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { ArtifactName } from "@narrata/schema/artifacts";
import { SessionCommand, SessionInput } from "@narrata/schema/api";
import { credentialsFromHeaders } from "../credentials";
import type { EventHub } from "../http/eventHub";
import { EXPORT_FORMATS } from "../ports";
import {
  BusyError,
  NotFoundError,
  ReadOnlyError,
  TooManyJobsError,
  type CommandResult,
  type Orchestrator,
  type RequestContext,
} from "../orchestrator";

const HEARTBEAT_MS = 15_000;
const ExportQuery = z.object({ format: z.enum(EXPORT_FORMATS).default("xlsx") });
/** ?limit= for table previews; anything unparsable falls back to 20 (the port clamps to 1..200). */
const PreviewQuery = z.object({ limit: z.coerce.number().int().catch(20).default(20) });

/** JSON body validator; bad input → 400 with the same {path,message}[] shape the compiler uses. */
const json = <T extends z.ZodType>(schema: T) =>
  zValidator("json", schema, (result, c) => {
    if (!result.success) {
      const errors = result.error.issues.map((i) => ({
        path: i.path.map(String).join("."),
        message: i.message,
      }));
      return c.json({ ok: false as const, errors }, 400);
    }
    return undefined;
  });

class CredentialsError extends Error {
  override name = "CredentialsError";
}

export function sessionRoutes(orch: Orchestrator, hub: EventHub, opts: { allowEnvKeys: boolean }) {
  const accepted = (r: CommandResult) =>
    r.errors ? ({ ok: false, errors: r.errors } as const) : ({ ok: true, seq: r.seq } as const);

  const ctxOf = (c: Context): RequestContext => {
    const res = credentialsFromHeaders((n) => c.req.header(n), opts);
    if (!res.ok) throw new CredentialsError(res.message);
    return { clientHash: c.get("clientHash"), llm: res.llm };
  };

  const app = new Hono()
    .post("/", json(SessionInput), async (c) => {
      const { sessionId } = await orch.create(c.req.valid("json"), ctxOf(c));
      return c.json({ sessionId }, 201);
    })
    .get("/:id", async (c) => c.json(await orch.get(c.req.param("id"))))
    .post("/:id/commands", json(SessionCommand), async (c) => {
      const res = accepted(await orch.command(c.req.param("id"), c.req.valid("json"), ctxOf(c)));
      return res.ok ? c.json(res, 202) : c.json(res, 422);
    })
    .get("/:id/artifacts/:name", async (c) => {
      const name = ArtifactName.safeParse(c.req.param("name"));
      if (!name.success) return c.json({ error: "Neznámý artefakt." }, 404);
      return c.json({ name: name.data, value: await orch.artifact(c.req.param("id"), name.data) });
    })
    .put("/:id/artifacts/:name", async (c) => {
      const name = ArtifactName.safeParse(c.req.param("name"));
      if (!name.success) return c.json({ error: "Neznámý artefakt." }, 404);
      const value: unknown = await c.req.json().catch(() => undefined);
      const res = accepted(
        await orch.command(c.req.param("id"), { type: "edit_artifact", name: name.data, value }, ctxOf(c)),
      );
      return res.ok ? c.json(res, 202) : c.json(res, 422);
    })
    .get("/:id/datasets/:d/evidence", async (c) =>
      c.json(await orch.evidence(c.req.param("id"), c.req.param("d"))),
    )
    .get("/:id/datasets/:d/compare/:other", async (c) =>
      c.json({ diff: await orch.compare(c.req.param("id"), c.req.param("d"), c.req.param("other")) }),
    )
    .get("/:id/labels", async (c) =>
      c.json({ labels: await orch.labels(c.req.param("id"), c.req.query("dataset") || undefined) }),
    )
    .get("/:id/datasets/:d/scenario", async (c) =>
      c.json({ scenario: await orch.scenario(c.req.param("id"), c.req.param("d")) }),
    )
    .get("/:id/datasets/:d/tables", async (c) =>
      c.json({ tables: await orch.tables(c.req.param("id"), c.req.param("d")) }),
    )
    .get("/:id/datasets/:d/tables/:t", zValidator("query", PreviewQuery), async (c) =>
      c.json(
        await orch.preview(c.req.param("id"), c.req.param("d"), c.req.param("t"), c.req.valid("query").limit),
      ),
    )
    .get("/:id/datasets/:d/export", zValidator("query", ExportQuery), async (c) => {
      const out = await orch.exportDataset(c.req.param("id"), c.req.param("d"), c.req.valid("query").format);
      // streamed: an xlsx of a large dataset is tens of MB
      const body = Readable.toWeb(createReadStream(out.file)) as ReadableStream<Uint8Array>;
      return c.body(body, 200, {
        "Content-Type": out.contentType,
        "Content-Disposition": `attachment; filename="${out.filename}"`,
        "Cache-Control": "private, no-store",
      });
    })
    .get("/:id/datasets/:d/dashboard", async (c) =>
      c.json({ dashboard: await orch.dashboard(c.req.param("id"), c.req.param("d")) }),
    )
    .get("/:id/datasets/:d/detective", async (c) =>
      c.json({ result: await orch.detective(c.req.param("id"), c.req.param("d")) }),
    )
    .get("/:id/events", async (c) => {
      const id = c.req.param("id");
      await orch.get(id); // 404 before the stream opens
      const after = Number(c.req.header("Last-Event-ID") ?? c.req.query("after") ?? 0) || 0;
      return streamSSE(
        c,
        async (stream) => {
          let wake: (() => void) | undefined;
          const isOpen = () => !stream.aborted;
          // an object, not a let: the hub callback flips it, which TS narrowing cannot see
          const state = { woken: true }; // read once immediately (replay)
          const unsubscribe = hub.subscribe(id, () => {
            state.woken = true;
            wake?.();
          });
          stream.onAbort(() => {
            unsubscribe();
            wake?.();
          });
          let last = after;
          while (!stream.aborted) {
            if (state.woken) {
              state.woken = false;
              for (const e of await orch.events(id, last)) {
                last = e.seq;
                // no `event:` field on purpose: EventSource.onmessage then receives every event; type is in data
                await stream.writeSSE({ id: String(e.seq), data: JSON.stringify(e) });
              }
            }
            const gotWake = await new Promise<boolean>((resolve) => {
              wake = () => {
                resolve(true);
              };
              setTimeout(() => {
                resolve(false);
              }, HEARTBEAT_MS);
            });
            if (!gotWake && isOpen()) {
              await stream.write(": ping\n\n");
              state.woken = true; // re-read on every heartbeat: a lost NOTIFY costs at most one interval
            }
          }
        },
        (err) => {
          console.error(err);
          return Promise.resolve();
        },
      );
    });

  app.onError((err, c) => {
    if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);
    if (err instanceof BusyError) return c.json({ error: err.message, status: err.status }, 409);
    if (err instanceof TooManyJobsError) return c.json({ error: err.message }, 429);
    if (err instanceof ReadOnlyError) return c.json({ error: err.message }, 403);
    if (err instanceof CredentialsError) return c.json({ error: err.message }, 400);
    console.error(err);
    return c.json({ error: "Internal server error" }, 500);
  });
  return app;
}
