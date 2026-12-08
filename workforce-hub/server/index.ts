import { AsyncLocalStorage } from "node:async_hooks";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pg from "pg";
import { setBackend } from "../src/data/store";
import * as svc from "../src/data/service";
import { describeClient } from "../src/core/ua";
import { createPgBackend } from "./pgStore";
import { migrate } from "./migrate";
import { createSessions, ABSOLUTE_HOURS } from "./sessions";
import { dispatch, HttpError } from "./rpc";

const COOKIE = "wh_session";
const reqInfo = new AsyncLocalStorage<{ ua: string; tz: string }>();
const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));

export interface ServerOptions { databaseUrl: string; appSecret: string; port?: number; cookieSecure?: boolean; trustProxy?: boolean; staticDir?: string; publicOrigin?: string; authRateLimit?: number }

/** Fixed-window limiter. Keyed by client IP; in-memory is fine for a single API process. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string) => { const now = Date.now(); const h = hits.get(key); if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k); return true; } return ++h.n <= max; };
}

const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };

export async function startServer(o: ServerOptions) {
  if (!/^[0-9a-f]{64}$/i.test(o.appSecret)) throw new Error("APP_SECRET must be 64 hex characters (openssl rand -hex 32)");
  const pool = new pg.Pool({ connectionString: o.databaseUrl, max: 10 });
  await migrate(pool, (m) => log({ msg: m }));
  setBackend(createPgBackend(pool));
  const sessions = createSessions(pool);
  svc.configureRuntime({
    serverSide: true,
    secretKey: await crypto.subtle.importKey("raw", Buffer.from(o.appSecret, "hex"), "AES-GCM", false, ["encrypt", "decrypt"]),
    clientInfo: () => { const i = reqInfo.getStore(); const c = describeClient(i?.ua ?? ""); return { browser: c.browser, os: c.os, timeZone: i?.tz || "unknown" }; },
  });
  const authLimit = limiter(o.authRateLimit ?? 10, 60_000), apiLimit = limiter(600, 60_000);
  const purge = setInterval(() => void sessions.purge().catch(() => undefined), 3600_000); purge.unref();
  const secureCookie = o.cookieSecure ?? true;
  const ip = (req: IncomingMessage) => (o.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() : "") || req.socket.remoteAddress || "?";
  const cookieOf = (req: IncomingMessage) => /(?:^|;\s*)wh_session=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
  const setCookie = (res: ServerResponse, value: string, maxAge: number) => res.setHeader("Set-Cookie", `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secureCookie ? "; Secure" : ""}`);
  const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); res.end(JSON.stringify(body)); };
  const readBody = (req: IncomingMessage) => new Promise<string>((ok, bad) => { let n = 0; const ch: Buffer[] = []; req.on("data", (c: Buffer) => { n += c.length; if (n > 2_000_000) { bad(new HttpError(413, "Request too large")); req.destroy(); } else ch.push(c); }); req.on("end", () => ok(Buffer.concat(ch).toString("utf8"))); req.on("error", bad); });

  async function handleRpc(req: IncomingMessage, res: ServerResponse) {
    const t0 = Date.now(); let fn = "?"; let who = "-"; let status = 200;
    try {
      if (req.headers["content-type"]?.split(";")[0] !== "application/json" || req.headers["x-wh"] !== "1") throw new HttpError(400, "Bad request");
      const origin = req.headers.origin; if (origin && o.publicOrigin && origin !== o.publicOrigin) throw new HttpError(403, "Cross-origin request refused");
      const client = ip(req); if (!apiLimit(client)) throw new HttpError(429, "Too many requests. Slow down.");
      const body = JSON.parse(await readBody(req) || "{}") as { fn?: string; args?: unknown[] };
      fn = String(body.fn ?? ""); const args = Array.isArray(body.args) ? body.args : [];
      if (["login", "setupOrganization"].includes(fn) && !authLimit(client)) throw new HttpError(429, "Too many sign-in attempts. Try again in a minute.");
      const token = cookieOf(req); let session: svc.Session | null = null;
      if (token) { const idle = (await svc.getOrg()).sessionIdleMinutes ?? 30; const id = await sessions.resolve(token, idle); if (id) { try { session = await svc.buildSession(id); } catch { await sessions.destroy(token); } } }
      who = session?.employee.id ?? "-";
      const result = await reqInfo.run({ ua: String(req.headers["user-agent"] ?? ""), tz: String(req.headers["x-client-tz"] ?? "") }, () => dispatch(fn, args, {
        session,
        setSession: async (employeeId) => { if (employeeId) { await sessions.destroy(token); const t = await sessions.create(employeeId); setCookie(res, t, ABSOLUTE_HOURS * 3600); } },
        endSession: async () => { await sessions.destroy(token); setCookie(res, "", 0); },
      }));
      json(res, 200, { result: result ?? null });
    } catch (e) {
      if (e instanceof HttpError) { status = e.status; json(res, e.status, { error: e.message, code: e.code }); }
      else if (e instanceof svc.AuthzError) { status = 403; json(res, 403, { error: e.message, code: "authz" }); }
      else if (e instanceof svc.ValidationError) { status = 400; json(res, 400, { error: e.message, code: "validation" }); }
      else { status = 500; const id = randomUUID().slice(0, 8); log({ level: "error", id, fn, err: String((e as Error)?.stack ?? e) }); json(res, 500, { error: `Unexpected server error (ref ${id})`, code: "server" }); }
    } finally { log({ m: "rpc", fn, who, status, ms: Date.now() - t0 }); }
  }

  function serveStatic(req: IncomingMessage, res: ServerResponse) {
    const root = o.staticDir!; const url = new URL(req.url ?? "/", "http://x"); let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    let file = join(root, p); if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, "index.html");
    const ext = extname(file); const immutable = file.includes("/assets/");
    res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream", "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" });
    res.end(readFileSync(file));
  }

  const server = createServer((req, res) => {
    const url = (req.url ?? "/").split("?")[0];
    if (url === "/api/health" && req.method === "GET") { pool.query("SELECT 1").then(() => json(res, 200, { ok: true })).catch(() => json(res, 503, { ok: false })); return; }
    if (url === "/api/rpc" && req.method === "POST") { void handleRpc(req, res); return; }
    if (url.startsWith("/api/")) { json(res, 404, { error: "Not found" }); return; }
    if (o.staticDir && req.method === "GET") { serveStatic(req, res); return; }
    json(res, 404, { error: "Not found" });
  });
  await new Promise<void>((ok) => server.listen(o.port ?? 3000, ok));
  const addr = server.address(); const port = typeof addr === "object" && addr ? addr.port : o.port ?? 3000;
  log({ msg: "listening", port });
  return { port, pool, close: async () => { clearInterval(purge); await new Promise((r) => server.close(r)); await pool.end(); } };
}

// CLI entry
if (process.argv[1] && /server[\\/]index\.(ts|mjs|js)$|server\.mjs$/.test(process.argv[1])) {
  const need = (k: string) => { const v = process.env[k]; if (!v) { console.error(`Missing required environment variable ${k}`); process.exit(1); } return v; };
  startServer({ databaseUrl: need("DATABASE_URL"), appSecret: need("APP_SECRET"), port: Number(process.env.PORT ?? 3000), cookieSecure: process.env.COOKIE_SECURE !== "false", trustProxy: process.env.TRUST_PROXY === "true", staticDir: process.env.STATIC_DIR, publicOrigin: process.env.PUBLIC_ORIGIN })
    .then((s) => { const stop = () => void s.close().then(() => process.exit(0)); process.on("SIGTERM", stop); process.on("SIGINT", stop); })
    .catch((e) => { console.error(e); process.exit(1); });
}
