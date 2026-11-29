/**
 * Výuka REST. Public: the assignment, its tables, exports and submissions. Lecturer: `/manage`, reveal,
 * delete, review, results CSV, authorized by the `x-manage-token` header (never in a URL the server logs).
 * A student reads back their own submission with the `x-receipt-token` header from the submit response.
 */
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { AssignmentCreate, SubmissionCreate, SubmissionReview } from "@narrata/schema/teaching";
import { EXPORT_FORMATS } from "../ports";
import { NotFoundError } from "../store/sessions";
import { ClosedError, ForbiddenError, InvalidError, type Teaching } from "../teaching";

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

const PreviewQuery = z.object({ limit: z.coerce.number().int().catch(20).default(20) });
const ExportQuery = z.object({ format: z.enum(EXPORT_FORMATS).default("xlsx") });
const Reveal = z.object({ revealed: z.boolean() });

export function assignmentRoutes(t: Teaching) {
  const token = (h: (n: string) => string | undefined) => h("x-manage-token");
  const app = new Hono()
    .post("/", json(AssignmentCreate), async (c) => c.json(await t.create(c.req.valid("json")), 201))
    .get("/:id", async (c) => c.json(await t.get(c.req.param("id"))))
    .get("/:id/tables", async (c) => c.json({ tables: await t.tables(c.req.param("id")) }))
    .get("/:id/tables/:t", zValidator("query", PreviewQuery), async (c) =>
      c.json(await t.preview(c.req.param("id"), c.req.param("t"), c.req.valid("query").limit)),
    )
    .get("/:id/export", zValidator("query", ExportQuery), async (c) => {
      const out = await t.exportDataset(c.req.param("id"), c.req.valid("query").format);
      const body = Readable.toWeb(createReadStream(out.file)) as ReadableStream<Uint8Array>;
      return c.body(body, 200, {
        "Content-Type": out.contentType,
        "Content-Disposition": `attachment; filename="${out.filename}"`,
        "Cache-Control": "private, no-store",
      });
    })
    .post("/:id/submissions", json(SubmissionCreate), async (c) =>
      c.json(await t.submit(c.req.param("id"), c.req.valid("json")), 201),
    )
    // the student's own submission; the receipt token travels in a header, never in the URL
    .get("/:id/submissions/:sid", async (c) =>
      c.json(await t.own(c.req.param("id"), c.req.param("sid"), c.req.header("x-receipt-token"))),
    )
    .put("/:id/submissions/:sid/review", json(SubmissionReview), async (c) =>
      c.json(
        await t.review(
          c.req.param("id"),
          token((n) => c.req.header(n)),
          c.req.param("sid"),
          c.req.valid("json"),
        ),
      ),
    )
    .get("/:id/results.csv", async (c) => {
      const out = await t.resultsCsv(
        c.req.param("id"),
        token((n) => c.req.header(n)),
      );
      return c.body(out.body, 200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${out.filename}"`,
        "Cache-Control": "private, no-store",
      });
    })
    .get("/:id/manage", async (c) =>
      c.json(
        await t.manage(
          c.req.param("id"),
          token((n) => c.req.header(n)),
        ),
      ),
    )
    .post("/:id/reveal", json(Reveal), async (c) =>
      c.json(
        await t.reveal(
          c.req.param("id"),
          token((n) => c.req.header(n)),
          c.req.valid("json").revealed,
        ),
      ),
    )
    .delete("/:id", async (c) => {
      await t.remove(
        c.req.param("id"),
        token((n) => c.req.header(n)),
      );
      return c.body(null, 204);
    });

  app.onError((err, c) => {
    if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);
    if (err instanceof ForbiddenError) return c.json({ error: err.message }, 403);
    if (err instanceof ClosedError) return c.json({ error: err.message }, 409);
    if (err instanceof InvalidError) return c.json({ error: err.message }, 400);
    console.error(err);
    return c.json({ error: "Internal server error" }, 500);
  });
  return app;
}
