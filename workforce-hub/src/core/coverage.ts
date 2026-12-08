/** Coverage is computed per slot against staffing requirements; overlapping shifts of different people are NOT conflicts. */
export interface Requirement { start: number; end: number; min: number; target?: number; max?: number } // epoch ms
export interface Assignment { employeeId: string; start: number; end: number }
export type Level = "none" | "ok" | "warning" | "under" | "over";

export function coverageSlots(reqs: Requirement[], assigns: Assignment[], from: number, to: number, slotMs = 15 * 60_000) {
  const out: { at: number; staffed: number; min: number; level: Level }[] = [];
  for (let t = from; t < to; t += slotMs) {
    const active = reqs.filter((r) => r.start <= t && t < r.end);
    const min = Math.max(0, ...active.map((r) => r.min));
    const target = Math.max(0, ...active.map((r) => r.target ?? r.min));
    const max = active.some((r) => r.max !== undefined) ? Math.min(...active.filter((r) => r.max !== undefined).map((r) => r.max!)) : Infinity;
    const staffed = new Set(assigns.filter((a) => a.start <= t && t < a.end).map((a) => a.employeeId)).size;
    const level: Level = active.length === 0 ? "none" : staffed < min ? "under" : staffed > max ? "over" : staffed < target ? "warning" : "ok";
    out.push({ at: t, staffed, min, level });
  }
  return out;
}

/** The only overlap that is a conflict: the SAME employee double-booked. */
export function doubleBookings(assigns: Assignment[]): [Assignment, Assignment][] {
  const res: [Assignment, Assignment][] = [];
  const by = new Map<string, Assignment[]>();
  for (const a of assigns) by.set(a.employeeId, [...(by.get(a.employeeId) ?? []), a]);
  for (const list of by.values()) {
    list.sort((x, y) => x.start - y.start);
    for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].end) res.push([list[i - 1], list[i]]);
  }
  return res;
}
