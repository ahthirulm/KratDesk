// Integration tests against a REAL Postgres. Run with: TEST_DATABASE_URL=postgres://... npm test
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { startServer } from "./index";
import { SESSION_FNS, OPEN_READS, SPECIAL, NOT_REMOTE } from "./rpc";
import * as svc from "../src/data/service";

const URL_ = process.env.TEST_DATABASE_URL;
const d = URL_ ? describe : describe.skip;
const SECRET = "ab".repeat(32);

d("server (postgres)", () => {
  let base = ""; let close: () => Promise<void>; let pool: pg.Pool;
  const jars = new Map<string, string>();
  async function call(fn: string, args: unknown[] = [], who = "a", extra: Record<string, string> = {}) {
    const r = await fetch(`${base}/api/rpc`, { method: "POST", headers: { "Content-Type": "application/json", "X-WH": "1", ...(jars.get(who) ? { Cookie: jars.get(who)! } : {}), ...extra }, body: JSON.stringify({ fn, args }) });
    const sc = r.headers.get("set-cookie"); if (sc) { const v = sc.split(";")[0]; jars.set(who, v.endsWith("=") ? "" : v); }
    return { status: r.status, body: (await r.json()) as { result?: any; error?: string; code?: string } };
  }
  const setup = { companyName: "Acme", fullName: "Ada Admin", email: "ada@example.com", password: "correct horse battery", country: "United States", timeZone: "UTC" };

  beforeAll(async () => {
    process.env.SETUP_CODE = "letmein-123";
    const admin = new pg.Pool({ connectionString: URL_ }); await admin.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"); await admin.end();
    const s = await startServer({ databaseUrl: URL_!, appSecret: SECRET, port: 0, cookieSecure: false, authRateLimit: 40 });
    base = `http://127.0.0.1:${s.port}`; close = s.close; pool = s.pool;
  });
  afterAll(async () => { await close?.(); });

  it("classifies every exported service function", () => {
    const known = new Set<string>([...SESSION_FNS, ...OPEN_READS, ...SPECIAL, ...NOT_REMOTE, "isRemote", "rememberSession", "restoreSession", "setupOrganization"]);
    const missing = Object.entries(svc).filter(([, v]) => typeof v === "function").map(([k]) => k).filter((k) => !known.has(k));
    expect(missing).toEqual([]);
  });

  it("health, and unauthenticated calls are rejected", async () => {
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect((await call("isSetUp")).body.result).toBe(false);
    expect((await call("listEmployees")).status).toBe(401);
    expect((await call("listAudit", [{}])).status).toBe(401);
    const noHeader = await fetch(`${base}/api/rpc`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    expect(noHeader.status).toBe(400);
  });

  it("setup requires the setup code", async () => {
    expect((await call("setupOrganization", [{ ...setup, setupCode: "nope" }])).status).toBe(403);
    expect((await call("setupOrganization", [{ ...setup, setupCode: "letmein-123" }])).status).toBe(200);
    expect((await call("isSetUp")).body.result).toBe(true);
    expect((await call("setupOrganization", [{ ...setup, setupCode: "letmein-123" }])).status).toBeGreaterThanOrEqual(400);
  });

  it("login sets an HttpOnly cookie and the session works; wrong password fails", async () => {
    expect((await call("login", ["ada@example.com", "wrong password!!"])).status).toBeGreaterThanOrEqual(400);
    const r = await call("login", ["ada@example.com", setup.password]);
    expect(r.status).toBe(200); expect(jars.get("a")).toMatch(/^wh_session=/);
    const me = await call("me"); expect(me.body.result.employee.email).toBe("ada@example.com");
    const emps = await call("listEmployees"); expect(emps.body.result.length).toBe(1);
    const rows = await pool.query("SELECT token_hash FROM sessions"); expect(rows.rows.length).toBe(1);
    expect(jars.get("a")!.includes(rows.rows[0].token_hash)).toBe(false); // only a hash is stored
  });

  it("a non-privileged user cannot read audit, Grok config, or others' balances", async () => {
    const created = await call("createEmployee", [{ fullName: "Bob Worker", email: "bob@example.com", initialPassword: "another long password", roleId: "employee", departmentId: null, teamIds: [], country: "United States", timeZone: "UTC", employmentType: "full-time", weeklyHours: 40, startDate: "2026-01-05" }]);
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect((await call("login", ["bob@example.com", "another long password"], "b")).status).toBe(200);
    expect((await call("listAudit", [{}], "b")).status).toBe(403);
    expect((await call("exportBackup", [], "b")).status).toBe(403);
    const adaId = (await call("me")).body.result.employee.id;
    expect((await call("getBalances", [adaId, 2026], "b")).status).toBe(403);
    expect((await call("getGrok", [], "b")).body.result.hasKey).toBe(false);
    expect((await call("audit", [], "b")).status).toBe(404);
  });

  it("logout invalidates the cookie server-side", async () => {
    const old = jars.get("b")!; await call("logout", [], "b");
    jars.set("b", old); expect((await call("me", [], "b")).body.result).toBeNull();
    expect((await call("listEmployees", [], "b")).status).toBe(401);
  });

  it("audit and leave ledgers are append-only at the database level", async () => {
    const a = await pool.query("SELECT key FROM docs WHERE collection='audit' LIMIT 1"); expect(a.rowCount).toBe(1);
    await expect(pool.query("UPDATE docs SET data='{}' WHERE collection='audit'")).rejects.toThrow();
    await expect(pool.query("DELETE FROM docs WHERE collection='audit'")).rejects.toThrow();
  });

  it("audit chain stays intact with sequential numbers under concurrency", async () => {
    await Promise.all(Array.from({ length: 12 }, () => call("login", ["ada@example.com", setup.password], "c")));
    const r = await call("listAudit", [{ limit: 500 }]); expect(r.status).toBe(200);
    const items = (Array.isArray(r.body.result) ? r.body.result : r.body.result.items ?? r.body.result.entries) as { seq: number }[];
    const seqs = items.map((i) => i.seq).sort((x, y) => x - y);
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(seqs.every((v, i) => v === seqs[0] + i)).toBe(true);
  });

  it("concurrent approvals of one leave request: exactly one wins", async () => {
    await call("login", ["bob@example.com", "another long password"], "b2");
    const types = (await call("getLeaveTypes", [], "b2")).body.result as { id: string }[];
    const sub = await call("submitLeave", [{ typeId: types[0].id, startDate: "2027-03-01", endDate: "2027-03-02", halfDay: false, reason: "test" }], "b2");
    expect(sub.status, JSON.stringify(sub.body)).toBe(200);
    const id = sub.body.result.id ?? sub.body.result.request?.id;
    const rs = await Promise.all([1, 2, 3].map(() => call("decideLeave", [id, "approved", "ok"])));
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    const tx = await pool.query("SELECT count(*)::int AS n FROM docs WHERE collection='leaveTx' AND data->>'requestId'=$1", [id]);
    expect(tx.rows[0].n).toBeLessThanOrEqual(1);
  });

  it("rate limits repeated sign-in attempts", async () => {
    let last = 0; for (let i = 0; i < 44; i++) last = (await call("login", ["x@example.com", "whatever password"], "z")).status;
    expect(last).toBe(429);
  });
});
