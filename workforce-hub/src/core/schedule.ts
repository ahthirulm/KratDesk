import { shiftToUtc, type ShiftSpec } from "./time";

export interface ShiftLike extends ShiftSpec { id: string; employeeId: string | null; label: string }
export interface Span { start: number; end: number }
export const spanOf = (s: ShiftSpec): Span & { hours: number } => { const r = shiftToUtc(s); return { start: r.start.getTime(), end: r.end.getTime(), hours: r.hours }; };

export interface LeaveDay { employeeId: string; startDate: string; endDate: string }
export interface Conflict { kind: "overlap" | "leave" | "rest"; message: string }

/**
 * Real conflicts only. Different people on the same hours are NOT a conflict (coverage is separate).
 * - overlap: the same person is double-booked
 * - leave: shift falls on an approved leave day
 * - rest: less than `minRestHours` between two shifts of the same person
 */
export function findConflicts(shifts: ShiftLike[], leaves: LeaveDay[], minRestHours = 8): Map<string, Conflict[]> {
  const out = new Map<string, Conflict[]>(); const add = (id: string, c: Conflict) => out.set(id, [...(out.get(id) ?? []), c]);
  const by = new Map<string, { s: ShiftLike; sp: Span }[]>();
  for (const s of shifts) if (s.employeeId) by.set(s.employeeId, [...(by.get(s.employeeId) ?? []), { s, sp: spanOf(s) }]);
  for (const [emp, list] of by) {
    list.sort((a, b) => a.sp.start - b.sp.start);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (b.sp.start < a.sp.end) { add(a.s.id, { kind: "overlap", message: `Overlaps ${b.s.label} on ${b.s.date}` }); add(b.s.id, { kind: "overlap", message: `Overlaps ${a.s.label} on ${a.s.date}` }); }
      else if ((b.sp.start - a.sp.end) / 3600_000 < minRestHours) { const h = Math.round(((b.sp.start - a.sp.end) / 3600_000) * 10) / 10; add(b.s.id, { kind: "rest", message: `Only ${h}h rest after previous shift (minimum ${minRestHours}h)` }); }
    }
    for (const { s } of list) if (leaves.some((l) => l.employeeId === emp && s.date >= l.startDate && s.date <= l.endDate)) add(s.id, { kind: "leave", message: "Scheduled during approved leave" });
  }
  return out;
}

export const weeklyHours = (shifts: ShiftLike[], employeeId: string) => Math.round(shifts.filter((s) => s.employeeId === employeeId).reduce((a, s) => a + spanOf(s).hours, 0) * 10) / 10;

export type LiveState = "working" | "break" | "late" | "starting" | "upcoming" | "leave" | "off";
export interface LiveInput {
  now: number; employeeId: string; timeZone: string;
  shifts: ShiftLike[]; /* this person's published shifts around now */
  session?: { start: string; end?: string; breaks: { start: string; end?: string }[] };
  onLeaveToday: boolean; graceMin?: number; upcomingHours?: number;
}
export interface LiveResult { state: LiveState; shift?: ShiftLike; nextShift?: ShiftLike; flags: string[] }

/** Single source of truth for "who is where right now". Attendance (real clock-in) beats the schedule; leave beats off-shift. */
export function liveState(i: LiveInput): LiveResult {
  const grace = (i.graceMin ?? 10) * 60_000, flags: string[] = [];
  const mine = i.shifts.filter((s) => s.employeeId === i.employeeId).map((s) => ({ s, sp: spanOf(s) })).sort((a, b) => a.sp.start - b.sp.start);
  const current = mine.find((x) => x.sp.start <= i.now && i.now < x.sp.end);
  const next = mine.find((x) => x.sp.start > i.now);
  const open = i.session && !i.session.end ? i.session : undefined;
  if (open) {
    const onBreak = open.breaks.some((b) => !b.end);
    const lastEnd = mine.filter((x) => x.sp.end <= i.now).at(-1)?.sp.end;
    if (!current && lastEnd && i.now - lastEnd > 30 * 60_000) flags.push("Missing clock-out");
    if (onBreak && open.breaks.at(-1)?.start && i.now - Date.parse(open.breaks.at(-1)!.start) > 60 * 60_000) flags.push("Long break");
    if (i.onLeaveToday) flags.push("Clocked in while on leave");
    return { state: onBreak ? "break" : "working", shift: current?.s, nextShift: next?.s, flags };
  }
  if (i.onLeaveToday) return { state: "leave", nextShift: next?.s, flags };
  if (current) return { state: i.now - current.sp.start > grace ? "late" : "starting", shift: current.s, nextShift: next?.s, flags: i.now - current.sp.start > grace ? ["Not clocked in"] : [] };
  if (next && next.sp.start - i.now <= (i.upcomingHours ?? 8) * 3600_000) return { state: "upcoming", nextShift: next.s, flags };
  return { state: "off", nextShift: next?.s, flags };
}
