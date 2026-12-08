import { sha256Hex } from "./crypto";

export interface AuditEntry {
  seq: number; at: string; actorId: string; actorName?: string; action: string; target: string; summary?: string; details?: Record<string, unknown>;
  before?: unknown; after?: unknown; prevHash: string; hash: string;
}

const canonical = (e: Omit<AuditEntry, "hash">) =>
  JSON.stringify([e.seq, e.at, e.actorId, e.action, e.target, e.before ?? null, e.after ?? null, e.prevHash, ...(e.summary !== undefined || e.actorName !== undefined || e.details !== undefined ? [e.actorName ?? null, e.summary ?? null, e.details ?? null] : [])]);

/** Tamper-evident chain: each entry commits to the previous hash. */
export async function appendEntry(prev: AuditEntry | undefined, input: Pick<AuditEntry, "actorId" | "actorName" | "action" | "target" | "before" | "after" | "summary" | "details">, at = new Date()): Promise<AuditEntry> {
  const base = { seq: (prev?.seq ?? 0) + 1, at: at.toISOString(), ...input, prevHash: prev?.hash ?? "GENESIS" };
  return { ...base, hash: await sha256Hex(canonical(base)) };
}

/** Returns the seq of the first broken entry, or null if the chain is intact. */
export async function verifyChain(entries: AuditEntry[]): Promise<number | null> {
  let prev = "GENESIS";
  for (const e of entries) {
    const { hash, ...rest } = e;
    if (rest.prevHash !== prev || (await sha256Hex(canonical(rest))) !== hash) return e.seq;
    prev = hash;
  }
  return null;
}
