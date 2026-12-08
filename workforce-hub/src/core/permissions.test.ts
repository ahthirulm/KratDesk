import { describe, expect, it } from "vitest";
import { can, canAnywhere, DEFAULT_ROLES, type Actor } from "./permissions";

const roles = new Map(DEFAULT_ROLES.map((r) => [r.id, r]));
const mgr: Actor = { employeeId: "m1", assignments: [{ id: "a", employeeId: "m1", roleId: "dept-manager", scope: { kind: "department", departmentId: "it" } }] };

describe("permissions", () => {
  it("allows within scope, denies other departments", () => {
    expect(can(mgr, roles, "leave.approve", { departmentId: "it" })).toBe(true);
    expect(can(mgr, roles, "leave.approve", { departmentId: "support" })).toBe(false);
  });
  it("denies by default with no target for scoped grants", () => {
    expect(can(mgr, roles, "leave.approve")).toBe(false);
  });
  it("own scope only covers own records", () => {
    const e: Actor = { employeeId: "e1", assignments: [{ id: "x", employeeId: "e1", roleId: "employee", scope: { kind: "own" } }] };
    expect(can(e, roles, "schedule.view.own", { employeeId: "e1" })).toBe(true);
    expect(can(e, roles, "schedule.view.own", { employeeId: "e2" })).toBe(false);
    expect(can(e, roles, "users.manage", { employeeId: "e1" })).toBe(false);
  });
  it("honours effective dates (temporary delegation)", () => {
    const a: Actor = { employeeId: "t", assignments: [{ id: "d", employeeId: "t", roleId: "team-lead", scope: { kind: "team", teamId: "tm" }, validTo: "2025-01-01T00:00:00Z" }] };
    expect(can(a, roles, "leave.approve", { teamIds: ["tm"] }, new Date("2024-06-01"))).toBe(true);
    expect(can(a, roles, "leave.approve", { teamIds: ["tm"] }, new Date("2025-06-01"))).toBe(false);
  });
  it("supports multiple assignments and global grants", () => {
    const hr: Actor = { employeeId: "h", assignments: [{ id: "h", employeeId: "h", roleId: "hr-admin", scope: { kind: "global" } }] };
    expect(can(hr, roles, "leave.override", { departmentId: "anything" })).toBe(true);
    expect(canAnywhere(mgr, roles, "users.manage")).toBe(false);
  });
});
