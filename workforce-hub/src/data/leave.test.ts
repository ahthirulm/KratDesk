import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { resetDbHandle } from "./store";
import * as svc from "./service";

const base = { jobTitle: "", teamIds: [], country: "UK", timeZone: "Europe/London", employmentType: "full-time" as const, weeklyHours: 40, startDate: "2025-01-06" };
async function world() {
  await svc.setupOrganization({ companyName: "DTiQ", fullName: "Ada Admin", email: "ada@example.com", password: "a-very-long-pass", timeZone: "UTC", country: "UK" });
  const admin = await svc.login("ada@example.com", "a-very-long-pass");
  const it = await svc.createDepartment(admin, "IT", "UTC"); const sup = await svc.createDepartment(admin, "Support", "UTC");
  const mk = async (name: string, dept: string, roleId: string, managerId: string | null = null) => {
    const e = await svc.createEmployee(admin, { ...base, fullName: name, email: `${name.toLowerCase()}@example.com`, departmentId: dept, managerId, roleId, initialPassword: "long-password-123" });
    return { e, s: await svc.login(e.email, "long-password-123") };
  };
  const mo = await mk("Mo", it.id, "dept-manager");
  const bob = await mk("Bob", it.id, "employee", mo.e.id);
  const sam = await mk("Sam", sup.id, "dept-manager");
  const hana = (async () => { const e = await svc.createEmployee(admin, { ...base, fullName: "Hana", email: "hana@example.com", departmentId: null, managerId: null, roleId: "hr-admin", initialPassword: "long-password-123" }); return { e, s: await svc.login(e.email, "long-password-123") }; })();
  return { admin, it, mo, bob, sam, hana: await hana };
}
beforeEach(() => { (globalThis as any).indexedDB = new IDBFactory(); resetDbHandle(); });
const Y = new Date().getFullYear() + 1; // future year so dates are never "in the past"
const d = (m: string) => `${Y}-${m}`;

describe("leave workflow", () => {
  it("routes to the line manager, updates balance on approval, notifies both sides", async () => {
    const w = await world();
    const req = await svc.submitLeave(w.bob.s, { typeId: "annual", startDate: d("03-03"), endDate: d("03-05"), halfDay: false, reason: "trip" });
    expect(req.routedTo).toEqual([w.mo.e.id]);
    expect((await svc.listNotifications(w.mo.s)).some((n) => n.title.includes("awaiting"))).toBe(true);
    expect((await svc.listNotifications(w.sam.s)).length).toBe(0); // other department not told
    expect((await svc.getBalances(w.bob.e.id, Y)).find((b) => b.typeId === "annual")!.pending).toBe(3);
    await svc.decideLeave(w.mo.s, req.id, "approved", "enjoy");
    const bal = (await svc.getBalances(w.bob.e.id, Y)).find((b) => b.typeId === "annual")!;
    expect([bal.used, bal.pending, bal.available]).toEqual([3, 0, 17]);
    expect((await svc.listNotifications(w.bob.s))[0].title).toBe("Leave approved");
  });

  it("blocks unauthorised deciders: employee, other-department manager, and self-approval", async () => {
    const w = await world();
    const req = await svc.submitLeave(w.bob.s, { typeId: "annual", startDate: d("03-03"), endDate: d("03-03"), halfDay: false, reason: "" });
    await expect(svc.decideLeave(w.bob.s, req.id, "approved", "")).rejects.toThrow(/Not permitted/);
    await expect(svc.decideLeave(w.sam.s, req.id, "approved", "")).rejects.toThrow(/Not permitted/);
    expect((await svc.listLeave(w.sam.s)).length).toBe(0);
    const moReq = await svc.submitLeave(w.mo.s, { typeId: "annual", startDate: d("04-01"), endDate: d("04-01"), halfDay: false, reason: "" });
    await expect(svc.decideLeave(w.mo.s, moReq.id, "approved", "me")).rejects.toThrow(/Not permitted/);
    expect(moReq.routedTo).toContain(w.admin.employee.id); // manager's own leave escalates to HR/admin
  });

  it("only one of two concurrent decisions wins", async () => {
    const w = await world();
    const req = await svc.submitLeave(w.bob.s, { typeId: "annual", startDate: d("03-03"), endDate: d("03-03"), halfDay: false, reason: "" });
    const r = await Promise.allSettled([svc.decideLeave(w.mo.s, req.id, "approved", ""), svc.decideLeave(w.mo.s, req.id, "rejected", "no")]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await svc.getBalances(w.bob.e.id, Y)).find((b) => b.typeId === "annual")!.used).toBeLessThanOrEqual(1);
  });

  it("supports a second HR stage when the leave type requires it", async () => {
    const w = await world();
    const req = await svc.submitLeave(w.bob.s, { typeId: "unpaid", startDate: d("05-05"), endDate: d("05-06"), halfDay: false, reason: "" });
    const after1 = await svc.decideLeave(w.mo.s, req.id, "approved", "");
    expect([after1.status, after1.stage]).toEqual(["pending", "hr"]);
    expect((await svc.listNotifications(w.hana.s)).some((n) => n.title.includes("HR"))).toBe(true);
    await expect(svc.decideLeave(w.mo.s, req.id, "approved", "")).rejects.toThrow(); // manager no longer eligible at HR stage (override needs justification)
    const done = await svc.decideLeave(w.hana.s, req.id, "approved", "");
    expect(done.status).toBe("approved");
    expect(done.decisions.map((x) => x.stage)).toEqual(["manager", "hr"]);
  });

  it("validates balance, overlap, restricted reasons, cancellation restore and adjustments", async () => {
    const w = await world();
    await expect(svc.submitLeave(w.bob.s, { typeId: "personal", startDate: d("06-02"), endDate: d("06-13"), halfDay: false, reason: "" })).rejects.toThrow(/Not enough/);
    const a = await svc.submitLeave(w.bob.s, { typeId: "sick", startDate: d("07-07"), endDate: d("07-08"), halfDay: false, reason: "migraine" });
    await expect(svc.submitLeave(w.bob.s, { typeId: "annual", startDate: d("07-08"), endDate: d("07-09"), halfDay: false, reason: "" })).rejects.toThrow(/Overlaps/);
    expect((await svc.listLeave(w.mo.s))[0].reason).toMatch(/Restricted/);      // manager cannot read medical-style reason
    expect((await svc.listLeave(w.hana.s))[0].reason).toBe("migraine");          // HR can
    await svc.decideLeave(w.mo.s, a.id, "approved", "");
    await svc.cancelLeave(w.bob.s, a.id);
    expect((await svc.getBalances(w.bob.e.id, Y)).find((b) => b.typeId === "sick")!.used).toBe(0);
    await expect(svc.adjustBalance(w.bob.s, w.bob.e.id, "annual", 5, "gimme")).rejects.toThrow(/Not permitted/);
    await expect(svc.adjustBalance(w.hana.s, w.bob.e.id, "annual", 5, "")).rejects.toThrow(/reason/);
    await svc.adjustBalance(w.hana.s, w.bob.e.id, "annual", 2, "Carryover from last year", Y);
    expect((await svc.getBalances(w.bob.e.id, Y)).find((b) => b.typeId === "annual")!.available).toBe(22);
  });

  it("writes readable audit sentences and login history", async () => {
    const w = await world();
    const req = await svc.submitLeave(w.bob.s, { typeId: "annual", startDate: d("03-03"), endDate: d("03-03"), halfDay: false, reason: "" });
    await svc.decideLeave(w.mo.s, req.id, "rejected", "Team is short that day");
    await expect(svc.login("bob@example.com", "wrong")).rejects.toThrow();
    await svc.logout(w.bob.s);
    const { entries, brokenAt } = await svc.listAudit(w.admin);
    expect(brokenAt).toBeNull();
    const text = entries.map((e) => `${e.actorName}: ${e.summary}`);
    expect(text.some((t) => t.includes("Mo: Rejected Bob's Annual Leave request") && t.includes("Team is short"))).toBe(true);
    expect(entries.filter((e) => e.action.startsWith("auth.")).map((e) => e.details?.result)).toEqual(expect.arrayContaining(["success", "failed", "logout"]));
  });
});
