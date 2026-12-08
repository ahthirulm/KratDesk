import { can, type Actor, type Role, type RoleAssignment } from "./permissions";

export interface PersonLite { id: string; fullName: string; departmentId: string | null; teamIds: string[]; managerId: string | null; status: "active" | "inactive" }

/** Weekdays (Mon–Fri) between two ISO dates inclusive; a half day counts 0.5 and is only valid for a single day. */
export function countLeaveDays(start: string, end: string, halfDay = false): number {
  if (end < start) throw new Error("End date is before start date");
  const s = new Date(start + "T00:00:00Z"), e = new Date(end + "T00:00:00Z");
  let n = 0;
  for (let d = s; d <= e; d = new Date(d.getTime() + 86400_000)) { const w = d.getUTCDay(); if (w !== 0 && w !== 6) n++; }
  if (halfDay) { if (start !== end) throw new Error("Half day applies to a single day"); return n === 0 ? 0 : 0.5; }
  return n;
}

export const overlaps = (aS: string, aE: string, bS: string, bE: string) => aS <= bE && bS <= aE;

export type ApproverTier = "manager" | "team-lead" | "department-manager" | "hr-admin";
export interface Approver { id: string; name: string; tier: ApproverTier }
export const TIER_LABEL: Record<ApproverTier, string> = { manager: "Line manager", "team-lead": "Team lead", "department-manager": "Department manager", "hr-admin": "HR / Administrator" };

/**
 * Who may approve this person's leave, nearest first. The requester is never their own approver.
 * Tiers: line manager → team lead(s) → department manager(s) → HR/Admin (global leave.approve).
 * Eligibility always comes from real permissions + scope, so it follows role changes and delegation expiry.
 */
export function eligibleApprovers(requester: PersonLite, people: PersonLite[], assignments: RoleAssignment[], roles: Map<string, Role>, now = new Date()): Approver[] {
  const out: Approver[] = []; const seen = new Set<string>();
  const target = { employeeId: requester.id, departmentId: requester.departmentId ?? undefined, teamIds: requester.teamIds };
  const add = (p: PersonLite, tier: ApproverTier) => { if (!seen.has(p.id)) { seen.add(p.id); out.push({ id: p.id, name: p.fullName, tier }); } };
  const mayApprove = (p: PersonLite) => {
    if (p.id === requester.id || p.status !== "active") return false;
    const actor: Actor = { employeeId: p.id, assignments: assignments.filter((a) => a.employeeId === p.id) };
    return can(actor, roles, "leave.approve", target, now);
  };
  const byId = new Map(people.map((p) => [p.id, p]));
  const mgr = requester.managerId ? byId.get(requester.managerId) : undefined;
  if (mgr && mayApprove(mgr)) add(mgr, "manager");
  const globalAdmin = (p: PersonLite) => assignments.some((a) => a.employeeId === p.id && a.scope.kind === "global" && roles.get(a.roleId)?.permissions.includes("leave.approve"));
  for (const p of people) if (mayApprove(p) && !globalAdmin(p) && requester.teamIds.some((t) => assignments.some((a) => a.employeeId === p.id && a.scope.kind === "team" && a.scope.teamId === t))) add(p, "team-lead");
  for (const p of people) if (mayApprove(p) && !globalAdmin(p) && assignments.some((a) => a.employeeId === p.id && a.scope.kind === "department" && a.scope.departmentId === requester.departmentId)) add(p, "department-manager");
  for (const p of people) if (mayApprove(p) && globalAdmin(p)) add(p, "hr-admin");
  return out;
}

/** The nearest non-empty tier handles stage 1; the HR stage is always global approvers. */
export function routeStage(stage: "manager" | "hr", all: Approver[]): Approver[] {
  if (stage === "hr") return all.filter((a) => a.tier === "hr-admin");
  const first = all[0]?.tier;
  if (!first) return [];
  if (first === "hr-admin") return all.filter((a) => a.tier === "hr-admin");
  return all.filter((a) => a.tier !== "hr-admin"); // all local approvers share stage 1; HR stays as escalation
}
