/** Granular, scope-aware permissions. Roles are only named bundles of these. */
export const PERMISSIONS = [
  "schedule.view.own", "schedule.view.team", "schedule.view.department", "schedule.view.global",
  "schedule.create", "schedule.publish",
  "leave.request", "leave.approve", "leave.override", "leave.balance.manage",
  "attendance.adjust",
  "tasks.assign", "tasks.manage", "tasks.settings",
  "users.view", "users.manage", "departments.manage", "roles.manage",
  "reports.export", "settings.manage", "integrations.manage", "audit.view", "data.backup",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** own < team < department < global. A grant at a wider scope covers narrower ones. */
export type Scope =
  | { kind: "global" }
  | { kind: "department"; departmentId: string }
  | { kind: "team"; teamId: string }
  | { kind: "own" };

export interface Role { id: string; name: string; description: string; permissions: Permission[]; system: boolean }
export interface RoleAssignment {
  id: string; employeeId: string; roleId: string; scope: Scope;
  validFrom?: string; validTo?: string; // ISO instants, effective-dated / temporary delegation
}

/** What the resource being accessed belongs to. */
export interface Target { employeeId?: string; departmentId?: string; teamIds?: string[] }

export interface Actor { employeeId: string; assignments: RoleAssignment[] }

const active = (a: RoleAssignment, now: Date) =>
  (!a.validFrom || new Date(a.validFrom) <= now) && (!a.validTo || new Date(a.validTo) > now);

function scopeCovers(scope: Scope, actor: Actor, t: Target): boolean {
  switch (scope.kind) {
    case "global": return true;
    case "department": return !!t.departmentId && t.departmentId === scope.departmentId;
    case "team": return !!t.teamIds?.includes(scope.teamId);
    case "own": return !!t.employeeId && t.employeeId === actor.employeeId;
  }
}

/** Deny-by-default evaluation. */
export function can(actor: Actor, roles: Map<string, Role>, permission: Permission, target: Target = {}, now = new Date()): boolean {
  return actor.assignments.some((a) => {
    if (!active(a, now)) return false;
    const role = roles.get(a.roleId);
    return !!role && role.permissions.includes(permission) && scopeCovers(a.scope, actor, target);
  });
}

/** Does the actor hold the permission at any scope? (for navigation only, never for data access) */
export function canAnywhere(actor: Actor, roles: Map<string, Role>, permission: Permission, now = new Date()): boolean {
  return actor.assignments.some((a) => active(a, now) && !!roles.get(a.roleId)?.permissions.includes(permission));
}

const P = (...p: Permission[]) => p;
export const DEFAULT_ROLES: Role[] = [
  { id: "super-admin", name: "Super Administrator", system: true, description: "Full platform configuration, security, integrations, audit.", permissions: [...PERMISSIONS] },
  { id: "admin", name: "Administrator", system: true, description: "Manage organisation, users, schedules and policies.",
    permissions: P("schedule.view.global","schedule.create","schedule.publish","leave.approve","leave.balance.manage","users.view","users.manage","departments.manage","reports.export","settings.manage","audit.view","attendance.adjust","tasks.assign","tasks.manage","tasks.settings") },
  { id: "hr-admin", name: "HR Administrator", system: true, description: "Organisation-wide people, leave and holiday administration.",
    permissions: P("schedule.view.global","leave.approve","leave.override","leave.balance.manage","attendance.adjust","users.view","users.manage","reports.export","audit.view") },
  { id: "dept-manager", name: "Department Manager", system: true, description: "Manages schedules, leave and attendance in assigned departments.",
    permissions: P("schedule.view.department","schedule.create","schedule.publish","leave.approve","attendance.adjust","users.view","reports.export","leave.request","schedule.view.own","tasks.assign","tasks.manage") },
  { id: "team-lead", name: "Team Lead", system: true, description: "Team schedules and delegated approvals.",
    permissions: P("schedule.view.team","schedule.create","leave.approve","leave.request","schedule.view.own","tasks.assign","tasks.manage") },
  { id: "employee", name: "Employee", system: true, description: "Own schedule, leave, attendance and permitted team view.",
    permissions: P("schedule.view.own","leave.request") },
  { id: "auditor", name: "Read-Only Auditor", system: true, description: "Authorised reports and audit records; cannot modify data.",
    permissions: P("audit.view","reports.export","users.view") },
];
