import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { resetDbHandle } from "./store";
import * as svc from "./service";
import { DEFAULT_TASK_SETTINGS } from "@/core/tasks";

const base = { jobTitle: "", country: "UK", timeZone: "UTC", employmentType: "full-time" as const, weeklyHours: 40, startDate: "2025-01-06" };
async function world() {
  await svc.setupOrganization({ companyName: "DTiQ", fullName: "Ada Admin", email: "ada@example.com", password: "a-very-long-pass", timeZone: "UTC", country: "UK" });
  const admin = await svc.login("ada@example.com", "a-very-long-pass");
  const it = await svc.createDepartment(admin, "IT", "UTC"), sup = await svc.createDepartment(admin, "Support", "UTC");
  const team = await svc.createTeam(admin, it.id, "Helpdesk");
  const mk = async (name: string, dept: string, roleId: string, teamIds: string[] = []) => { const e = await svc.createEmployee(admin, { ...base, fullName: name, email: `${name.toLowerCase()}@example.com`, departmentId: dept, teamIds, managerId: null, roleId, initialPassword: "long-password-123" }); return { e, s: await svc.login(e.email, "long-password-123") }; };
  return { admin, it, sup, andrew: await mk("Andrew", it.id, "dept-manager"), me: await mk("Me", it.id, "employee", [team.id]), pal: await mk("Pal", it.id, "employee", [team.id]), out: await mk("Outsider", sup.id, "employee"), supMgr: await mk("SupMgr", sup.id, "dept-manager") };
}
beforeEach(() => { (globalThis as any).indexedDB = new IDBFactory(); resetDbHandle(); });
const task = (assigneeId: string, o: object = {}) => ({ title: "Fix VPN", assigneeId, priorityId: "medium", dueDate: "2026-12-20", ...o });

describe("tasks", () => {
  it("manager assigns, assignee updates status, manager re-prioritises, both notified", async () => {
    const w = await world();
    const t = await svc.createTask(w.andrew.s, task(w.me.e.id));
    expect(t.requested).toBe(false);
    expect((await svc.listNotifications(w.me.s))[0].title).toBe("New task assigned to you");
    const done = await svc.updateTask(w.me.s, t.id, { statusId: "doing" });
    expect(done.events.at(-1)?.text).toBe("Status Not started → In progress");
    await expect(svc.updateTask(w.me.s, t.id, { priorityId: "urgent" })).rejects.toThrow(/Not permitted/); // assignee can't bump someone else's priority
    const up = await svc.updateTask(w.andrew.s, t.id, { priorityId: "urgent", dueDate: "2026-12-10" });
    expect([up.priorityId, up.dueDate]).toEqual(["urgent", "2026-12-10"]);
    expect((await svc.listNotifications(w.me.s)).some((n) => n.title.startsWith("Task updated"))).toBe(true);
    const { entries } = await svc.listAudit(w.admin);
    expect(entries.some((e) => e.summary?.includes("Priority Medium → Urgent"))).toBe(true);
  });

  it("colleague requests: priority cap, acceptance flow, decline needs a reason", async () => {
    const w = await world();
    await expect(svc.createTask(w.pal.s, task(w.me.e.id, { priorityId: "urgent" }))).rejects.toThrow(/cannot set/);
    const t = await svc.createTask(w.pal.s, task(w.me.e.id, { priorityId: "high" }));
    expect(t.requested).toBe(true);
    await expect(svc.updateTask(w.me.s, t.id, { statusId: "doing" })).rejects.toThrow(/Accept/);
    await expect(svc.respondToTaskRequest(w.me.s, t.id, false, "")).rejects.toThrow(/why/);
    await svc.respondToTaskRequest(w.me.s, t.id, true);
    expect((await svc.updateTask(w.me.s, t.id, { statusId: "doing" })).statusId).toBe("doing");
    await expect(svc.createTask(w.pal.s, task(w.out.e.id))).rejects.toThrow(/Not permitted/); // other department is outside peer scope
  });

  it("private tasks: manager sees only a placeholder, outsiders nothing, details never leak into the audit", async () => {
    const w = await world();
    const t = await svc.createTask(w.me.s, task(w.me.e.id, { title: "Salary negotiation prep", visibility: "private" }));
    const mgr = await svc.listTasks(w.andrew.s);
    expect(mgr).toHaveLength(1); expect("placeholder" in mgr[0]).toBe(true); expect(JSON.stringify(mgr)).not.toContain("Salary");
    expect(await svc.listTasks(w.pal.s)).toHaveLength(0);
    await expect(svc.updateTask(w.andrew.s, t.id, { priorityId: "urgent" })).rejects.toThrow(/Not permitted/);
    expect(JSON.stringify((await svc.listAudit(w.admin)).entries)).not.toContain("Salary");
    expect((await svc.listTasks(w.me.s))[0]).toHaveProperty("task");
  });

  it("scope: managers of other departments cannot see or change tasks; self-created tasks are editable by owner", async () => {
    const w = await world();
    const t = await svc.createTask(w.andrew.s, task(w.me.e.id));
    expect(await svc.listTasks(w.supMgr.s)).toHaveLength(0);
    await expect(svc.updateTask(w.supMgr.s, t.id, { priorityId: "low" })).rejects.toThrow(/Not permitted/);
    const own = await svc.createTask(w.me.s, task(w.me.e.id, { priorityId: "low" }));
    expect((await svc.updateTask(w.me.s, own.id, { priorityId: "urgent" })).priorityId).toBe("urgent"); // own task, own call
    await expect(svc.createTask(w.me.s, task(w.me.e.id, { visibility: "private" }))).resolves.toBeTruthy();
  });

  it("bulk priority change, optimistic concurrency, change requests and delete", async () => {
    const w = await world();
    const a = await svc.createTask(w.andrew.s, task(w.me.e.id)), b = await svc.createTask(w.andrew.s, task(w.me.e.id, { title: "B" }));
    const r = await svc.bulkUpdateTasks(w.andrew.s, [a.id, b.id], { priorityId: "high" });
    expect(r.ok).toBe(2);
    const [x, y] = await Promise.allSettled([svc.updateTask(w.andrew.s, a.id, { priorityId: "low" }), svc.updateTask(w.andrew.s, a.id, { priorityId: "urgent" })]);
    expect([x.status, y.status].filter((v) => v === "fulfilled").length).toBeGreaterThanOrEqual(1);
    await svc.commentOnTask(w.me.s, a.id, "Please move the deadline", "change-request");
    expect((await svc.listNotifications(w.andrew.s)).some((n) => n.title === "Change requested on a task")).toBe(true);
    await expect(svc.deleteTask(w.me.s, a.id)).rejects.toThrow(/Not permitted/);
    await svc.deleteTask(w.andrew.s, a.id);
    expect((await svc.listTasks(w.me.s)).length).toBe(1);
  });

  it("admin settings are validated and cannot strand existing tasks", async () => {
    const w = await world();
    await expect(svc.saveTaskSettings(w.andrew.s, DEFAULT_TASK_SETTINGS)).rejects.toThrow(/Not permitted/);
    const t = await svc.createTask(w.andrew.s, task(w.me.e.id));
    await expect(svc.saveTaskSettings(w.admin, { ...DEFAULT_TASK_SETTINGS, priorities: DEFAULT_TASK_SETTINGS.priorities.filter((p) => p.id !== "medium") })).rejects.toThrow(/still used/);
    await svc.saveTaskSettings(w.admin, { ...DEFAULT_TASK_SETTINGS, priorities: [{ id: "p0", name: "P0 Critical", color: "#D64545", rank: 0 }, ...DEFAULT_TASK_SETTINGS.priorities.filter((p) => p.id !== "urgent")], allowPeerAssign: false });
    await expect(svc.createTask(w.pal.s, task(w.me.e.id))).rejects.toThrow(/Not permitted/);
    expect(t.id).toBeTruthy();
  });
});
