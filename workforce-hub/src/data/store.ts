/** Minimal IndexedDB persistence. One object store per collection, keyed by `id` (or `key`). */
export const COLLECTIONS = ["employees", "departments", "teams", "roles", "assignments", "accounts", "audit", "kv", "leaveRequests", "leaveTx", "notifications", "shifts", "attendance", "tasks"] as const;
export type Collection = (typeof COLLECTIONS)[number];
export type MutateFn = <T>(cur: T | undefined) => { value: T; extra?: { c: Collection; put: unknown }[] };
/** Storage contract. Browser mode uses IndexedDB; the server plugs in Postgres via setBackend(). */
export interface Backend {
  all<T>(c: Collection): Promise<T[]>;
  get<T>(c: Collection, key: IDBValidKey): Promise<T | undefined>;
  put<T>(c: Collection, v: T): Promise<IDBValidKey>;
  del(c: Collection, key: IDBValidKey): Promise<undefined>;
  clear(cs: readonly Collection[]): Promise<void>;
  mutate<T>(c: Collection, key: IDBValidKey, fn: (cur: T | undefined) => { value: T; extra?: { c: Collection; put: unknown }[] }): Promise<T>;
  batch(ops: { c: Collection; put: unknown }[]): Promise<void>;
}

const KEY_PATH: Partial<Record<Collection, string>> = { accounts: "employeeId", audit: "seq", kv: "key" };
const keyOf = (c: Collection) => KEY_PATH[c] ?? "id";

let dbp: Promise<IDBDatabase> | null = null;
export function openDb(name = "dtiq-workforce-hub"): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 3);
    req.onupgradeneeded = () => { for (const c of COLLECTIONS) if (!req.result.objectStoreNames.contains(c)) req.result.createObjectStore(c, { keyPath: keyOf(c) }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
export function resetDbHandle() { dbp = null; }

function run<T>(c: Collection | Collection[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(c, mode);
    const r = fn(tx);
    tx.oncomplete = () => resolve((r ? (r as IDBRequest<T>).result : undefined) as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

const idbStore: Backend = {
  all: <T>(c: Collection) => run<T[]>(c, "readonly", (tx) => tx.objectStore(c).getAll()),
  get: <T>(c: Collection, key: IDBValidKey) => run<T | undefined>(c, "readonly", (tx) => tx.objectStore(c).get(key)),
  put: <T>(c: Collection, v: T) => run<IDBValidKey>(c, "readwrite", (tx) => tx.objectStore(c).put(v)),
  del: (c: Collection, key: IDBValidKey) => run<undefined>(c, "readwrite", (tx) => tx.objectStore(c).delete(key)),
  clear: (cs: readonly Collection[]) => run<void>([...cs], "readwrite", (tx) => { cs.forEach((c) => tx.objectStore(c).clear()); }),
  /**
   * Atomic read-modify-write in ONE transaction (prevents double approvals / lost updates).
   * `fn` must be synchronous: it receives the current value and returns the new value plus extra writes, or throws to abort.
   */
  mutate: <T>(c: Collection, key: IDBValidKey, fn: (cur: T | undefined) => { value: T; extra?: { c: Collection; put: unknown }[] }) =>
    openDb().then((db) => new Promise<T>((resolve, reject) => {
      const extraCols = ["leaveTx", "notifications"] as Collection[];
      const tx = db.transaction([...new Set([c, ...extraCols])], "readwrite");
      let out: T; let err: unknown;
      const g = tx.objectStore(c).get(key);
      g.onsuccess = () => {
        try { const r = fn(g.result as T | undefined); out = r.value; tx.objectStore(c).put(r.value); r.extra?.forEach((e) => tx.objectStore(e.c).put(e.put)); }
        catch (e) { err = e; tx.abort(); }
      };
      tx.oncomplete = () => resolve(out);
      tx.onabort = () => reject(err ?? tx.error);
      tx.onerror = () => reject(err ?? tx.error);
    })),
  /** Atomic multi-collection write. */
  batch: (ops: { c: Collection; put: unknown }[]) =>
    run<void>([...new Set(ops.map((o) => o.c))], "readwrite", (tx) => { ops.forEach((o) => tx.objectStore(o.c).put(o.put)); }),
};

let backend: Backend = idbStore;
export const setBackend = (b: Backend) => { backend = b; };
export const KEY_PATHS = KEY_PATH;
export const store: Backend = {
  all: (c) => backend.all(c), get: (c, k) => backend.get(c, k), put: (c, v) => backend.put(c, v), del: (c, k) => backend.del(c, k),
  clear: (cs) => backend.clear(cs), mutate: (c, k, fn) => backend.mutate(c, k, fn), batch: (ops) => backend.batch(ops),
};
