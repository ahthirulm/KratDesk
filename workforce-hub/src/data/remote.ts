// Browser client for the self-hosted server. Aliased in place of ./service when VITE_BACKEND=remote.
// Every function mirrors the service signature; the server resolves the caller from the session cookie.
import type * as S from "./service";
import { canAnywhere, can } from "../core/permissions";
import type { Role } from "../core/permissions";

type DropFirst<F> = F extends (s: never, ...a: infer A) => infer R ? (s: S.Session, ...a: A) => R : never;
export class AuthzError extends Error {}
export class ValidationError extends Error {}
export type Session = S.Session;

let onUnauthenticated: (() => void) | null = null;
export const setUnauthenticatedHandler = (f: (() => void) | null) => { onUnauthenticated = f; };

async function rpc<T>(fn: string, args: unknown[] = []): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/rpc", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-WH": "1", "X-Client-TZ": Intl.DateTimeFormat().resolvedOptions().timeZone }, body: JSON.stringify({ fn, args }) });
  } catch { throw new Error("Cannot reach the server. Check your connection and try again."); }
  const body = (await res.json().catch(() => ({}))) as { result?: T; error?: string; code?: string };
  if (!res.ok) {
    if (res.status === 401 && fn !== "login" && fn !== "me") onUnauthenticated?.();
    const msg = body.error ?? `Request failed (${res.status})`;
    throw body.code === "authz" ? new AuthzError(msg) : body.code === "validation" ? new ValidationError(msg) : new Error(msg);
  }
  return body.result as T;
}

interface Wire { actor: S.Session["actor"]; employee: S.Session["employee"]; roles: Role[] }
const revive = (w: Wire | null): S.Session | null => (w ? { actor: w.actor, employee: w.employee, roles: new Map(w.roles.map((r) => [r.id, r])) } : null);

export const allowed = (s: S.Session, p: Parameters<typeof canAnywhere>[2]) => canAnywhere(s.actor, s.roles, p);
export const canDo = (s: S.Session, p: Parameters<typeof can>[2], t: Parameters<typeof can>[3] = {}) => can(s.actor, s.roles, p, t);

export const login = async (email: string, password: string) => revive(await rpc<Wire>("login", [email, password]))!;
export const logout = async (_s: S.Session | null, reason: "manual" | "idle" = "manual") => { await rpc("logout", [reason]).catch(() => undefined); };
/** Resolve the current cookie session, if any. */
export const restoreSession = async () => revive(await rpc<Wire | null>("me"));
export const setupOrganization = (input: Parameters<typeof S.setupOrganization>[0] & { setupCode?: string }) => rpc<Awaited<ReturnType<typeof S.setupOrganization>>>("setupOrganization", [input]);
export const isRemote = true;
export const getOrg: typeof S.getOrg = ((...a: unknown[]) => rpc("getOrg", a)) as never;
export const listDepartments: typeof S.listDepartments = ((...a: unknown[]) => rpc("listDepartments", a)) as never;
export const listTeams: typeof S.listTeams = ((...a: unknown[]) => rpc("listTeams", a)) as never;
export const getLeaveTypes: typeof S.getLeaveTypes = ((...a: unknown[]) => rpc("getLeaveTypes", a)) as never;
export const getTaskSettings: typeof S.getTaskSettings = ((...a: unknown[]) => rpc("getTaskSettings", a)) as never;
export const getShiftTemplates: typeof S.getShiftTemplates = ((...a: unknown[]) => rpc("getShiftTemplates", a)) as never;
export const listEmployees: typeof S.listEmployees = ((...a: unknown[]) => rpc("listEmployees", a)) as never;
export const getGrok: typeof S.getGrok = ((...a: unknown[]) => rpc("getGrok", a)) as never;
export const getBalances: typeof S.getBalances = ((...a: unknown[]) => rpc("getBalances", a)) as never;
export const isSetUp: typeof S.isSetUp = ((...a: unknown[]) => rpc("isSetUp", a)) as never;
export const saveOrg: DropFirst<typeof S.saveOrg> = ((...a: unknown[]) => rpc("saveOrg", a.slice(1))) as never;
export const createDepartment: DropFirst<typeof S.createDepartment> = ((...a: unknown[]) => rpc("createDepartment", a.slice(1))) as never;
export const setDepartmentArchived: DropFirst<typeof S.setDepartmentArchived> = ((...a: unknown[]) => rpc("setDepartmentArchived", a.slice(1))) as never;
export const createTeam: DropFirst<typeof S.createTeam> = ((...a: unknown[]) => rpc("createTeam", a.slice(1))) as never;
export const createEmployee: DropFirst<typeof S.createEmployee> = ((...a: unknown[]) => rpc("createEmployee", a.slice(1))) as never;
export const setEmployeeStatus: DropFirst<typeof S.setEmployeeStatus> = ((...a: unknown[]) => rpc("setEmployeeStatus", a.slice(1))) as never;
export const changePassword: DropFirst<typeof S.changePassword> = ((...a: unknown[]) => rpc("changePassword", a.slice(1))) as never;
export const listAudit: DropFirst<typeof S.listAudit> = ((...a: unknown[]) => rpc("listAudit", a.slice(1))) as never;
export const saveGrok: DropFirst<typeof S.saveGrok> = ((...a: unknown[]) => rpc("saveGrok", a.slice(1))) as never;
export const testGrok: DropFirst<typeof S.testGrok> = ((...a: unknown[]) => rpc("testGrok", a.slice(1))) as never;
export const exportBackup: DropFirst<typeof S.exportBackup> = ((...a: unknown[]) => rpc("exportBackup", a.slice(1))) as never;
export const listNotifications: DropFirst<typeof S.listNotifications> = ((...a: unknown[]) => rpc("listNotifications", a.slice(1))) as never;
export const markNotificationsRead: DropFirst<typeof S.markNotificationsRead> = ((...a: unknown[]) => rpc("markNotificationsRead", a.slice(1))) as never;
export const saveLeaveType: DropFirst<typeof S.saveLeaveType> = ((...a: unknown[]) => rpc("saveLeaveType", a.slice(1))) as never;
export const previewRouting: DropFirst<typeof S.previewRouting> = ((...a: unknown[]) => rpc("previewRouting", a.slice(1))) as never;
export const submitLeave: DropFirst<typeof S.submitLeave> = ((...a: unknown[]) => rpc("submitLeave", a.slice(1))) as never;
export const decideLeave: DropFirst<typeof S.decideLeave> = ((...a: unknown[]) => rpc("decideLeave", a.slice(1))) as never;
export const cancelLeave: DropFirst<typeof S.cancelLeave> = ((...a: unknown[]) => rpc("cancelLeave", a.slice(1))) as never;
export const adjustBalance: DropFirst<typeof S.adjustBalance> = ((...a: unknown[]) => rpc("adjustBalance", a.slice(1))) as never;
export const listLeaveTx: DropFirst<typeof S.listLeaveTx> = ((...a: unknown[]) => rpc("listLeaveTx", a.slice(1))) as never;
export const listLeave: DropFirst<typeof S.listLeave> = ((...a: unknown[]) => rpc("listLeave", a.slice(1))) as never;
export const listApprovalQueue: DropFirst<typeof S.listApprovalQueue> = ((...a: unknown[]) => rpc("listApprovalQueue", a.slice(1))) as never;
export const addShiftTemplate: DropFirst<typeof S.addShiftTemplate> = ((...a: unknown[]) => rpc("addShiftTemplate", a.slice(1))) as never;
export const loadSchedule: DropFirst<typeof S.loadSchedule> = ((...a: unknown[]) => rpc("loadSchedule", a.slice(1))) as never;
export const saveShift: DropFirst<typeof S.saveShift> = ((...a: unknown[]) => rpc("saveShift", a.slice(1))) as never;
export const deleteShift: DropFirst<typeof S.deleteShift> = ((...a: unknown[]) => rpc("deleteShift", a.slice(1))) as never;
export const moveShift: DropFirst<typeof S.moveShift> = ((...a: unknown[]) => rpc("moveShift", a.slice(1))) as never;
export const publishWeek: DropFirst<typeof S.publishWeek> = ((...a: unknown[]) => rpc("publishWeek", a.slice(1))) as never;
export const copyWeek: DropFirst<typeof S.copyWeek> = ((...a: unknown[]) => rpc("copyWeek", a.slice(1))) as never;
export const getOpenSession: DropFirst<typeof S.getOpenSession> = ((...a: unknown[]) => rpc("getOpenSession", a.slice(1))) as never;
export const clockIn: DropFirst<typeof S.clockIn> = ((...a: unknown[]) => rpc("clockIn", a.slice(1))) as never;
export const clockOut: DropFirst<typeof S.clockOut> = ((...a: unknown[]) => rpc("clockOut", a.slice(1))) as never;
export const startBreak: DropFirst<typeof S.startBreak> = ((...a: unknown[]) => rpc("startBreak", a.slice(1))) as never;
export const endBreak: DropFirst<typeof S.endBreak> = ((...a: unknown[]) => rpc("endBreak", a.slice(1))) as never;
export const liveBoard: DropFirst<typeof S.liveBoard> = ((...a: unknown[]) => rpc("liveBoard", a.slice(1))) as never;
export const saveTaskSettings: DropFirst<typeof S.saveTaskSettings> = ((...a: unknown[]) => rpc("saveTaskSettings", a.slice(1))) as never;
export const assignableTo: DropFirst<typeof S.assignableTo> = ((...a: unknown[]) => rpc("assignableTo", a.slice(1))) as never;
export const createTask: DropFirst<typeof S.createTask> = ((...a: unknown[]) => rpc("createTask", a.slice(1))) as never;
export const updateTask: DropFirst<typeof S.updateTask> = ((...a: unknown[]) => rpc("updateTask", a.slice(1))) as never;
export const respondToTaskRequest: DropFirst<typeof S.respondToTaskRequest> = ((...a: unknown[]) => rpc("respondToTaskRequest", a.slice(1))) as never;
export const commentOnTask: DropFirst<typeof S.commentOnTask> = ((...a: unknown[]) => rpc("commentOnTask", a.slice(1))) as never;
export const deleteTask: DropFirst<typeof S.deleteTask> = ((...a: unknown[]) => rpc("deleteTask", a.slice(1))) as never;
export const listTasks: DropFirst<typeof S.listTasks> = ((...a: unknown[]) => rpc("listTasks", a.slice(1))) as never;
export const bulkUpdateTasks: DropFirst<typeof S.bulkUpdateTasks> = ((...a: unknown[]) => rpc("bulkUpdateTasks", a.slice(1))) as never;
export const visibleEmployees: DropFirst<typeof S.visibleEmployees> = ((...a: unknown[]) => rpc("visibleEmployees", a.slice(1))) as never;
export const rememberSession = (_s: unknown) => undefined;
