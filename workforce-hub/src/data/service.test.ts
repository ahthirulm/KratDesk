import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { resetDbHandle } from "./store";
import * as svc from "./service";

const setup = { companyName: "DTiQ", fullName: "Ada Admin", email: "ada@example.com", password: "a-very-long-pass", timeZone: "Asia/Colombo", country: "Sri Lanka" };

beforeEach(() => { (globalThis as any).indexedDB = new IDBFactory(); resetDbHandle(); });

describe("service", () => {
  it("sets up once, logs in, locks out after repeated failures", async () => {
    await svc.setupOrganization(setup);
    await expect(svc.setupOrganization(setup)).rejects.toThrow("Already set up");
    expect((await svc.login("ADA@example.com", setup.password)).employee.fullName).toBe("Ada Admin");
    for (let i = 0; i < 5; i++) await expect(svc.login(setup.email, "nope")).rejects.toThrow();
    await expect(svc.login(setup.email, setup.password)).rejects.toThrow(/locked/);
  });

  it("enforces permissions server-side-style: employees cannot manage departments or integrations", async () => {
    await svc.setupOrganization(setup);
    const admin = await svc.login(setup.email, setup.password);
    const dep = await svc.createDepartment(admin, "Customer Support", "America/New_York");
    await svc.createEmployee(admin, { fullName: "Bob", email: "bob@example.com", jobTitle: "Agent", departmentId: dep.id, teamIds: [], managerId: null, country: "Poland", timeZone: "Europe/Warsaw", employmentType: "full-time", weeklyHours: 40, startDate: "2025-01-06", roleId: "employee", initialPassword: "bob-long-password" });
    const bob = await svc.login("bob@example.com", "bob-long-password");
    await expect(svc.createDepartment(bob, "X", "UTC")).rejects.toThrow(/Not permitted/);
    await expect(svc.saveGrok(bob, { enabled: false, baseUrl: "https://api.x.ai/v1", model: "", allowedData: [], redactNames: true })).rejects.toThrow(/Not permitted/);
    await expect(svc.listAudit(bob)).rejects.toThrow(/Not permitted/);
  });

  it("blocks privilege escalation: dept manager cannot create a super admin", async () => {
    await svc.setupOrganization(setup);
    const admin = await svc.login(setup.email, setup.password);
    const dep = await svc.createDepartment(admin, "IT", "UTC");
    await svc.createEmployee(admin, { fullName: "Mo", email: "mo@example.com", jobTitle: "", departmentId: dep.id, teamIds: [], managerId: null, country: "UK", timeZone: "Europe/London", employmentType: "full-time", weeklyHours: 40, startDate: "2025-01-06", roleId: "dept-manager", initialPassword: "manager-password-1" });
    const mo = await svc.login("mo@example.com", "manager-password-1");
    await expect(svc.createEmployee(mo, { fullName: "X", email: "x@example.com", jobTitle: "", departmentId: dep.id, teamIds: [], managerId: null, country: "UK", timeZone: "UTC", employmentType: "full-time", weeklyHours: 40, startDate: "2025-01-06", roleId: "super-admin", initialPassword: "xxxxxxxxxxxx" })).rejects.toThrow();
  });

  it("stores the Grok key sealed, audits changes, and leaves it out of backups", async () => {
    await svc.setupOrganization(setup);
    const admin = await svc.login(setup.email, setup.password);
    await expect(svc.saveGrok(admin, { enabled: true, baseUrl: "https://api.x.ai/v1", model: "m", allowedData: [], redactNames: true })).rejects.toThrow(/API key/);
    const g = await svc.saveGrok(admin, { enabled: true, baseUrl: "https://api.x.ai/v1", model: "m", allowedData: ["leave-reasons"], redactNames: false }, "xai-SECRET-1234");
    expect(g.keyHint).toBe("…1234"); expect(g.redactNames).toBe(true);
    await expect(svc.saveGrok(admin, { enabled: false, baseUrl: "http://insecure", model: "", allowedData: [], redactNames: true })).rejects.toThrow();
    const backup = JSON.stringify(await svc.exportBackup(admin));
    expect(backup).not.toContain("SECRET"); expect(backup).not.toContain("PBKDF2");
    const { entries, brokenAt } = await svc.listAudit(admin);
    expect(brokenAt).toBeNull();
    expect(JSON.stringify(entries)).not.toContain("SECRET");
    expect(entries.some((e) => e.action === "integration.grok_updated")).toBe(true);
  });
});
