import type { PasswordHash } from "@/core/crypto";
import type { Role, RoleAssignment } from "@/core/permissions";

export interface Department { id: string; name: string; referenceTz: string; archived: boolean; createdAt: string }
export interface Team { id: string; departmentId: string; name: string; region?: string; archived: boolean }
export interface Employee {
  id: string; employeeNo: string; fullName: string; email: string; jobTitle: string;
  departmentId: string | null; teamIds: string[]; managerId: string | null;
  country: string; timeZone: string; status: "active" | "inactive"; employmentType: "full-time" | "part-time" | "contract";
  startDate: string; weeklyHours: number; createdAt: string;
}
export interface Account { employeeId: string; email: string; password: PasswordHash; failed: number; lockedUntil?: string; mustChange: boolean }

export interface OrgSettings {
  companyName: string; defaultTz: string; dateFormat: "locale" | "iso"; timeFormat: "12h" | "24h"; firstDayOfWeek: 0 | 1 | 6;
  sessionIdleMinutes: number; theme: "light" | "dark" | "system";
}

/** AI gateway settings. The API key itself is stored sealed, never in backups. */
export type DataClass = "schedule-aggregates" | "department-coverage" | "leave-aggregates" | "employee-names" | "leave-reasons";
export interface GrokSettings {
  enabled: boolean; baseUrl: string; model: string; hasKey: boolean; keyHint: string;
  allowedData: DataClass[]; redactNames: boolean; requireHumanReview: true; updatedAt?: string;
}
export const DEFAULT_GROK: GrokSettings = {
  enabled: false, baseUrl: "https://api.x.ai/v1", model: "", hasKey: false, keyHint: "",
  allowedData: [], redactNames: true, requireHumanReview: true,
};
export const DATA_CLASS_INFO: Record<DataClass, { label: string; sensitive: boolean }> = {
  "schedule-aggregates": { label: "Schedule & hour totals (no names)", sensitive: false },
  "department-coverage": { label: "Department coverage / staffing gaps", sensitive: false },
  "leave-aggregates": { label: "Leave trends (aggregated, no names)", sensitive: false },
  "employee-names": { label: "Employee names", sensitive: true },
  "leave-reasons": { label: "Leave reasons (medical-adjacent, HR only)", sensitive: true },
};

export type { Role, RoleAssignment };

// ---------- Leave ----------
export interface LeaveType { id: string; name: string; color: string; annualDays: number | null; /* null = unlimited */ requiresHrApproval: boolean; allowNegative: boolean; restricted: boolean /* reason visible to HR only */ }
export const DEFAULT_LEAVE_TYPES: LeaveType[] = [
  { id: "annual", name: "Annual Leave", color: "#117FC3", annualDays: 20, requiresHrApproval: false, allowNegative: false, restricted: false },
  { id: "sick", name: "Sick Leave", color: "#D64545", annualDays: 10, requiresHrApproval: false, allowNegative: false, restricted: true },
  { id: "personal", name: "Personal Leave", color: "#F79227", annualDays: 5, requiresHrApproval: false, allowNegative: false, restricted: false },
  { id: "unpaid", name: "Unpaid Leave", color: "#818B98", annualDays: null, requiresHrApproval: true, allowNegative: true, restricted: false },
  { id: "parental", name: "Maternity / Paternity", color: "#71BF44", annualDays: null, requiresHrApproval: true, allowNegative: true, restricted: true },
];
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";
export interface LeaveDecision { stage: "manager" | "hr"; byId: string; byName: string; at: string; outcome: "approved" | "rejected" | "overridden"; comment: string }
export interface LeaveRequest {
  id: string; employeeId: string; employeeName: string; departmentId: string | null; typeId: string; typeName: string;
  startDate: string; endDate: string; days: number; halfDay: boolean; reason: string;
  status: LeaveStatus; stage: "manager" | "hr"; /** who may act on the current stage when it was routed (informational; re-evaluated on action) */ routedTo: string[];
  decisions: LeaveDecision[]; createdAt: string; updatedAt: string; version: number;
}
/** Append-only: balances are derived from these plus the type entitlement. */
export interface LeaveTx { id: string; employeeId: string; typeId: string; year: number; days: number; kind: "adjustment" | "use" | "restore"; note: string; byId: string; at: string; requestId?: string }
export interface Notification { id: string; toId: string; title: string; body: string; at: string; read: boolean; link?: string }

// ---------- Scheduling & attendance ----------
export type ShiftColor = "blue" | "green" | "orange" | "navy" | "gray";
export interface Shift {
  id: string; employeeId: string | null; /* null = open shift */ departmentId: string | null; teamId: string | null;
  date: string; start: string; end: string; tz: string; label: string; color: ShiftColor; notes: string;
  status: "draft" | "published"; createdAt: string; updatedAt: string;
}
export interface ShiftTemplate { id: string; label: string; start: string; end: string; color: ShiftColor }
export const DEFAULT_SHIFT_TEMPLATES: ShiftTemplate[] = [
  { id: "us", label: "US", start: "22:00", end: "06:00", color: "blue" },
  { id: "emea", label: "EU/PL", start: "14:00", end: "22:00", color: "navy" },
  { id: "apac", label: "AUS/APAC", start: "06:00", end: "14:00", color: "orange" },
  { id: "apac-plus", label: "AUS/APAC+", start: "08:00", end: "16:00", color: "green" },
  { id: "weekend", label: "Weekend", start: "18:30", end: "02:30", color: "gray" },
];
export interface AttendanceSession { id: string; employeeId: string; start: string; end?: string; breaks: { start: string; end?: string }[] }

// ---------- Tasks ----------
export interface TaskEvent { id: string; at: string; byId: string; byName: string; kind: "created" | "status" | "priority" | "due" | "assignee" | "visibility" | "comment" | "change-request" | "accepted" | "declined" | "edited"; text: string }
export interface Task {
  id: string; title: string; description: string; assigneeId: string; assigneeName: string; creatorId: string; creatorName: string;
  departmentId: string | null; priorityId: string; statusId: string; dueDate: string | null; estimateHours: number | null;
  visibility: "normal" | "private"; sharedWith: string[]; createdByPeer: boolean; requested: boolean;
  events: TaskEvent[]; createdAt: string; updatedAt: string; completedAt: string | null; version: number;
}
