import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
export const ABSOLUTE_HOURS = 12;

/** Opaque random tokens; only the SHA-256 is stored, so a database leak cannot be replayed as a login. */
export function createSessions(pool: pg.Pool) {
  return {
    async create(employeeId: string): Promise<string> {
      const token = randomBytes(32).toString("base64url");
      await pool.query("INSERT INTO sessions (token_hash, employee_id, expires_at) VALUES ($1, $2, now() + ($3 || ' hours')::interval)", [hash(token), employeeId, String(ABSOLUTE_HOURS)]);
      return token;
    },
    /** Returns the employee id if the token is valid and not idle longer than idleMinutes; refreshes last_seen. */
    async resolve(token: string | undefined, idleMinutes: number): Promise<string | null> {
      if (!token) return null;
      const r = await pool.query("UPDATE sessions SET last_seen = now() WHERE token_hash = $1 AND expires_at > now() AND last_seen > now() - ($2 || ' minutes')::interval RETURNING employee_id", [hash(token), String(idleMinutes)]);
      return r.rows[0]?.employee_id ?? null;
    },
    async destroy(token: string | undefined) { if (token) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hash(token)]); },
    async destroyAllFor(employeeId: string) { await pool.query("DELETE FROM sessions WHERE employee_id = $1", [employeeId]); },
    async purge() { await pool.query("DELETE FROM sessions WHERE expires_at < now() OR last_seen < now() - interval '2 days'"); },
  };
}
export type Sessions = ReturnType<typeof createSessions>;
