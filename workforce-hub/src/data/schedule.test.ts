import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { resetDbHandle } from "./store";
import * as svc from "./service";

const base = { jobTitle: "", country: "UK", timeZone: "UTC", employmentType: "full-time" as const, weeklyHours: 40, startDate: "2025-01-06" };
async function world() {
  await svc.setupOrganization({ companyName: "DTiQ", fullName: "Ada Admin", email: "ada@example.com", password: "a-very-long-pass", timeZone: "UTC", country: "UK" });
  const admin = await svc.login("ada@example.com", "a-very-long-pass");
  const it = await svc.createDepartment(admin, "IT", "UTC"), sup = await svc.createDepartment(admin, "Support", "UTC");
  const team = await svc.createTeam(admin, it.id, "Time Shift - SL");
  const mk = async (name: string, dept: string, roleId: string, teamIds: string[] = [], managerId: string | null = null) => {
    const e = await svc.createEmployee(admin, { ...base, fullName: name, email: `${name.toLowerCase()}@example.com`, departmentId: dept, teamIds, managerId, roleId, initialPassword: "long-password-123" });
    return { e, s: await svc.login(e.email, "long-password-123") };
  };
  return { admin, it, sup, team, mo: await mk("Mo", it.id, "dept-manager"), bob: await mk("Bob", it.id, "employee", [team.id]), sam: await mk("Sam", sup.id, "dept-manager") , mk };
}
beforeEach(() => { (globalThis as any).indexedDB = new IDBFactory(); resetDbHandle(); });
const MON = "2026-12-07";

describe("schedule", () => {
  it("manager schedules in own department only; drafts are hidden from the employee until published", async () => {
    const w = await world();
    const sh = await svc.saveShift(w.mo.s, { employeeId: w.bob.e.id, teamId: w.team.id, date: MON, start: "08:00", end: "16:00", label: "AUS/APAC+", color: "green" });
    expect(sh.status).toBe("draft");
    await expect(svc.saveShift(w.sam.s, { employeeId: w.bob.e.id, teamId: null, date: MON, start: "08:00", end: "16:00", label: "X", color: "blue" })).rejects.toThrow(/Not permitted/);
    await expect(svc.saveShift(w.bob.s, { employeeId: w.bob.e.id, teamId: null, date: MON, start: "08:00", end: "16:00", label: "X", color: "blue" })).rejects.toThrow(/Not permitted/);
    expect((await svc.loadSchedule(w.bob.s, MON)).shifts).toHaveLength(0);
    expect((await svc.loadSchedule(w.sam.s, MON)).people.map((p) => p.fullName)).toEqual(["Sam"]); // support manager cannot see IT people
    expect((await svc.loadSchedule(w.mo.s, MON)).shifts).toHaveLength(1);
    const r = await svc.publishWeek(w.mo.s, MON); expect(r.published).toBe(1);
    expect((await svc.loadSchedule(w.bob.s, MON)).shifts).toHaveLength(1);
    expect((await svc.listNotifications(w.bob.s)).some((n) => n.title.includes("published"))).toBe(true);
  });

  it("detects conflicts, shows approved leave, supports open shifts, move and copy", async () => {
    const w = await world();
    const a = await svc.saveShift(w.mo.s, { employeeId: w.bob.e.id, teamId: w.team.id, date: MON, start: "22:00", end: "06:00", label: "US", color: "blue" });
    const b = await svc.saveShift(w.mo.s, { employeeId: w.bob.e.id, teamId: w.team.id, date: "2026-12-08", start: "05:00", end: "13:00", label: "APAC", color: "orange" });
    let d = await svc.loadSchedule(w.mo.s, MON);
    expect(d.conflicts[a.id]?.[0].kind).toBe("overlap"); expect(d.conflicts[b.id]?.[0].kind).toBe("overlap");
    await svc.saveShift(w.mo.s, { employeeId: null, teamId: w.team.id, departmentId: w.it.id, date: "2026-12-09", start: "08:00", end: "16:00", label: "Open", color: "gray" });
    expect((await svc.loadSchedule(w.mo.s, MON)).shifts.some((x) => x.employeeId === null)).toBe(true);
    await svc.moveShift(w.mo.s, b.id, w.bob.e.id, "2026-12-10", w.team.id);
    d = await svc.loadSchedule(w.mo.s, MON); expect(Object.keys(d.conflicts)).toHaveLength(0);
    const lv = await svc.submitLeave(w.bob.s, { typeId: "annual", startDate: "2026-12-10", endDate: "2026-12-10", halfDay: false, reason: "" });
    await svc.decideLeave(w.mo.s, lv.id, "approved", "");
    d = await svc.loadSchedule(w.mo.s, MON); expect(d.leave).toHaveLength(1); expect(d.conflicts[b.id]?.[0].kind).toBe("leave");
    expect(await svc.copyWeek(w.mo.s, MON, "2026-12-14")).toBe(3);
    await expect(svc.saveShift(w.mo.s, { employeeId: w.bob.e.id, teamId: null, date: MON, start: "00:00", end: "23:59", label: "Long", color: "blue" })).rejects.toThrow(/too long/);
  });

  it("live board reflects clock-in, break, late, leave and privacy scope", async () => {
    const w = await world();
    const now = new Date(); const day = now.toISOString().slice(0, 10);
    const hh = (d: Date) => d.toISOString().slice(11, 16);
    const start = new Date(now.getTime() - 60 * 60_000), end = new Date(now.getTime() + 3 * 3600_000);
    if (hh(start) > hh(end) || day !== start.toISOString().slice(0, 10)) return; // skip near midnight UTC
    const bob2 = await w.mk("Rita", w.it.id, "employee", [w.team.id]);
    for (const emp of [w.bob.e, bob2.e]) await svc.saveShift(w.mo.s, { employeeId: emp.id, teamId: w.team.id, date: day, start: hh(start), end: hh(end), label: "Now", color: "blue" });
    for (let i = 0; i < 7; i++) await svc.publishWeek(w.mo.s, new Date(Date.parse(day) - i * 86400_000).toISOString().slice(0, 10)); // any week containing today
    let board = await svc.liveBoard(w.mo.s);
    expect(board.find((p) => p.employee.id === w.bob.e.id)!.result.state).toBe("late");
    await svc.clockIn(w.bob.s);
    expect((await svc.liveBoard(w.mo.s)).find((p) => p.employee.id === w.bob.e.id)!.result.state).toBe("working");
    await svc.startBreak(w.bob.s); await expect(svc.startBreak(w.bob.s)).rejects.toThrow();
    expect((await svc.liveBoard(w.mo.s)).find((p) => p.employee.id === w.bob.e.id)!.result.state).toBe("break");
    await svc.endBreak(w.bob.s); await svc.clockOut(w.bob.s); await expect(svc.clockOut(w.bob.s)).rejects.toThrow();
    expect((await svc.liveBoard(w.sam.s)).map((p) => p.employee.fullName)).toEqual(["Sam"]);
    board = await svc.liveBoard(w.mo.s); expect(board.length).toBeGreaterThanOrEqual(3);
  });
});
