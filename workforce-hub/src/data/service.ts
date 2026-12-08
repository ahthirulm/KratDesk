import { z } from "zod";
import { appendEntry, verifyChain, type AuditEntry } from "@/core/audit";
import { hashPassword, newDeviceKey, open, seal, uid, verifyPassword } from "@/core/crypto";
import { can, canAnywhere, DEFAULT_ROLES, type Actor, type Permission, type Role, type RoleAssignment, type Target } from "@/core/permissions";
import { isValidTimeZone } from "@/core/time";
import { describeClient } from "@/core/ua";
import { compareTasks, DEFAULT_TASK_SETTINGS, priorityOf, statusOf, taskAccess, validateTaskSettings, type Access, type TaskSettings } from "@/core/tasks";
import { findConflicts, liveState, spanOf, type Conflict, type LiveResult, type ShiftLike } from "@/core/schedule";
import { countLeaveDays, eligibleApprovers, overlaps, routeStage, TIER_LABEL, type Approver, type PersonLite } from "@/core/leave";
import { COLLECTIONS, store } from "./store";
import { DEFAULT_GROK, DEFAULT_LEAVE_TYPES, type Task, type TaskEvent, DEFAULT_SHIFT_TEMPLATES, type AttendanceSession, type Shift, type ShiftColor, type ShiftTemplate, type LeaveRequest, type LeaveTx, type LeaveType, type Notification, type Account, type Department, type Employee, type GrokSettings, type OrgSettings, type Team } from "./model";

export class AuthzError extends Error { constructor(p: string) { super(`Not permitted: ${p}`); } }
export class ValidationError extends Error {}

/** Environment hooks: the server supplies a stable encryption key and per-request client info. */
export interface Runtime { secretKey?: CryptoKey; clientInfo?: () => { browser: string; os: string; timeZone: string }; serverSide?: boolean }
let runtime: Runtime = {};
export const configureRuntime = (r: Runtime) => { runtime = r; };

const DEFAULT_ORG: OrgSettings = { companyName: "DTiQ", defaultTz: "UTC", dateFormat: "locale", timeFormat: "12h", firstDayOfWeek: 1, sessionIdleMinutes: 30, theme: "system" };
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

const kvGet = async <T>(key: string, fallback: T) => ((await store.get<{ key: string; value: T }>("kv", key))?.value ?? fallback);
const kvSet = <T>(key: string, value: T) => store.put("kv", { key, value });

export interface Session { actor: Actor; employee: Employee; roles: Map<string, Role> }

/** Older workspaces were created before newer permissions existed: add any missing permissions to the built-in roles. */
async function syncSystemRoles() {
  const stored = await store.all<Role>("roles");
  for (const d of DEFAULT_ROLES) {
    const cur = stored.find((r) => r.id === d.id); if (!cur) { await store.put("roles", d); continue; }
    const missing = d.permissions.filter((p) => !cur.permissions.includes(p));
    if (cur.system && missing.length) await store.put("roles", { ...cur, permissions: [...cur.permissions, ...missing] });
  }
}
async function loadRoles() { return new Map((await store.all<Role>("roles")).map((r) => [r.id, r])); }

let auditQueue: Promise<unknown> = Promise.resolve();
/** Appends are serialised so concurrent requests can never produce the same sequence number. */
export function audit(actorId: string, action: string, target: string, before?: unknown, after?: unknown, summary?: string, details?: Record<string, unknown>) {
  const job = auditQueue.then(async () => {
    const all = await store.all<AuditEntry>("audit");
    const last = all.sort((a, b) => a.seq - b.seq).at(-1);
    const actorName = (await store.get<Employee>("employees", actorId))?.fullName ?? (actorId === "unknown" ? "Unknown visitor" : actorId);
    await store.put("audit", await appendEntry(last, { actorId, actorName, action, target, before, after, summary: summary ?? action, details }));
  });
  auditQueue = job.catch(() => undefined);
  return job;
}
const clientInfo = () => { if (runtime.clientInfo) return runtime.clientInfo(); const c = describeClient(typeof navigator !== "undefined" ? navigator.userAgent : ""); return { browser: c.browser, os: c.os, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }; };

export function require(s: Session, p: Permission, t: Target = {}) {
  if (!can(s.actor, s.roles, p, t)) throw new AuthzError(p);
}
export const allowed = (s: Session, p: Permission) => canAnywhere(s.actor, s.roles, p);

// ---------- Setup & auth ----------
export const isSetUp = async () => (await store.all("accounts")).length > 0;

const SetupSchema = z.object({
  companyName: z.string().trim().min(1).max(100), fullName: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email(), password: z.string().min(12, "Use at least 12 characters"),
  timeZone: z.string().refine(isValidTimeZone, "Unknown time zone"), country: z.string().trim().min(2).max(60),
});

export async function setupOrganization(input: z.input<typeof SetupSchema> & { setupCode?: string }) {
  if (await isSetUp()) throw new ValidationError("Already set up");
  const v = SetupSchema.safeParse(input);
  if (!v.success) throw new ValidationError(v.error.issues[0].message);
  const d = v.data, now = new Date().toISOString(), id = uid();
  const emp: Employee = { id, employeeNo: "E0001", fullName: d.fullName, email: d.email, jobTitle: "Super Administrator", departmentId: null, teamIds: [], managerId: null, country: d.country, timeZone: d.timeZone, status: "active", employmentType: "full-time", startDate: now.slice(0, 10), weeklyHours: 40, createdAt: now };
  const assign: RoleAssignment = { id: uid(), employeeId: id, roleId: "super-admin", scope: { kind: "global" } };
  const acct: Account = { employeeId: id, email: d.email, password: await hashPassword(d.password), failed: 0, mustChange: false };
  await store.batch([
    ...DEFAULT_ROLES.map((r) => ({ c: "roles" as const, put: r })),
    { c: "employees", put: emp }, { c: "assignments", put: assign }, { c: "accounts", put: acct },
    { c: "kv", put: { key: "org", value: { ...DEFAULT_ORG, companyName: d.companyName, defaultTz: d.timeZone } } },
    { c: "kv", put: { key: "grok", value: DEFAULT_GROK } },
  ]);
  await audit(id, "org.setup", "organization", undefined, { companyName: d.companyName }, `Created the workspace "${d.companyName}" and the first Super Administrator`);
}

export async function login(email: string, password: string): Promise<Session> {
  const e = email.trim().toLowerCase();
  const accts = await store.all<Account>("accounts");
  const acct = accts.find((a) => a.email === e);
  const fail = new ValidationError("Invalid email or password");
  if (!acct) { await hashPassword(password, 1000); await audit("unknown", "auth.login_failed", e, undefined, undefined, `Failed sign-in: no account for "${e}"`, { result: "failed", email: e, ...clientInfo() }); throw fail; } // equalise timing a little
  if (acct.lockedUntil && new Date(acct.lockedUntil) > new Date()) { await audit(acct.employeeId, "auth.login_blocked", acct.email, undefined, undefined, `Sign-in blocked: account is locked`, { result: "blocked", email: e, ...clientInfo() }); throw new ValidationError("Account temporarily locked. Try again later."); }
  if (!(await verifyPassword(password, acct.password))) {
    const failed = acct.failed + 1;
    await store.put("accounts", { ...acct, failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : undefined });
    await audit(acct.employeeId, "auth.login_failed", acct.email, undefined, undefined, `Failed sign-in (wrong password, attempt ${failed} of ${MAX_FAILED})`, { result: "failed", email: e, ...clientInfo() });
    if (failed >= MAX_FAILED) await audit(acct.employeeId, "auth.locked", acct.email, undefined, undefined, `Account locked for ${LOCK_MINUTES} minutes after ${MAX_FAILED} failed sign-ins`, { result: "locked", email: e, ...clientInfo() });
    throw fail;
  }
  const emp = await store.get<Employee>("employees", acct.employeeId);
  if (!emp || emp.status !== "active") throw new ValidationError("Account is inactive");
  await store.put("accounts", { ...acct, failed: 0, lockedUntil: undefined });
  await audit(emp.id, "auth.login", emp.email, undefined, undefined, `Signed in`, { result: "success", email: e, ...clientInfo() });
  return buildSession(emp.id);
}
export const logout = (s: Session, reason: "manual" | "idle" = "manual") => audit(s.employee.id, "auth.logout", s.employee.email, undefined, undefined, reason === "idle" ? "Signed out automatically after inactivity" : "Signed out", { result: reason === "idle" ? "idle-timeout" : "logout", email: s.employee.email, ...clientInfo() });

export async function buildSession(employeeId: string): Promise<Session> {
  await syncSystemRoles();
  const [employee, roles, assignments] = await Promise.all([store.get<Employee>("employees", employeeId), loadRoles(), store.all<RoleAssignment>("assignments")]);
  if (!employee || employee.status !== "active") throw new ValidationError("Account is inactive");
  return { employee, roles, actor: { employeeId, assignments: assignments.filter((a) => a.employeeId === employeeId) } };
}

// ---------- Org / departments / employees ----------
const changed = (a: object, b: object) => Object.keys(b).filter((k) => JSON.stringify((a as Record<string, unknown>)[k]) !== JSON.stringify((b as Record<string, unknown>)[k])).join(", ") || "no changes";
export const getOrg = () => kvGet<OrgSettings>("org", DEFAULT_ORG);
export async function saveOrg(s: Session, patch: Partial<OrgSettings>) {
  require(s, "settings.manage");
  const before = await getOrg();
  if (patch.defaultTz && !isValidTimeZone(patch.defaultTz)) throw new ValidationError("Unknown time zone");
  const after = { ...before, ...patch };
  await kvSet("org", after); await audit(s.employee.id, "settings.org_updated", "organization", before, after, `Updated organization settings (${changed(before, after)})`);
  return after;
}

export const listDepartments = () => store.all<Department>("departments");
export const listTeams = () => store.all<Team>("teams");
export const listEmployees = () => store.all<Employee>("employees");

export async function createDepartment(s: Session, name: string, referenceTz: string) {
  require(s, "departments.manage");
  const n = name.trim();
  if (!n || n.length > 80) throw new ValidationError("Department name required (max 80)");
  if (!isValidTimeZone(referenceTz)) throw new ValidationError("Unknown time zone");
  if ((await listDepartments()).some((d) => !d.archived && d.name.toLowerCase() === n.toLowerCase())) throw new ValidationError("Department already exists");
  const dep: Department = { id: uid(), name: n, referenceTz, archived: false, createdAt: new Date().toISOString() };
  await store.put("departments", dep); await audit(s.employee.id, "department.created", dep.id, undefined, dep, `Created department "${dep.name}" (reference time ${dep.referenceTz})`);
  return dep;
}
export async function setDepartmentArchived(s: Session, id: string, archived: boolean) {
  require(s, "departments.manage");
  const d = await store.get<Department>("departments", id); if (!d) throw new ValidationError("Not found");
  await store.put("departments", { ...d, archived }); await audit(s.employee.id, archived ? "department.archived" : "department.restored", id, d, { archived }, `${archived ? "Archived" : "Restored"} department "${d.name}"`);
}
export async function createTeam(s: Session, departmentId: string, name: string, region?: string) {
  require(s, "departments.manage", { departmentId });
  if (!name.trim()) throw new ValidationError("Team name required");
  const t: Team = { id: uid(), departmentId, name: name.trim(), region: region?.trim() || undefined, archived: false };
  await store.put("teams", t); await audit(s.employee.id, "team.created", t.id, undefined, t, `Created team "${t.name}"`); return t;
}

const EmployeeSchema = z.object({
  fullName: z.string().trim().min(1).max(100), email: z.string().trim().toLowerCase().email(), jobTitle: z.string().trim().max(100).default(""),
  departmentId: z.string().nullable(), teamIds: z.array(z.string()).default([]), managerId: z.string().nullable().default(null),
  country: z.string().trim().min(2).max(60), timeZone: z.string().refine(isValidTimeZone, "Unknown time zone"),
  employmentType: z.enum(["full-time", "part-time", "contract"]), weeklyHours: z.number().min(0).max(80), startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  roleId: z.string(), initialPassword: z.string().min(12, "Initial password needs 12+ characters"),
});

/** Employees only get an account if an admin sets an initial password; they must change it on first login. */
export async function createEmployee(s: Session, input: z.input<typeof EmployeeSchema>) {
  const v = EmployeeSchema.safeParse(input);
  if (!v.success) throw new ValidationError(v.error.issues[0].message);
  const d = v.data;
  require(s, "users.manage", { departmentId: d.departmentId ?? undefined });
  // privilege-escalation guard: you cannot hand out a role containing permissions you don't hold globally
  const role = s.roles.get(d.roleId); if (!role) throw new ValidationError("Unknown role");
  for (const p of role.permissions) if (!allowed(s, p)) throw new AuthzError(`cannot grant ${p}`);
  const emps = await listEmployees();
  if (emps.some((e) => e.email === d.email)) throw new ValidationError("Email already in use");
  const id = uid();
  const emp: Employee = { id, employeeNo: `E${String(emps.length + 1).padStart(4, "0")}`, fullName: d.fullName, email: d.email, jobTitle: d.jobTitle, departmentId: d.departmentId, teamIds: d.teamIds, managerId: d.managerId, country: d.country, timeZone: d.timeZone, status: "active", employmentType: d.employmentType, startDate: d.startDate, weeklyHours: d.weeklyHours, createdAt: new Date().toISOString() };
  const GLOBAL_ROLES = ["super-admin", "admin", "hr-admin", "auditor"];
  let scope: RoleAssignment["scope"];
  if (d.roleId === "employee") scope = { kind: "own" };
  else if (GLOBAL_ROLES.includes(d.roleId)) scope = { kind: "global" };
  else if (d.roleId === "team-lead" && d.teamIds[0]) scope = { kind: "team", teamId: d.teamIds[0] };
  else if (d.departmentId) scope = { kind: "department", departmentId: d.departmentId };
  else throw new ValidationError("Choose a department for this role");
  const assign: RoleAssignment = { id: uid(), employeeId: id, roleId: d.roleId, scope };
  await store.batch([
    { c: "employees", put: emp }, { c: "assignments", put: assign },
    { c: "accounts", put: { employeeId: id, email: d.email, password: await hashPassword(d.initialPassword), failed: 0, mustChange: true } satisfies Account },
  ]);
  await audit(s.employee.id, "user.created", id, undefined, { ...emp, roleId: d.roleId }, `Created employee ${emp.fullName} (${emp.employeeNo}) with role ${role.name}`);
  return emp;
}
export async function setEmployeeStatus(s: Session, id: string, status: Employee["status"]) {
  const e = await store.get<Employee>("employees", id); if (!e) throw new ValidationError("Not found");
  require(s, "users.manage", { departmentId: e.departmentId ?? undefined });
  if (id === s.employee.id) throw new ValidationError("You cannot deactivate yourself");
  await store.put("employees", { ...e, status }); await audit(s.employee.id, `user.${status === "active" ? "activated" : "deactivated"}`, id, { status: e.status }, { status }, `${status === "active" ? "Activated" : "Deactivated"} the account of ${e.fullName}`);
}
export async function changePassword(s: Session, current: string, next: string) {
  if (next.length < 12) throw new ValidationError("Use at least 12 characters");
  const a = await store.get<Account>("accounts", s.employee.id);
  if (!a || !(await verifyPassword(current, a.password))) throw new ValidationError("Current password is incorrect");
  await store.put("accounts", { ...a, password: await hashPassword(next), mustChange: false });
  await audit(s.employee.id, "auth.password_changed", s.employee.id, undefined, undefined, "Changed their own password");
}

// ---------- Audit ----------
export async function listAudit(s: Session) {
  require(s, "audit.view");
  const entries = (await store.all<AuditEntry>("audit")).sort((a, b) => a.seq - b.seq);
  return { entries, brokenAt: await verifyChain(entries) };
}

// ---------- Grok / AI gateway settings ----------
const DEVICE_KEY_ID = "device-key";
async function deviceKey(): Promise<CryptoKey> {
  if (runtime.secretKey) return runtime.secretKey;
  const existing = await kvGet<CryptoKey | null>(DEVICE_KEY_ID, null);
  if (existing) return existing;
  const k = await newDeviceKey(); await kvSet(DEVICE_KEY_ID, k); return k;
}
export const getGrok = () => kvGet<GrokSettings>("grok", DEFAULT_GROK);

const GrokSchema = z.object({
  enabled: z.boolean(), baseUrl: z.string().url().refine((u) => u.startsWith("https://"), "Base URL must use HTTPS"),
  model: z.string().trim().max(100), allowedData: z.array(z.enum(["schedule-aggregates", "department-coverage", "leave-aggregates", "employee-names", "leave-reasons"])), redactNames: z.boolean(),
});
export async function saveGrok(s: Session, input: z.input<typeof GrokSchema>, newApiKey?: string) {
  require(s, "integrations.manage");
  const v = GrokSchema.safeParse(input); if (!v.success) throw new ValidationError(v.error.issues[0].message);
  const before = await getGrok();
  let { hasKey, keyHint } = before;
  if (newApiKey !== undefined) {
    const k = newApiKey.trim();
    if (k === "") { await store.del("kv", "grok-key"); hasKey = false; keyHint = ""; }
    else { await kvSet("grok-key", await seal(await deviceKey(), k)); hasKey = true; keyHint = `…${k.slice(-4)}`; }
  }
  if (v.data.enabled && !hasKey) throw new ValidationError("Add an API key before enabling");
  if (v.data.allowedData.includes("leave-reasons")) v.data.redactNames = true; // reasons never travel with names
  const after: GrokSettings = { ...v.data, hasKey, keyHint, requireHumanReview: true, updatedAt: new Date().toISOString() };
  await kvSet("grok", after);
  await audit(s.employee.id, "integration.grok_updated", "grok", before, { ...after, keyChanged: newApiKey !== undefined }, `Updated Grok integration (${after.enabled ? "enabled" : "disabled"}${newApiKey !== undefined ? ", API key " + (after.hasKey ? "replaced" : "removed") : ""})`);
  return after;
}
export async function testGrok(s: Session): Promise<{ ok: boolean; message: string }> {
  require(s, "integrations.manage");
  const g = await getGrok(); const sealed = await kvGet<string | null>("grok-key", null);
  if (!sealed) return { ok: false, message: "No API key saved." };
  try {
    const r = await fetch(`${g.baseUrl.replace(/\/$/, "")}/models`, { headers: { Authorization: `Bearer ${await open(await deviceKey(), sealed)}` } });
    await audit(s.employee.id, "integration.grok_tested", "grok", undefined, { status: r.status }, `Tested Grok connection: ${r.ok ? "success" : "HTTP " + r.status}`);
    return r.ok ? { ok: true, message: "Connected." } : { ok: false, message: `Provider returned HTTP ${r.status}.` };
  } catch { return { ok: false, message: "Request blocked or network error (browser CORS policy may prevent direct calls)." }; }
}

// ---------- Backup / restore (never includes secrets or password hashes) ----------
export async function exportBackup(s: Session) {
  require(s, "data.backup");
  const out: Record<string, unknown> = { format: "dtiq-workforce-hub-backup", version: 1, exportedAt: new Date().toISOString() };
  for (const c of COLLECTIONS) if (c !== "accounts" && c !== "kv" && c !== "notifications") out[c] = await store.all(c);
  out.leaveTypes = await getLeaveTypes();
  out.org = await getOrg(); out.grok = { ...(await getGrok()), hasKey: false, keyHint: "", enabled: false };
  await audit(s.employee.id, "data.exported", "backup", undefined, undefined, "Exported a data backup");
  return out;
}

// ---------- Notifications ----------
const note = (toId: string, title: string, body: string, link?: string): Notification => ({ id: uid(), toId, title, body, at: new Date().toISOString(), read: false, link });
/** People the viewer may know about: themselves plus anyone they can see, manage, schedule, assign tasks to or report on. */
export async function visibleEmployees(s: Session): Promise<Employee[]> {
  const st = await getTaskSettings();
  return (await listEmployees()).filter((e) => e.id === s.employee.id || canViewPerson(s, e) || can(s.actor, s.roles, "users.view", targetOf(e)) || can(s.actor, s.roles, "users.manage", targetOf(e)) || can(s.actor, s.roles, "tasks.manage", targetOf(e)) || can(s.actor, s.roles, "leave.balance.manage", targetOf(e)) || can(s.actor, s.roles, "reports.export", targetOf(e)) || canAssignTo(s, e, st));
}
export const listNotifications = async (s: Session) => (await store.all<Notification>("notifications")).filter((n) => n.toId === s.employee.id).sort((a, b) => b.at.localeCompare(a.at));
export async function markNotificationsRead(s: Session) { for (const n of await listNotifications(s)) if (!n.read) await store.put("notifications", { ...n, read: true }); }

// ---------- Leave ----------
export async function getLeaveTypes() { return kvGet<LeaveType[]>("leaveTypes", DEFAULT_LEAVE_TYPES); }
export async function saveLeaveType(s: Session, t: LeaveType) {
  require(s, "leave.balance.manage");
  if (!t.name.trim()) throw new ValidationError("Leave type name required");
  if (t.annualDays !== null && (t.annualDays < 0 || t.annualDays > 365)) throw new ValidationError("Entitlement must be 0–365 days");
  const all = await getLeaveTypes(); const before = all.find((x) => x.id === t.id);
  await kvSet("leaveTypes", before ? all.map((x) => (x.id === t.id ? t : x)) : [...all, t]);
  await audit(s.employee.id, before ? "leave.type_updated" : "leave.type_created", t.id, before, t, `${before ? "Updated" : "Created"} leave type "${t.name}" (${t.annualDays === null ? "unlimited" : t.annualDays + " days/year"}${t.requiresHrApproval ? ", HR approval required" : ""})`);
}

const lite = (e: Employee): PersonLite => ({ id: e.id, fullName: e.fullName, departmentId: e.departmentId, teamIds: e.teamIds, managerId: e.managerId, status: e.status });
async function routing(requester: Employee) {
  const [people, assignments, roles] = await Promise.all([listEmployees(), store.all<RoleAssignment>("assignments"), loadRoles()]);
  const all = eligibleApprovers(lite(requester), people.map(lite), assignments, roles);
  return { all, people, assignments, roles };
}
export async function previewRouting(s: Session): Promise<Approver[]> { return (await routing(s.employee)).all; }

export interface Balance { typeId: string; typeName: string; color: string; entitlement: number | null; adjustments: number; used: number; pending: number; available: number | null }
export async function getBalances(employeeId: string, year: number): Promise<Balance[]> {
  const [types, tx, reqs] = await Promise.all([getLeaveTypes(), store.all<LeaveTx>("leaveTx"), store.all<LeaveRequest>("leaveRequests")]);
  return types.map((t) => {
    const mine = tx.filter((x) => x.employeeId === employeeId && x.typeId === t.id && x.year === year);
    const adjustments = mine.filter((x) => x.kind === "adjustment").reduce((a, x) => a + x.days, 0);
    const used = 0 - mine.filter((x) => x.kind !== "adjustment").reduce((a, x) => a + x.days, 0);
    const pending = reqs.filter((r) => r.employeeId === employeeId && r.typeId === t.id && r.status === "pending" && +r.startDate.slice(0, 4) === year).reduce((a, r) => a + r.days, 0);
    return { typeId: t.id, typeName: t.name, color: t.color, entitlement: t.annualDays, adjustments, used, pending, available: t.annualDays === null ? null : t.annualDays + adjustments - used - pending };
  });
}

export async function submitLeave(s: Session, input: { typeId: string; startDate: string; endDate: string; halfDay: boolean; reason: string }) {
  require(s, "leave.request", { employeeId: s.employee.id, departmentId: s.employee.departmentId ?? undefined, teamIds: s.employee.teamIds });
  const types = await getLeaveTypes(); const type = types.find((t) => t.id === input.typeId); if (!type) throw new ValidationError("Choose a leave type");
  let days: number; try { days = countLeaveDays(input.startDate, input.endDate, input.halfDay); } catch (e) { throw new ValidationError((e as Error).message); }
  if (days <= 0) throw new ValidationError("The selected dates contain no working days");
  if (input.reason.length > 500) throw new ValidationError("Reason is too long (max 500)");
  const mine = (await store.all<LeaveRequest>("leaveRequests")).filter((r) => r.employeeId === s.employee.id && (r.status === "pending" || r.status === "approved"));
  const clash = mine.find((r) => overlaps(r.startDate, r.endDate, input.startDate, input.endDate));
  if (clash) throw new ValidationError(`Overlaps your ${clash.status} ${clash.typeName} request (${clash.startDate} to ${clash.endDate})`);
  const bal = (await getBalances(s.employee.id, +input.startDate.slice(0, 4))).find((b) => b.typeId === type.id)!;
  if (bal.available !== null && !type.allowNegative && days > bal.available) throw new ValidationError(`Not enough ${type.name} balance: ${bal.available} day(s) available, ${days} requested`);
  const { all } = await routing(s.employee);
  const stage1 = routeStage("manager", all);
  if (stage1.length === 0) throw new ValidationError("No eligible approver exists for your account. Ask an administrator to assign a manager.");
  const now = new Date().toISOString();
  const req: LeaveRequest = { id: uid(), employeeId: s.employee.id, employeeName: s.employee.fullName, departmentId: s.employee.departmentId, typeId: type.id, typeName: type.name, startDate: input.startDate, endDate: input.endDate, days, halfDay: input.halfDay, reason: input.reason.trim(), status: "pending", stage: "manager", routedTo: stage1.map((a) => a.id), decisions: [], createdAt: now, updatedAt: now, version: 1 };
  await store.batch([{ c: "leaveRequests", put: req }, ...stage1.map((a) => ({ c: "notifications" as const, put: note(a.id, "Leave request awaiting your approval", `${req.employeeName} requested ${days} day(s) of ${type.name} (${req.startDate} → ${req.endDate}).`, "/approvals") }))]);
  await audit(s.employee.id, "leave.submitted", req.id, undefined, { ...req, reason: type.restricted ? "(restricted)" : req.reason }, `Requested ${days} day(s) of ${type.name}, ${req.startDate} to ${req.endDate}. Routed to ${stage1.map((a) => `${a.name} (${TIER_LABEL[a.tier]})`).join(", ")}`);
  return req;
}

function redact(s: Session, r: LeaveRequest, types: LeaveType[]): LeaveRequest {
  const restricted = types.find((t) => t.id === r.typeId)?.restricted;
  const mayRead = r.employeeId === s.employee.id || can(s.actor, s.roles, "leave.override", { departmentId: r.departmentId ?? undefined });
  return restricted && !mayRead ? { ...r, reason: "Restricted — visible to the employee and HR only" } : r;
}

export async function canDecide(s: Session, r: LeaveRequest): Promise<"approver" | "override" | null> {
  if (r.status !== "pending" || r.employeeId === s.employee.id) return null;
  const requester = await store.get<Employee>("employees", r.employeeId); if (!requester) return null;
  const { all } = await routing(requester);
  if (routeStage(r.stage, all).some((a) => a.id === s.employee.id)) return "approver";
  if (can(s.actor, s.roles, "leave.override", { departmentId: r.departmentId ?? undefined })) return "override";
  return null;
}

/** Requests the user may see: their own, ones they can decide, and department/global ones via leave.approve / leave.override scope. */
export async function listLeave(s: Session): Promise<LeaveRequest[]> {
  const [all, types] = await Promise.all([store.all<LeaveRequest>("leaveRequests"), getLeaveTypes()]);
  const out: LeaveRequest[] = [];
  for (const r of all) {
    const own = r.employeeId === s.employee.id;
    const scoped = can(s.actor, s.roles, "leave.approve", { departmentId: r.departmentId ?? undefined }) || can(s.actor, s.roles, "leave.override", { departmentId: r.departmentId ?? undefined });
    if (own || scoped || (await canDecide(s, r))) out.push(redact(s, r, types));
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function listApprovalQueue(s: Session) {
  const rows: { request: LeaveRequest; mode: "approver" | "override" }[] = [];
  for (const r of await listLeave(s)) { const m = await canDecide(s, r); if (m) rows.push({ request: r, mode: m }); }
  return rows;
}

export async function decideLeave(s: Session, requestId: string, outcome: "approved" | "rejected", comment: string) {
  const current = await store.get<LeaveRequest>("leaveRequests", requestId); if (!current) throw new ValidationError("Request not found");
  const mode = await canDecide(s, current);
  if (!mode) throw new AuthzError("leave.approve for this request");
  const text = comment.trim();
  if (mode === "override" && text.length < 5) throw new ValidationError("An override needs a written justification");
  if (outcome === "rejected" && text.length < 3) throw new ValidationError("Please give a reason for rejecting");
  const types = await getLeaveTypes(); const type = types.find((t) => t.id === current.typeId)!;
  const now = new Date().toISOString();
  const updated = await store.mutate<LeaveRequest>("leaveRequests", requestId, (cur) => {
    // runs inside one transaction: re-check state so two managers cannot both decide
    if (!cur || cur.status !== "pending" || cur.version !== current.version || cur.stage !== current.stage) throw new ValidationError("This request was already handled or changed by someone else. Refresh and review it again.");
    const decision = { stage: cur.stage, byId: s.employee.id, byName: s.employee.fullName, at: now, outcome: mode === "override" ? ("overridden" as const) : outcome, comment: text };
    const toHr = outcome === "approved" && cur.stage === "manager" && type.requiresHrApproval && mode !== "override";
    const next: LeaveRequest = { ...cur, decisions: [...cur.decisions, decision], updatedAt: now, version: cur.version + 1,
      stage: toHr ? "hr" : cur.stage, status: toHr ? "pending" : outcome };
    const extra: { c: "leaveTx" | "notifications"; put: unknown }[] = [];
    if (next.status === "approved") extra.push({ c: "leaveTx", put: { id: uid(), employeeId: cur.employeeId, typeId: cur.typeId, year: +cur.startDate.slice(0, 4), days: -cur.days, kind: "use", note: `Approved request ${cur.startDate}→${cur.endDate}`, byId: s.employee.id, at: now, requestId: cur.id } satisfies LeaveTx });
    extra.push({ c: "notifications", put: note(cur.employeeId, toHr ? "Leave moved to HR review" : `Leave ${next.status}`, toHr ? `${s.employee.fullName} approved your ${cur.typeName}; HR must now confirm.` : `${s.employee.fullName} ${next.status} your ${cur.typeName} (${cur.startDate} → ${cur.endDate}).${text ? " “" + text + "”" : ""}`, "/leave") });
    return { value: next, extra };
  });
  if (updated.stage === "hr" && updated.status === "pending" && current.stage === "manager") {
    const requester = (await store.get<Employee>("employees", updated.employeeId))!;
    const hr = routeStage("hr", (await routing(requester)).all);
    await store.batch(hr.map((a) => ({ c: "notifications" as const, put: note(a.id, "Leave request awaiting HR approval", `${updated.employeeName}'s ${updated.typeName} passed manager review.`, "/approvals") })));
    updated.routedTo = hr.map((a) => a.id); await store.put("leaveRequests", { ...updated, routedTo: updated.routedTo });
  }
  const verb = mode === "override" ? `Overrode and ${outcome === "approved" ? "approved" : "rejected"}` : outcome === "approved" ? (updated.stage === "hr" && updated.status === "pending" ? "Approved (stage 1) and forwarded to HR" : "Approved") : "Rejected";
  await audit(s.employee.id, mode === "override" ? "leave.overridden" : outcome === "approved" ? "leave.approved" : "leave.rejected", requestId, { status: current.status, stage: current.stage }, { status: updated.status, stage: updated.stage, comment: text }, `${verb} ${current.employeeName}'s ${current.typeName} request (${current.days} day(s), ${current.startDate} to ${current.endDate})${text ? ` — "${text}"` : ""}`);
  return updated;
}

export async function cancelLeave(s: Session, requestId: string) {
  const now = new Date().toISOString(); const today = now.slice(0, 10);
  const before = await store.get<LeaveRequest>("leaveRequests", requestId);
  if (!before || before.employeeId !== s.employee.id) throw new AuthzError("cancel own leave");
  const upd = await store.mutate<LeaveRequest>("leaveRequests", requestId, (cur) => {
    if (!cur || (cur.status !== "pending" && cur.status !== "approved")) throw new ValidationError("Only pending or approved leave can be cancelled");
    if (cur.status === "approved" && cur.endDate < today) throw new ValidationError("Leave that has already finished cannot be cancelled");
    const extra = cur.status === "approved" ? [{ c: "leaveTx" as const, put: { id: uid(), employeeId: cur.employeeId, typeId: cur.typeId, year: +cur.startDate.slice(0, 4), days: cur.days, kind: "restore", note: "Cancelled by employee", byId: s.employee.id, at: now, requestId: cur.id } satisfies LeaveTx }] : [];
    return { value: { ...cur, status: "cancelled", updatedAt: now, version: cur.version + 1 }, extra };
  });
  await audit(s.employee.id, "leave.cancelled", requestId, { status: before.status }, { status: "cancelled" }, `Cancelled their ${before.typeName} request (${before.startDate} to ${before.endDate})`);
  return upd;
}

export async function adjustBalance(s: Session, employeeId: string, typeId: string, days: number, noteText: string, year = new Date().getFullYear()) {
  const emp = await store.get<Employee>("employees", employeeId); if (!emp) throw new ValidationError("Employee not found");
  require(s, "leave.balance.manage", { departmentId: emp.departmentId ?? undefined });
  if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365) throw new ValidationError("Enter a non-zero number of days");
  if (noteText.trim().length < 5) throw new ValidationError("A written reason is required for every balance adjustment");
  const type = (await getLeaveTypes()).find((t) => t.id === typeId); if (!type) throw new ValidationError("Unknown leave type");
  const tx: LeaveTx = { id: uid(), employeeId, typeId, year, days, kind: "adjustment", note: noteText.trim(), byId: s.employee.id, at: new Date().toISOString() };
  await store.batch([{ c: "leaveTx", put: tx }, { c: "notifications", put: note(employeeId, "Leave balance adjusted", `${s.employee.fullName} adjusted your ${type.name} balance by ${days > 0 ? "+" : ""}${days} day(s): ${tx.note}`, "/leave") }]);
  await audit(s.employee.id, "leave.balance_adjusted", employeeId, undefined, tx, `Adjusted ${emp.fullName}'s ${type.name} balance by ${days > 0 ? "+" : ""}${days} day(s) for ${year} — "${tx.note}"`);
}
export const listLeaveTx = async (s: Session, employeeId: string) => {
  const emp = await store.get<Employee>("employees", employeeId);
  if (employeeId !== s.employee.id) require(s, "leave.balance.manage", { departmentId: emp?.departmentId ?? undefined });
  return (await store.all<LeaveTx>("leaveTx")).filter((t) => t.employeeId === employeeId).sort((a, b) => b.at.localeCompare(a.at));
};

export const canDo = (s: Session, p: Permission, t: Target = {}) => can(s.actor, s.roles, p, t);

// ---------- Scheduling ----------
const MIN_REST_HOURS = 8;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
const todayIn = (tz: string, at = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const targetOf = (e: { id?: string; departmentId: string | null; teamIds: string[] }): Target => ({ employeeId: e.id, departmentId: e.departmentId ?? undefined, teamIds: e.teamIds });
const VIEW_PERMS: Permission[] = ["schedule.view.global", "schedule.view.department", "schedule.view.team"];
/** Who the user may see on schedules / the live board: themselves, plus anyone covered by a view.team/department/global grant. */
export const canViewPerson = (s: Session, e: Employee) => e.id === s.employee.id || VIEW_PERMS.some((p) => can(s.actor, s.roles, p, targetOf(e)));
const canEditFor = (s: Session, t: Target) => can(s.actor, s.roles, "schedule.create", t);
export const canManageSchedule = (s: Session) => canAnywhere(s.actor, s.roles, "schedule.create");
const likeOf = (x: Shift): ShiftLike => ({ id: x.id, employeeId: x.employeeId, date: x.date, start: x.start, end: x.end, tz: x.tz, label: x.label });

export const getShiftTemplates = () => kvGet<ShiftTemplate[]>("shiftTemplates", DEFAULT_SHIFT_TEMPLATES);
export async function addShiftTemplate(s: Session, t: Omit<ShiftTemplate, "id">) {
  if (!canManageSchedule(s)) throw new AuthzError("schedule.create");
  if (!t.label.trim()) throw new ValidationError("Template name required");
  const all = await getShiftTemplates();
  if (all.some((x) => x.label.toLowerCase() === t.label.trim().toLowerCase())) return all;
  const next = [...all, { ...t, label: t.label.trim(), id: uid() }]; await kvSet("shiftTemplates", next);
  await audit(s.employee.id, "schedule.template_created", t.label, undefined, t, `Created shift template "${t.label}" (${t.start}–${t.end})`);
  return next;
}

export interface ScheduleData { people: Employee[]; teams: Team[]; shifts: Shift[]; conflicts: Record<string, Conflict[]>; leave: { employeeId: string; startDate: string; endDate: string; label: string }[]; canEdit: boolean }
export async function loadSchedule(s: Session, weekStart: string): Promise<ScheduleData> {
  const [emps, teams, all, leaves, types] = await Promise.all([listEmployees(), listTeams(), store.all<Shift>("shifts"), store.all<LeaveRequest>("leaveRequests"), getLeaveTypes()]);
  const people = emps.filter((e) => e.status === "active" && canViewPerson(s, e));
  const ids = new Set(people.map((p) => p.id));
  const lo = addDays(weekStart, -1), hi = addDays(weekStart, 7);
  const byId = new Map(emps.map((e) => [e.id, e]));
  const shifts = all.filter((x) => x.date >= lo && x.date <= hi).filter((x) => {
    const emp = x.employeeId ? byId.get(x.employeeId) : undefined;
    const tgt = emp ? targetOf(emp) : { departmentId: x.departmentId ?? undefined, teamIds: x.teamId ? [x.teamId] : [] };
    const seesPerson = emp ? ids.has(emp.id) : VIEW_PERMS.some((p) => can(s.actor, s.roles, p, tgt));
    return seesPerson && (x.status === "published" || canEditFor(s, tgt));
  });
  const approved = leaves.filter((r) => r.status === "approved" && ids.has(r.employeeId) && r.endDate >= lo && r.startDate <= hi);
  const leave = approved.map((r) => ({ employeeId: r.employeeId, startDate: r.startDate, endDate: r.endDate, label: types.find((t) => t.id === r.typeId)?.restricted ? "Leave" : r.typeName }));
  const conflicts = Object.fromEntries(findConflicts(shifts.map(likeOf), leave, MIN_REST_HOURS));
  return { people, teams: [...teams].sort((a, b) => a.name.localeCompare(b.name)), shifts, conflicts, leave, canEdit: canManageSchedule(s) };
}

export interface ShiftInput { id?: string; employeeId: string | null; teamId: string | null; departmentId?: string | null; date: string; start: string; end: string; label: string; color: ShiftColor; notes?: string }
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
async function resolveTarget(employeeId: string | null, teamId: string | null, departmentId?: string | null) {
  if (employeeId) { const e = await store.get<Employee>("employees", employeeId); if (!e || e.status !== "active") throw new ValidationError("Employee not found or inactive"); return { emp: e, tz: e.timeZone, dept: e.departmentId, team: teamId ?? e.teamIds[0] ?? null, target: targetOf(e) }; }
  const dept = departmentId ?? (teamId ? (await store.get<Team>("teams", teamId))?.departmentId ?? null : null);
  const tz = dept ? (await store.get<Department>("departments", dept))?.referenceTz ?? "UTC" : "UTC";
  return { emp: null, tz, dept, team: teamId, target: { departmentId: dept ?? undefined, teamIds: teamId ? [teamId] : [] } as Target };
}
export async function saveShift(s: Session, i: ShiftInput): Promise<Shift> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date) || !HHMM.test(i.start) || !HHMM.test(i.end)) throw new ValidationError("Enter a valid date and times");
  if (i.start === i.end) throw new ValidationError("Start and end time cannot be the same");
  if (!i.label.trim() || i.label.length > 40) throw new ValidationError("Shift name required (max 40 characters)");
  const r = await resolveTarget(i.employeeId, i.teamId, i.departmentId);
  if (!canEditFor(s, r.target)) throw new AuthzError("schedule.create for this person/team");
  const hours = spanOf({ date: i.date, start: i.start, end: i.end, tz: r.tz }).hours;
  if (hours > 16) throw new ValidationError(`A shift of ${hours} hours is too long (max 16)`);
  const prev = i.id ? await store.get<Shift>("shifts", i.id) : undefined;
  if (i.id && !prev) throw new ValidationError("Shift not found");
  if (prev) { const old = prev.employeeId ? await store.get<Employee>("employees", prev.employeeId) : null; if (!canEditFor(s, old ? targetOf(old) : { departmentId: prev.departmentId ?? undefined, teamIds: prev.teamId ? [prev.teamId] : [] })) throw new AuthzError("schedule.create for the original shift"); }
  const now = new Date().toISOString();
  const shift: Shift = { id: prev?.id ?? uid(), employeeId: i.employeeId, departmentId: r.dept, teamId: r.team, date: i.date, start: i.start, end: i.end, tz: r.tz, label: i.label.trim(), color: i.color, notes: (i.notes ?? "").slice(0, 300), status: prev?.status ?? "draft", createdAt: prev?.createdAt ?? now, updatedAt: now };
  const ops: { c: "shifts" | "notifications"; put: unknown }[] = [{ c: "shifts", put: shift }];
  const who = r.emp?.fullName ?? "Open shift";
  if (shift.status === "published" && r.emp && r.emp.id !== s.employee.id) ops.push({ c: "notifications", put: note(r.emp.id, "Your shift changed", `${s.employee.fullName} ${prev ? "updated" : "added"} your ${shift.label} shift on ${shift.date} (${shift.start}–${shift.end}).`, "/schedule") });
  await store.batch(ops);
  await audit(s.employee.id, prev ? "schedule.shift_updated" : "schedule.shift_created", shift.id, prev, shift, `${prev ? "Updated" : "Added"} ${shift.label} shift for ${who} on ${shift.date}, ${shift.start}–${shift.end} (${hours}h, ${shift.status})`);
  return shift;
}
export async function deleteShift(s: Session, id: string) {
  const x = await store.get<Shift>("shifts", id); if (!x) return;
  const emp = x.employeeId ? await store.get<Employee>("employees", x.employeeId) : null;
  if (!canEditFor(s, emp ? targetOf(emp) : { departmentId: x.departmentId ?? undefined, teamIds: x.teamId ? [x.teamId] : [] })) throw new AuthzError("schedule.create");
  await store.del("shifts", id);
  if (x.status === "published" && emp && emp.id !== s.employee.id) await store.put("notifications", note(emp.id, "A shift was removed", `${s.employee.fullName} removed your ${x.label} shift on ${x.date}.`, "/schedule"));
  await audit(s.employee.id, "schedule.shift_deleted", id, x, undefined, `Deleted ${x.label} shift for ${emp?.fullName ?? "open shift"} on ${x.date}, ${x.start}–${x.end}`);
}
export async function moveShift(s: Session, id: string, employeeId: string | null, date: string, teamId: string | null) {
  const x = await store.get<Shift>("shifts", id); if (!x) throw new ValidationError("Shift not found");
  return saveShift(s, { id, employeeId, teamId, departmentId: x.departmentId, date, start: x.start, end: x.end, label: x.label, color: x.color, notes: x.notes });
}
export async function publishWeek(s: Session, weekStart: string): Promise<{ published: number; skipped: number }> {
  const [all, emps] = await Promise.all([store.all<Shift>("shifts"), listEmployees()]);
  const byId = new Map(emps.map((e) => [e.id, e])); const end = addDays(weekStart, 6);
  let skipped = 0; const todo: Shift[] = [];
  for (const x of all.filter((y) => y.status === "draft" && y.date >= weekStart && y.date <= end)) {
    const emp = x.employeeId ? byId.get(x.employeeId) : null;
    if (can(s.actor, s.roles, "schedule.publish", emp ? targetOf(emp) : { departmentId: x.departmentId ?? undefined, teamIds: x.teamId ? [x.teamId] : [] })) todo.push(x); else skipped++;
  }
  if (todo.length === 0 && skipped > 0) throw new AuthzError("schedule.publish");
  if (todo.length === 0) return { published: 0, skipped };
  const now = new Date().toISOString(); const people = new Set(todo.map((x) => x.employeeId).filter((v): v is string => !!v && v !== s.employee.id));
  await store.batch([...todo.map((x) => ({ c: "shifts" as const, put: { ...x, status: "published", updatedAt: now } })), ...[...people].map((id) => ({ c: "notifications" as const, put: note(id, "Your schedule was published", `${s.employee.fullName} published the schedule for the week of ${weekStart}.`, "/schedule") }))]);
  if (todo.length) await audit(s.employee.id, "schedule.published", weekStart, undefined, { count: todo.length }, `Published ${todo.length} shift(s) for the week of ${weekStart}, notifying ${people.size} employee(s)`);
  return { published: todo.length, skipped };
}
export async function copyWeek(s: Session, fromStart: string, toStart: string): Promise<number> {
  if (fromStart === toStart) throw new ValidationError("Choose a different week to copy into");
  const data = await loadSchedule(s, fromStart); const dst = await loadSchedule(s, toStart);
  const off = Math.round((Date.parse(toStart) - Date.parse(fromStart)) / 86400_000);
  const have = new Set(dst.shifts.map((x) => `${x.employeeId}|${x.date}|${x.start}|${x.end}`)); let n = 0;
  for (const x of data.shifts.filter((y) => y.date >= fromStart && y.date <= addDays(fromStart, 6))) {
    const date = addDays(x.date, off); if (have.has(`${x.employeeId}|${date}|${x.start}|${x.end}`)) continue;
    try { await saveShift(s, { employeeId: x.employeeId, teamId: x.teamId, departmentId: x.departmentId, date, start: x.start, end: x.end, label: x.label, color: x.color, notes: x.notes }); n++; } catch (e) { if (!(e instanceof AuthzError)) throw e; }
  }
  await audit(s.employee.id, "schedule.week_copied", toStart, undefined, { from: fromStart, count: n }, `Copied ${n} shift(s) from the week of ${fromStart} to the week of ${toStart} as drafts`);
  return n;
}

// ---------- Attendance & live board ----------
export const getOpenSession = async (s: Session) => (await store.all<AttendanceSession>("attendance")).find((a) => a.employeeId === s.employee.id && !a.end);
async function mutateSession(s: Session, fn: (cur: AttendanceSession | undefined, now: string) => AttendanceSession, action: string, text: string) {
  const open = await getOpenSession(s); const now = new Date().toISOString(); const next = fn(open, now);
  await store.put("attendance", next); await audit(s.employee.id, action, next.id, undefined, undefined, text); return next;
}
export const clockIn = (s: Session) => mutateSession(s, (cur, now) => { if (cur) throw new ValidationError("You are already clocked in"); return { id: uid(), employeeId: s.employee.id, start: now, breaks: [] }; }, "attendance.clock_in", "Clocked in");
export const clockOut = (s: Session) => mutateSession(s, (cur, now) => { if (!cur) throw new ValidationError("You are not clocked in"); return { ...cur, end: now, breaks: cur.breaks.map((b) => (b.end ? b : { ...b, end: now })) }; }, "attendance.clock_out", "Clocked out");
export const startBreak = (s: Session) => mutateSession(s, (cur, now) => { if (!cur) throw new ValidationError("Clock in first"); if (cur.breaks.some((b) => !b.end)) throw new ValidationError("You are already on a break"); return { ...cur, breaks: [...cur.breaks, { start: now }] }; }, "attendance.break_start", "Started a break");
export const endBreak = (s: Session) => mutateSession(s, (cur, now) => { if (!cur?.breaks.some((b) => !b.end)) throw new ValidationError("You are not on a break"); return { ...cur, breaks: cur.breaks.map((b) => (b.end ? b : { ...b, end: now })) }; }, "attendance.break_end", "Ended a break");

export interface LivePerson { employee: Employee; team: string; result: LiveResult; since?: string; session?: AttendanceSession }
export async function liveBoard(s: Session, at = new Date()): Promise<LivePerson[]> {
  const [emps, teams, shifts, sessions, leaves] = await Promise.all([listEmployees(), listTeams(), store.all<Shift>("shifts"), store.all<AttendanceSession>("attendance"), store.all<LeaveRequest>("leaveRequests")]);
  const now = at.getTime(); const lo = addDays(at.toISOString().slice(0, 10), -2), hi = addDays(at.toISOString().slice(0, 10), 2);
  return emps.filter((e) => e.status === "active" && canViewPerson(s, e)).map((e) => {
    const mine = shifts.filter((x) => x.employeeId === e.id && x.status === "published" && x.date >= lo && x.date <= hi).map(likeOf);
    const today = todayIn(e.timeZone, at);
    const onLeave = leaves.some((r) => r.employeeId === e.id && r.status === "approved" && r.startDate <= today && today <= r.endDate);
    const session = sessions.find((a) => a.employeeId === e.id && !a.end);
    return { employee: e, team: teams.find((t) => t.id === e.teamIds[0])?.name ?? "No team", session, since: session?.start, result: liveState({ now, employeeId: e.id, timeZone: e.timeZone, shifts: mine, session, onLeaveToday: onLeave }) };
  });
}

// ---------- Tasks ----------
export const getTaskSettings = () => kvGet<TaskSettings>("taskSettings", DEFAULT_TASK_SETTINGS);
export async function saveTaskSettings(s: Session, next: TaskSettings) {
  require(s, "tasks.settings");
  const err = validateTaskSettings(next); if (err) throw new ValidationError(err);
  const before = await getTaskSettings();
  // never strand tasks on a removed level/status
  const tasks = await store.all<Task>("tasks");
  const gone = tasks.find((t) => !next.priorities.some((p) => p.id === t.priorityId) || !next.statuses.some((x) => x.id === t.statusId));
  if (gone) throw new ValidationError("A priority level or status that is still used by tasks cannot be removed. Rename it or move those tasks first.");
  await kvSet("taskSettings", next);
  await audit(s.employee.id, "tasks.settings_updated", "tasks", before, next, "Updated task settings (priority levels, statuses and assignment rules)");
  return next;
}

const sameScope = (a: Employee, b: Employee, scope: TaskSettings["peerScope"]) => scope === "company" || (scope === "department" ? !!a.departmentId && a.departmentId === b.departmentId : a.teamIds.some((t) => b.teamIds.includes(t)));
const managesTasks = (s: Session, e: Employee) => e.id !== s.employee.id && can(s.actor, s.roles, "tasks.manage", targetOf(e));
const canAssignTo = (s: Session, e: Employee, st: TaskSettings) => e.id === s.employee.id || can(s.actor, s.roles, "tasks.assign", targetOf(e)) || (st.allowPeerAssign && sameScope(s.employee, e, st.peerScope));
function accessFor(s: Session, t: Task, assignee: Employee | undefined, st: TaskSettings): Access {
  return taskAccess(t, { me: s.employee.id, managesAssignee: !!assignee && managesTasks(s, assignee), teammate: !!assignee && assignee.teamIds.some((x) => s.employee.teamIds.includes(x)), settings: st });
}
const evt = (s: Session, kind: TaskEvent["kind"], text: string): TaskEvent => ({ id: uid(), at: new Date().toISOString(), byId: s.employee.id, byName: s.employee.fullName, kind, text });
const label = (t: Task, st: TaskSettings) => (t.visibility === "private" ? "a private task" : `"${t.title}"`);

export async function assignableTo(s: Session): Promise<Employee[]> {
  const st = await getTaskSettings();
  return (await listEmployees()).filter((e) => e.status === "active" && canAssignTo(s, e, st));
}

export interface TaskInput { title: string; description?: string; assigneeId: string; priorityId: string; dueDate?: string | null; estimateHours?: number | null; visibility?: "normal" | "private"; sharedWith?: string[] }
export async function createTask(s: Session, i: TaskInput): Promise<Task> {
  const st = await getTaskSettings();
  const title = i.title.trim(); if (!title || title.length > 140) throw new ValidationError("Task title is required (max 140 characters)");
  if ((i.description ?? "").length > 4000) throw new ValidationError("Description is too long");
  const prio = priorityOf(st, i.priorityId); if (!prio) throw new ValidationError("Choose a priority");
  if (i.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(i.dueDate)) throw new ValidationError("Enter a valid deadline");
  if (i.estimateHours != null && (i.estimateHours < 0 || i.estimateHours > 1000)) throw new ValidationError("Estimate must be 0–1000 hours");
  const assignee = await store.get<Employee>("employees", i.assigneeId);
  if (!assignee || assignee.status !== "active") throw new ValidationError("Assignee not found or inactive");
  if (!canAssignTo(s, assignee, st)) throw new AuthzError("assign tasks to this person");
  const visibility = i.visibility ?? "normal";
  if (visibility === "private" && !st.allowPrivate) throw new ValidationError("Private tasks are turned off by your administrator");
  const mgr = assignee.id === s.employee.id || can(s.actor, s.roles, "tasks.assign", targetOf(assignee));
  const peer = !mgr; // a colleague without assign rights over the assignee
  if (peer && prio.rank < st.peerMinRank) throw new ValidationError(`Colleagues cannot set “${prio.name}” priority. Pick a lower level or ask a manager.`);
  const first = st.statuses.find((x) => x.category === "todo")!;
  const needsAccept = peer && st.peerNeedsAccept;
  const now = new Date().toISOString();
  const t: Task = { id: uid(), title, description: (i.description ?? "").trim(), assigneeId: assignee.id, assigneeName: assignee.fullName, creatorId: s.employee.id, creatorName: s.employee.fullName, departmentId: assignee.departmentId, priorityId: prio.id, statusId: first.id, dueDate: i.dueDate || null, estimateHours: i.estimateHours ?? null, visibility, sharedWith: (i.sharedWith ?? []).filter((x) => x !== assignee.id && x !== s.employee.id), createdByPeer: peer, requested: needsAccept, events: [evt(s, "created", needsAccept ? `Requested ${assignee.fullName} to do this` : assignee.id === s.employee.id ? "Created for themselves" : `Assigned to ${assignee.fullName}`)], createdAt: now, updatedAt: now, completedAt: null, version: 1 };
  const ops: { c: "tasks" | "notifications"; put: unknown }[] = [{ c: "tasks", put: t }];
  if (assignee.id !== s.employee.id) ops.push({ c: "notifications", put: note(assignee.id, needsAccept ? "A colleague asked you to do a task" : "New task assigned to you", `${s.employee.fullName}: ${t.title}${t.dueDate ? ` (due ${t.dueDate})` : ""} · ${prio.name}`, "/tasks") });
  await store.batch(ops);
  await audit(s.employee.id, "task.created", t.id, undefined, undefined, `Created ${label(t, st)} for ${assignee.id === s.employee.id ? "themselves" : assignee.fullName} (${prio.name}${t.dueDate ? `, due ${t.dueDate}` : ""}${needsAccept ? ", awaiting acceptance" : ""})`);
  return t;
}

export interface TaskPatch { title?: string; description?: string; priorityId?: string; statusId?: string; dueDate?: string | null; estimateHours?: number | null; assigneeId?: string; visibility?: "normal" | "private" }
export async function updateTask(s: Session, id: string, patch: TaskPatch): Promise<Task> {
  const st = await getTaskSettings();
  const cur = await store.get<Task>("tasks", id); if (!cur) throw new ValidationError("Task not found");
  const assignee = await store.get<Employee>("employees", cur.assigneeId);
  const acc = accessFor(s, cur, assignee, st);
  if (acc.view !== "full") throw new AuthzError("view this task");
  const events: TaskEvent[] = []; const next: Task = { ...cur };
  const names = { p: (x: string) => priorityOf(st, x)?.name ?? x, s: (x: string) => statusOf(st, x)?.name ?? x };
  if (patch.title !== undefined && patch.title.trim() !== cur.title) { if (!acc.editDetails) throw new AuthzError("edit the title"); if (!patch.title.trim() || patch.title.length > 140) throw new ValidationError("Task title is required (max 140 characters)"); next.title = patch.title.trim(); events.push(evt(s, "edited", "Changed the title")); }
  if (patch.description !== undefined && patch.description.trim() !== cur.description) { if (!acc.editDetails) throw new AuthzError("edit the description"); next.description = patch.description.trim().slice(0, 4000); events.push(evt(s, "edited", "Updated the description")); }
  if (patch.estimateHours !== undefined && patch.estimateHours !== cur.estimateHours) { if (!acc.editDetails && !(cur.assigneeId === s.employee.id)) throw new AuthzError("edit the estimate"); next.estimateHours = patch.estimateHours; events.push(evt(s, "edited", `Estimate set to ${patch.estimateHours ?? "none"}h`)); }
  if (patch.priorityId && patch.priorityId !== cur.priorityId) {
    if (!acc.editPriority) throw new AuthzError("change priority");
    const np = priorityOf(st, patch.priorityId); if (!np) throw new ValidationError("Unknown priority");
    if (cur.createdByPeer && cur.creatorId === s.employee.id && np.rank < st.peerMinRank) throw new ValidationError(`Colleagues cannot set “${np.name}” priority`);
    next.priorityId = np.id; events.push(evt(s, "priority", `Priority ${names.p(cur.priorityId)} → ${np.name}`));
  }
  if (patch.dueDate !== undefined && (patch.dueDate || null) !== cur.dueDate) {
    if (!acc.editDue) throw new AuthzError("change the deadline");
    if (patch.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(patch.dueDate)) throw new ValidationError("Enter a valid deadline");
    next.dueDate = patch.dueDate || null; events.push(evt(s, "due", `Deadline ${cur.dueDate ?? "none"} → ${next.dueDate ?? "none"}`));
  }
  if (patch.statusId && patch.statusId !== cur.statusId) {
    if (!acc.changeStatus) throw new AuthzError("change status");
    if (cur.requested) throw new ValidationError("Accept the request first");
    const ns = statusOf(st, patch.statusId); if (!ns) throw new ValidationError("Unknown status");
    next.statusId = ns.id; next.completedAt = ns.category === "done" ? new Date().toISOString() : null; events.push(evt(s, "status", `Status ${names.s(cur.statusId)} → ${ns.name}`));
  }
  if (patch.assigneeId && patch.assigneeId !== cur.assigneeId) {
    if (!acc.reassign) throw new AuthzError("reassign");
    const na = await store.get<Employee>("employees", patch.assigneeId); if (!na || na.status !== "active") throw new ValidationError("Assignee not found or inactive");
    if (!canAssignTo(s, na, st)) throw new AuthzError("assign tasks to this person");
    next.assigneeId = na.id; next.assigneeName = na.fullName; next.departmentId = na.departmentId; events.push(evt(s, "assignee", `Reassigned ${cur.assigneeName} → ${na.fullName}`));
  }
  if (patch.visibility && patch.visibility !== cur.visibility) {
    if (!acc.togglePrivate) throw new AuthzError("change privacy");
    next.visibility = patch.visibility; events.push(evt(s, "visibility", patch.visibility === "private" ? "Made private" : "Made visible to managers"));
  }
  if (events.length === 0) return cur;
  const now = new Date().toISOString(); next.events = [...cur.events, ...events]; next.updatedAt = now; next.version = cur.version + 1;
  const extra: { c: "notifications"; put: unknown }[] = [];
  const me = s.employee.id, nameMe = s.employee.fullName;
  const tell = (toId: string, title: string, body: string) => { if (toId !== me && !extra.some((e) => (e.put as Notification).toId === toId && (e.put as Notification).title === title)) extra.push({ c: "notifications", put: note(toId, title, body, "/tasks") }); };
  for (const e of events) {
    if (e.kind === "priority" || e.kind === "due") tell(next.assigneeId, "Task updated by " + nameMe, `${next.title}: ${e.text}`);
    if (e.kind === "assignee") { tell(next.assigneeId, "A task was assigned to you", `${nameMe}: ${next.title}`); tell(cur.assigneeId, "A task was reassigned", `${next.title} now belongs to ${next.assigneeName}`); }
    if (e.kind === "status") { tell(next.creatorId, "Task status changed", `${nameMe} · ${next.title}: ${e.text}`); if (me !== next.assigneeId) tell(next.assigneeId, "Task status changed", `${nameMe} · ${next.title}: ${e.text}`); }
  }
  const saved = await store.mutate<Task>("tasks", id, (now0) => {
    if (!now0 || now0.version !== cur.version) throw new ValidationError("Someone else changed this task a moment ago. Refresh and try again.");
    return { value: next, extra };
  });
  const sensitive = events.filter((e) => ["priority", "due", "assignee", "visibility"].includes(e.kind) && me !== cur.assigneeId);
  const vis = events.some((e) => e.kind === "visibility");
  if (sensitive.length || vis) await audit(me, "task.changed", id, undefined, undefined, `${sensitive.map((e) => e.text).join("; ")} on ${label(saved, st)} (${cur.assigneeName})`);
  return saved;
}

export async function respondToTaskRequest(s: Session, id: string, accept: boolean, reason = "") {
  const st = await getTaskSettings(); const cur = await store.get<Task>("tasks", id);
  if (!cur || !cur.requested || cur.assigneeId !== s.employee.id) throw new AuthzError("respond to this request");
  if (!accept && reason.trim().length < 3) throw new ValidationError("Please say why you are declining");
  const first = st.statuses.find((x) => x.category === "todo")!, done = st.statuses.find((x) => x.category === "done")!;
  const now = new Date().toISOString();
  const next: Task = accept ? { ...cur, requested: false, statusId: first.id, events: [...cur.events, evt(s, "accepted", "Accepted the request")], updatedAt: now, version: cur.version + 1 }
    : { ...cur, requested: false, statusId: done.id, completedAt: now, events: [...cur.events, evt(s, "declined", `Declined: ${reason.trim()}`)], updatedAt: now, version: cur.version + 1 };
  await store.mutate<Task>("tasks", id, (c) => { if (!c || !c.requested) throw new ValidationError("This request was already answered"); return { value: next, extra: [{ c: "notifications", put: note(cur.creatorId, accept ? "Task request accepted" : "Task request declined", `${s.employee.fullName} ${accept ? "accepted" : "declined"} “${cur.title}”${accept ? "" : `: ${reason.trim()}`}`, "/tasks") }] }; });
  await audit(s.employee.id, accept ? "task.accepted" : "task.declined", id, undefined, undefined, `${accept ? "Accepted" : "Declined"} a task requested by ${cur.creatorName}${cur.visibility === "private" ? "" : ` (“${cur.title}”)`}`);
}

export async function commentOnTask(s: Session, id: string, text: string, kind: "comment" | "change-request" = "comment") {
  const st = await getTaskSettings(); const cur = await store.get<Task>("tasks", id); if (!cur) throw new ValidationError("Task not found");
  const assignee = await store.get<Employee>("employees", cur.assigneeId);
  if (!accessFor(s, cur, assignee, st).comment) throw new AuthzError("comment on this task");
  const t = text.trim(); if (!t || t.length > 1000) throw new ValidationError("Write a comment (max 1000 characters)");
  const next = { ...cur, events: [...cur.events, evt(s, kind, t)], updatedAt: new Date().toISOString(), version: cur.version + 1 };
  const people = new Set([cur.creatorId, cur.assigneeId]);
  if (kind === "change-request" && cur.visibility !== "private" && assignee) {
    const asg = await store.all<RoleAssignment>("assignments");
    for (const e of await listEmployees()) if (e.status === "active" && can({ employeeId: e.id, assignments: asg.filter((x) => x.employeeId === e.id) }, s.roles, "tasks.manage", targetOf(assignee))) people.add(e.id);
  }
  people.delete(s.employee.id);
  await store.mutate<Task>("tasks", id, (c) => { if (!c) throw new ValidationError("Task not found"); return { value: { ...next, events: [...c.events, next.events.at(-1)!], version: c.version + 1 }, extra: [...people].map((p) => ({ c: "notifications" as const, put: note(p, kind === "change-request" ? "Change requested on a task" : "New comment on a task", `${s.employee.fullName} on “${cur.title}”: ${t}`, "/tasks") })) }; });
}

export async function deleteTask(s: Session, id: string) {
  const st = await getTaskSettings(); const cur = await store.get<Task>("tasks", id); if (!cur) return;
  if (!accessFor(s, cur, await store.get<Employee>("employees", cur.assigneeId), st).remove) throw new AuthzError("delete this task");
  await store.del("tasks", id); await audit(s.employee.id, "task.deleted", id, undefined, undefined, `Deleted ${label(cur, st)} (${cur.assigneeName})`);
}

export type TaskView = { task: Task; access: Access } | { placeholder: true; id: string; assigneeId: string; assigneeName: string; createdAt: string };
export async function listTasks(s: Session): Promise<TaskView[]> {
  const [st, all, emps] = await Promise.all([getTaskSettings(), store.all<Task>("tasks"), listEmployees()]);
  const by = new Map(emps.map((e) => [e.id, e])); const cmp = compareTasks(st); const out: TaskView[] = [];
  for (const t of [...all].sort(cmp)) {
    const a = accessFor(s, t, by.get(t.assigneeId), st);
    if (a.view === "full") out.push({ task: t, access: a }); else if (a.view === "placeholder") out.push({ placeholder: true, id: t.id, assigneeId: t.assigneeId, assigneeName: t.assigneeName, createdAt: t.createdAt });
  }
  return out;
}

export async function bulkUpdateTasks(s: Session, ids: string[], patch: Pick<TaskPatch, "priorityId" | "dueDate">) {
  let ok = 0; const failed: string[] = [];
  for (const id of ids) { try { await updateTask(s, id, patch); ok++; } catch (e) { failed.push((e as Error).message); } }
  if (ids.length > 1) await audit(s.employee.id, "task.bulk_changed", "tasks", undefined, undefined, `Bulk-updated ${ok} task(s)${patch.priorityId ? ` to priority ${patch.priorityId}` : ""}${patch.dueDate ? ` with deadline ${patch.dueDate}` : ""}${failed.length ? `; ${failed.length} not permitted` : ""}`);
  return { ok, failed };
}

// ---------- Browser-session helpers (local mode). The remote client replaces these with cookie-based equivalents. ----------
export const isRemote = false;
const SESSION_KEY = "dtiq.session";
export const rememberSession = (s: Session | null) => { if (s) sessionStorage.setItem(SESSION_KEY, s.employee.id); else sessionStorage.removeItem(SESSION_KEY); };
export async function restoreSession(): Promise<Session | null> {
  const id = sessionStorage.getItem(SESSION_KEY); if (!id) return null;
  try { return await buildSession(id); } catch { sessionStorage.removeItem(SESSION_KEY); return null; }
}
