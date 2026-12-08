import pg from "pg";
import { KEY_PATHS, type Backend, type Collection } from "../src/data/store";

const keyOf = (c: Collection, v: unknown) => String((v as Record<string, unknown>)[KEY_PATHS[c] ?? "id"]);
type Q = { query: pg.Pool["query"] };

const UPSERT = "INSERT INTO docs (collection, key, data) VALUES ($1, $2, $3) ON CONFLICT (collection, key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()";

/** Postgres implementation of the app's storage contract: one JSONB document table, real transactions and row locks. */
export function createPgBackend(pool: pg.Pool): Backend {
  const put = (q: Q, c: Collection, v: unknown) => q.query(UPSERT, [c, keyOf(c, v), JSON.stringify(v)]);
  async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try { await client.query("BEGIN"); const r = await fn(client); await client.query("COMMIT"); return r; }
    catch (e) { await client.query("ROLLBACK").catch(() => undefined); throw e; }
    finally { client.release(); }
  }
  return {
    async all<T>(c: Collection) { const r = await pool.query("SELECT data FROM docs WHERE collection = $1", [c]); return r.rows.map((x) => x.data as T); },
    async get<T>(c: Collection, key: IDBValidKey) { const r = await pool.query("SELECT data FROM docs WHERE collection = $1 AND key = $2", [c, String(key)]); return r.rows[0]?.data as T | undefined; },
    async put<T>(c: Collection, v: T) { await put(pool, c, v); return keyOf(c, v); },
    async del(c, key) { await pool.query("DELETE FROM docs WHERE collection = $1 AND key = $2", [c, String(key)]); return undefined; },
    async clear(cs) { await pool.query("DELETE FROM docs WHERE collection = ANY($1)", [[...cs]]); },
    batch: (ops) => tx(async (cl) => { for (const o of ops) await put(cl, o.c, o.put); }),
    mutate: <T>(c: Collection, key: IDBValidKey, fn: (cur: T | undefined) => { value: T; extra?: { c: Collection; put: unknown }[] }) => tx(async (cl) => {
      const r = await cl.query("SELECT data FROM docs WHERE collection = $1 AND key = $2 FOR UPDATE", [c, String(key)]);
      const out = fn(r.rows[0]?.data as T | undefined);            // throws => ROLLBACK
      await put(cl, c, out.value);
      for (const e of out.extra ?? []) await put(cl, e.c, e.put);
      return out.value;
    }),
  };
}
