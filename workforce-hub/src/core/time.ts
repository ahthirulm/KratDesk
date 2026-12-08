/** Time-zone helpers built on Intl (handles DST via the IANA database in the browser). */
export function isValidTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}

/** Offset (ms) of `tz` from UTC at instant `d`. */
export function tzOffsetMs(d: Date, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/**
 * Convert a wall-clock time in `tz` to a UTC instant.
 * Nonexistent times (spring-forward gap) shift forward; ambiguous times (fall-back) pick the first occurrence.
 */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - tzOffsetMs(new Date(guess), tz);
  const off2 = tzOffsetMs(new Date(t), tz);
  t = guess - off2;
  // fall-back ambiguity: prefer earlier instant if an earlier offset also yields the same wall time
  const earlier = guess - tzOffsetMs(new Date(t - 3600_000), tz);
  if (earlier < t && tzOffsetMs(new Date(earlier), tz) === tzOffsetMs(new Date(t - 3600_000), tz)) return new Date(earlier);
  return new Date(t);
}

export interface ShiftSpec { date: string; start: string; end: string; tz: string } // date YYYY-MM-DD, times HH:mm

/** Shift instants; an end <= start means the shift crosses midnight (ends next day). Duration is real elapsed time, DST-correct. */
export function shiftToUtc(s: ShiftSpec): { start: Date; end: Date; hours: number } {
  const [y, m, d] = s.date.split("-").map(Number);
  const [sh, sm] = s.start.split(":").map(Number);
  const [eh, em] = s.end.split(":").map(Number);
  const start = zonedToUtc(y, m, d, sh, sm, s.tz);
  const overnight = eh * 60 + em <= sh * 60 + sm;
  const end = zonedToUtc(y, m, d + (overnight ? 1 : 0), eh, em, s.tz);
  return { start, end, hours: (end.getTime() - start.getTime()) / 3600_000 };
}

export function formatInZone(d: Date, tz: string, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" }) {
  return new Intl.DateTimeFormat(undefined, { timeZone: tz, ...opts }).format(d);
}
