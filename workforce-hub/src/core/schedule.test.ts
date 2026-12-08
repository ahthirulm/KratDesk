import { describe, expect, it } from "vitest";
import { findConflicts, liveState, weeklyHours, type ShiftLike } from "./schedule";

const S = (id: string, employeeId: string | null, date: string, start: string, end: string, label = "X", tz = "UTC"): ShiftLike => ({ id, employeeId, date, start, end, tz, label });

describe("conflicts", () => {
  it("five people on the same hours are not conflicts", () => {
    const shifts = ["a", "b", "c", "d", "e"].map((e, i) => S(String(i), e, "2026-12-07", "08:00", "16:00"));
    expect(findConflicts(shifts, []).size).toBe(0);
  });
  it("flags same-person overlap incl. overnight spill into next morning", () => {
    const c = findConflicts([S("1", "a", "2026-12-07", "22:00", "06:00"), S("2", "a", "2026-12-08", "05:00", "13:00")], []);
    expect(c.get("1")?.[0].kind).toBe("overlap"); expect(c.get("2")?.[0].kind).toBe("overlap");
  });
  it("flags short rest and leave clashes", () => {
    const c = findConflicts([S("1", "a", "2026-12-07", "14:00", "22:00"), S("2", "a", "2026-12-08", "02:00", "10:00"), S("3", "b", "2026-12-09", "08:00", "16:00")], [{ employeeId: "b", startDate: "2026-12-09", endDate: "2026-12-10" }]);
    expect(c.get("2")?.map((x) => x.kind)).toEqual(["rest"]); expect(c.get("3")?.map((x) => x.kind)).toEqual(["leave"]);
  });
  it("sums weekly hours, DST-aware", () => {
    expect(weeklyHours([S("1", "a", "2025-03-08", "22:00", "06:00", "N", "America/New_York"), S("2", "a", "2025-03-10", "09:00", "17:00", "D", "America/New_York")], "a")).toBe(15);
  });
});

describe("live state", () => {
  const T = (iso: string) => Date.parse(iso);
  const sh = [S("1", "a", "2026-12-08", "08:00", "16:00")];
  const base = { employeeId: "a", timeZone: "UTC", shifts: sh, onLeaveToday: false };
  it("working / break from real clock-in", () => {
    expect(liveState({ ...base, now: T("2026-12-08T10:00:00Z"), session: { start: "2026-12-08T08:02:00Z", breaks: [] } }).state).toBe("working");
    expect(liveState({ ...base, now: T("2026-12-08T10:00:00Z"), session: { start: "2026-12-08T08:02:00Z", breaks: [{ start: "2026-12-08T09:50:00Z" }] } }).state).toBe("break");
  });
  it("scheduled but not clocked in: starting, then late after grace", () => {
    expect(liveState({ ...base, now: T("2026-12-08T08:05:00Z") }).state).toBe("starting");
    const l = liveState({ ...base, now: T("2026-12-08T08:30:00Z") }); expect(l.state).toBe("late"); expect(l.flags).toContain("Not clocked in");
  });
  it("leave, upcoming, off", () => {
    expect(liveState({ ...base, now: T("2026-12-08T10:00:00Z"), onLeaveToday: true }).state).toBe("leave");
    expect(liveState({ ...base, now: T("2026-12-08T04:00:00Z") }).state).toBe("upcoming");
    expect(liveState({ ...base, now: T("2026-12-08T20:00:00Z") }).state).toBe("off");
  });
  it("flags a missing clock-out", () => {
    const r = liveState({ ...base, now: T("2026-12-08T17:00:00Z"), session: { start: "2026-12-08T08:00:00Z", breaks: [] } });
    expect(r.state).toBe("working"); expect(r.flags).toContain("Missing clock-out");
  });
  it("handles an overnight shift in another time zone", () => {
    const night = [S("n", "a", "2026-12-07", "22:00", "06:00", "US", "America/New_York")]; // 03:00Z..11:00Z on Dec 8
    expect(liveState({ ...base, timeZone: "America/New_York", shifts: night, now: T("2026-12-08T05:00:00Z"), session: { start: "2026-12-08T03:01:00Z", breaks: [] } }).shift?.label).toBe("US");
  });
});
