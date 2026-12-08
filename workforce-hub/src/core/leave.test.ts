import { describe, expect, it } from "vitest";
import { countLeaveDays, eligibleApprovers, routeStage, overlaps, type PersonLite } from "./leave";
import { DEFAULT_ROLES, type RoleAssignment } from "./permissions";

const roles = new Map(DEFAULT_ROLES.map((r) => [r.id, r]));
const P = (id: string, o: Partial<PersonLite> = {}): PersonLite => ({ id, fullName: id, departmentId: "it", teamIds: [], managerId: null, status: "active", ...o });
const A = (employeeId: string, roleId: string, scope: RoleAssignment["scope"]): RoleAssignment => ({ id: employeeId + roleId, employeeId, roleId, scope });

describe("leave days", () => {
  it("skips weekends", () => { expect(countLeaveDays("2025-03-07", "2025-03-10")).toBe(2); }); // Fri..Mon
  it("half day", () => { expect(countLeaveDays("2025-03-05", "2025-03-05", true)).toBe(0.5); expect(() => countLeaveDays("2025-03-05", "2025-03-06", true)).toThrow(); });
  it("rejects inverted ranges and detects overlap", () => { expect(() => countLeaveDays("2025-03-06", "2025-03-05")).toThrow(); expect(overlaps("2025-03-01", "2025-03-05", "2025-03-05", "2025-03-09")).toBe(true); });
});

describe("approver routing", () => {
  const people = [P("emp", { managerId: "mgr", teamIds: ["t1"] }), P("mgr"), P("lead"), P("hr", { departmentId: null }), P("other", { departmentId: "support" }), P("dm")];
  const asg = [A("emp", "employee", { kind: "own" }), A("mgr", "dept-manager", { kind: "department", departmentId: "it" }), A("lead", "team-lead", { kind: "team", teamId: "t1" }), A("hr", "hr-admin", { kind: "global" }), A("other", "dept-manager", { kind: "department", departmentId: "support" }), A("dm", "dept-manager", { kind: "department", departmentId: "it" })];
  it("orders manager, team lead, department manager, HR; excludes other departments", () => {
    const r = eligibleApprovers(people[0], people, asg, roles);
    expect(r.map((x) => `${x.id}:${x.tier}`)).toEqual(["mgr:manager", "lead:team-lead", "dm:department-manager", "hr:hr-admin"]);
  });
  it("never lets someone approve their own leave", () => {
    const r = eligibleApprovers(people[1], people, asg, roles);
    expect(r.find((x) => x.id === "mgr")).toBeUndefined();
    expect(r.map((x) => x.id)).toContain("hr");
  });
  it("a manager's own request goes to HR/admin when nobody local can approve", () => {
    const only = [P("mgr"), P("hr", { departmentId: null })];
    const r = eligibleApprovers(only[0], only, asg.filter((a) => ["mgr", "hr"].includes(a.employeeId)), roles);
    expect(routeStage("manager", r).map((x) => x.id)).toEqual(["hr"]);
  });
  it("expired delegation and inactive approvers are skipped", () => {
    const a2 = asg.map((a) => (a.employeeId === "lead" ? { ...a, validTo: "2000-01-01T00:00:00Z" } : a));
    const p2 = people.map((p) => (p.id === "dm" ? { ...p, status: "inactive" as const } : p));
    expect(eligibleApprovers(p2[0], p2, a2, roles).map((x) => x.id)).toEqual(["mgr", "hr"]);
  });
  it("stage 1 includes local approvers only; HR stage is global approvers", () => {
    const r = eligibleApprovers(people[0], people, asg, roles);
    expect(routeStage("manager", r).map((x) => x.id)).toEqual(["mgr", "lead", "dm"]);
    expect(routeStage("hr", r).map((x) => x.id)).toEqual(["hr"]);
  });
});
