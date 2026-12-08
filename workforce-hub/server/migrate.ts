import type pg from "pg";

/** Ordered, idempotent migrations tracked in schema_migrations. Never edit an applied migration: add a new one. */
const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  { id: 1, name: "documents", sql: `
    CREATE TABLE IF NOT EXISTS docs (
      collection text NOT NULL, key text NOT NULL, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (collection, key));
    CREATE INDEX IF NOT EXISTS docs_collection_idx ON docs (collection);` },
  { id: 2, name: "sessions", sql: `
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY, employee_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      last_seen timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_employee_idx ON sessions (employee_id);` },
  { id: 3, name: "append-only audit and leave ledger", sql: `
    CREATE OR REPLACE FUNCTION forbid_ledger_change() RETURNS trigger AS $$
    BEGIN
      IF OLD.collection IN ('audit', 'leaveTx') THEN RAISE EXCEPTION '% records are append-only', OLD.collection; END IF;
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
    END $$ LANGUAGE plpgsql;
    DROP TRIGGER IF EXISTS docs_ledger_guard ON docs;
    CREATE TRIGGER docs_ledger_guard BEFORE UPDATE OR DELETE ON docs FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();` },
];

export async function migrate(pool: pg.Pool, log: (m: string) => void = () => undefined) {
  const c = await pool.connect();
  try {
    await c.query("SELECT pg_advisory_lock(727274)");                       // one migrator at a time
    await c.query("CREATE TABLE IF NOT EXISTS schema_migrations (id int PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
    const done = new Set((await c.query("SELECT id FROM schema_migrations")).rows.map((r) => r.id as number));
    for (const m of MIGRATIONS) {
      if (done.has(m.id)) continue;
      await c.query("BEGIN"); try { await c.query(m.sql); await c.query("INSERT INTO schema_migrations (id, name) VALUES ($1, $2)", [m.id, m.name]); await c.query("COMMIT"); log(`migration ${m.id} ${m.name} applied`); }
      catch (e) { await c.query("ROLLBACK"); throw e; }
    }
  } finally { await c.query("SELECT pg_advisory_unlock(727274)").catch(() => undefined); c.release(); }
}
