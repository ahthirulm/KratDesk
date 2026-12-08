import { timingSafeEqual } from "node:crypto";
import * as svc from "../src/data/service";
import { DEFAULT_GROK } from "../src/data/model";
import { can } from "../src/core/permissions";

/** Functions called with the caller's server-resolved Session as the first argument. */
export const SESSION_FNS = [
  "saveOrg", "createDepartment", "setDepartmentArchived", "createTeam", "createEmployee", "setEmployeeStatus", "changePassword", "listAudit",
  "saveGrok", "testGrok", "exportBackup", "listNotifications", "markNotificationsRead", "saveLeaveType", "previewRouting", "submitLeave",
  "decideLeave", "cancelLeave", "adjustBalance", "listLeaveTx", "listLeave", "listApprovalQueue", "addShiftTemplate", "loadSchedule",
  "saveShift", "deleteShift", "moveShift", "publishWeek", "copyWeek", "getOpenSession", "clockIn", "clockOut", "startBreak", "endBreak",
  "liveBoard", "saveTaskSettings", "assignableTo", "createTask", "updateTask", "respondToTaskRequest", "commentOnTask", "deleteTask",
  "listTasks", "bulkUpdateTasks", "visibleEmployees",
] as const;
/** Read-only reference data any signed-in user may load (org structure is not sensitive). */
export const OPEN_READS = ["getOrg", "listDepartments", "listTeams", "getLeaveTypes", "getTaskSettings", "getShiftTemplates"] as const;
/** Handled specially below (authentication, filtering). */
export const SPECIAL = ["isSetUp", "setupOrganization", "login", "logout", "me", "listEmployees", "getGrok", "getBalances"] as const;
/** Pure/browser-only helpers or internals that must never be callable remotely. */
export const NOT_REMOTE = ["audit", "require", "allowed", "canDo", "canViewPerson", "canManageSchedule", "buildSession", "canDecide", "configureRuntime", "AuthzError", "ValidationError"] as const;

export class HttpError extends Error { constructor(public status: number, message: string, public code = "error") { super(message); } }
export interface WireSession { actor: svc.Session["actor"]; employee: svc.Session["employee"]; roles: ReturnType<typeof rolesArray> }
const rolesArray = (m: svc.Session["roles"]) => [...m.values()];
export const toWire = (s: svc.Session): WireSession => ({ actor: s.actor, employee: s.employee, roles: rolesArray(s.roles) });

const safeEq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export interface CallCtx { session: svc.Session | null; setupCode?: string; setSession: (employeeId: string | null) => Promise<void>; endSession: () => Promise<void> }

export async function dispatch(fn: string, args: unknown[], ctx: CallCtx): Promise<unknown> {
  const mod = svc as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  switch (fn) {
    case "isSetUp": return svc.isSetUp();
    case "getOrg": return svc.getOrg(); // branding/theme for the sign-in page; contains no personal data
    case "setupOrganization": {
      const code = process.env.SETUP_CODE ?? "";
      const given = String((args[0] as { setupCode?: string } | undefined)?.setupCode ?? "");
      if (!code) throw new HttpError(503, "Setup is disabled: set SETUP_CODE on the server first.", "setup-disabled");
      if (!safeEq(code, given)) throw new HttpError(403, "Invalid setup code.", "setup-code");
      const { setupCode: _drop, ...input } = args[0] as Record<string, unknown>; void _drop;
      return svc.setupOrganization(input as Parameters<typeof svc.setupOrganization>[0]);
    }
    case "login": {
      const s = await svc.login(String(args[0]), String(args[1]));
      await ctx.setSession(s.employee.id);
      return toWire(s);
    }
    case "logout": { if (ctx.session) await svc.logout(ctx.session, args[0] === "idle" ? "idle" : "manual"); await ctx.endSession(); return null; }
    case "me": return ctx.session ? toWire(ctx.session) : null;
  }
  const s = ctx.session;
  if (!s) throw new HttpError(401, "Please sign in.", "unauthenticated");
  if ((SESSION_FNS as readonly string[]).includes(fn)) return mod[fn](s, ...args);
  if ((OPEN_READS as readonly string[]).includes(fn)) return mod[fn]();
  if (fn === "listEmployees") return svc.visibleEmployees(s);
  if (fn === "getGrok") return can(s.actor, s.roles, "integrations.manage") ? svc.getGrok() : DEFAULT_GROK;
  if (fn === "getBalances") {
    const [employeeId, year] = args as [string, number];
    const emp = (await svc.listEmployees()).find((e) => e.id === employeeId);
    const t = { employeeId, departmentId: emp?.departmentId ?? undefined, teamIds: emp?.teamIds };
    if (employeeId !== s.employee.id && !can(s.actor, s.roles, "leave.balance.manage", t) && !can(s.actor, s.roles, "leave.approve", t) && !can(s.actor, s.roles, "leave.override", t)) throw new HttpError(403, "Not permitted: leave balance of another person", "authz");
    return svc.getBalances(employeeId, Number(year));
  }
  throw new HttpError(404, "Unknown function", "not-found");
}
