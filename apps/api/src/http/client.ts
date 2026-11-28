/**
 * Client identity and rate limits. The address comes from the socket, or (behind Traefik, TRUST_PROXY)
 * from the right-most X-Forwarded-For hop, which Traefik appends and a client cannot forge. Only a
 * salted hash is kept, never the address itself.
 */
import { createHash } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";

export function clientAddress(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const hops = (c.req.header("x-forwarded-for") ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean);
    const last = hops.at(-1);
    if (last) return last;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown"; // app.request() in tests has no socket
  }
}

export function hashClient(address: string, salt: string): string {
  return createHash("sha256").update(`${salt}|${address}`).digest("hex").slice(0, 32);
}

declare module "hono" {
  interface ContextVariableMap {
    clientHash: string;
  }
}

export function clientIdentity(opts: { trustProxy: boolean; salt: string }): MiddlewareHandler {
  return async (c, next) => {
    c.set("clientHash", hashClient(clientAddress(c, opts.trustProxy), opts.salt));
    await next();
  };
}

/**
 * Fixed-window counter per client and bucket, in memory (per replica). A second line of defence after
 * Traefik's global limit; the job limits in Postgres are what actually bound LLM spend.
 */
export function rateLimit(opts: { bucket: string; limit: number; windowMs: number }): MiddlewareHandler {
  const windows = new Map<string, { start: number; count: number }>();
  let sweep = Date.now();
  return async (c, next) => {
    const now = Date.now();
    if (now - sweep > opts.windowMs) {
      for (const [k, w] of windows) if (now - w.start >= opts.windowMs) windows.delete(k);
      sweep = now;
    }
    const key = `${opts.bucket}:${c.get("clientHash")}`;
    const w = windows.get(key);
    if (!w || now - w.start >= opts.windowMs) windows.set(key, { start: now, count: 1 });
    else if (++w.count > opts.limit) {
      const retry = Math.ceil((w.start + opts.windowMs - now) / 1000);
      c.header("Retry-After", String(retry));
      return c.json({ error: "Příliš mnoho požadavků. Zkus to za chvíli." }, 429);
    }
    await next();
  };
}
