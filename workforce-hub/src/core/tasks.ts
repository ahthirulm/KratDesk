/** Task rules as pure functions so they are unit-tested independently of storage/UI. */
export interface TaskPriority { id: string; name: string; color: string; rank: number /* 0 = most important */ }
export interface TaskStatus { id: string; name: string; color: string; category: "todo" | "active" | "blocked" | "done" }

export interface TaskSettings {
  priorities: TaskPriority[]; statuses: TaskStatus[];
  /** Colleagues (people without manager rights over the assignee) may assign tasks to each other. */
  allowPeerAssign: boolean; peerScope: "team" | "department" | "company";
  /** Peer-assigned tasks wait as "requested" until the assignee accepts. */
  peerNeedsAccept: boolean;
  /** Lowest rank number a peer may use (e.g. 1 = peers cannot mark Urgent when Urgent has rank 0). */
  peerMinRank: number;
  allowPrivate: boolean;
  /** Managers see "Private task" (no details) in workload counts instead of nothing. */
  privatePlaceholder: boolean;
  /** Teammates on the same team can see each other's non-private tasks. */
  teammatesSeeEachOther: boolean;
  /** Assignees may change priority/deadline of tasks assigned by others (otherwise they must request a change). */
  assigneeCanEditPriority: boolean;
}

export const DEFAULT_TASK_SETTINGS: TaskSettings = {
  priorities: [
    { id: "urgent", name: "Urgent", color: "#D64545", rank: 0 }, { id: "high", name: "High", color: "#F79227", rank: 1 },
    { id: "medium", name: "Medium", color: "#117FC3", rank: 2 }, { id: "low", name: "Low", color: "#818B98", rank: 3 },
  ],
  statuses: [
    { id: "todo", name: "Not started", color: "#818B98", category: "todo" }, { id: "doing", name: "In progress", color: "#117FC3", category: "active" },
    { id: "blocked", name: "Blocked", color: "#D64545", category: "blocked" }, { id: "review", name: "In review", color: "#F79227", category: "active" },
    { id: "done", name: "Done", color: "#71BF44", category: "done" },
  ],
  allowPeerAssign: true, peerScope: "department", peerNeedsAccept: true, peerMinRank: 1,
  allowPrivate: true, privatePlaceholder: true, teammatesSeeEachOther: false, assigneeCanEditPriority: false,
};

export interface TaskFacts { assigneeId: string; creatorId: string; sharedWith: string[]; visibility: "normal" | "private" }
export interface AccessCtx { me: string; managesAssignee: boolean; teammate: boolean; settings: TaskSettings }
export type ViewLevel = "none" | "placeholder" | "full";
export interface Access { view: ViewLevel; changeStatus: boolean; editDetails: boolean; editPriority: boolean; editDue: boolean; reassign: boolean; remove: boolean; comment: boolean; togglePrivate: boolean }

export function taskAccess(t: TaskFacts, c: AccessCtx): Access {
  const isAssignee = t.assigneeId === c.me, isCreator = t.creatorId === c.me, party = isAssignee || isCreator || t.sharedWith.includes(c.me);
  let view: ViewLevel = "none";
  if (party) view = "full";
  else if (t.visibility === "private") view = c.managesAssignee && c.settings.privatePlaceholder ? "placeholder" : "none";
  else if (c.managesAssignee || (c.teammate && c.settings.teammatesSeeEachOther)) view = "full";
  const full = view === "full", mgr = c.managesAssignee && t.visibility !== "private" ;
  const selfOwned = t.creatorId === t.assigneeId;
  return {
    view,
    changeStatus: full && (isAssignee || isCreator || mgr),
    editDetails: full && (isCreator || mgr),
    editPriority: full && (isCreator || mgr || (isAssignee && (selfOwned || c.settings.assigneeCanEditPriority))),
    editDue: full && (isCreator || mgr || (isAssignee && (selfOwned || c.settings.assigneeCanEditPriority))),
    reassign: full && (isCreator || mgr),
    remove: full && (isCreator || mgr),
    comment: full,
    togglePrivate: c.settings.allowPrivate && (isCreator || (isAssignee && selfOwned)),
  };
}

export const priorityOf = (s: TaskSettings, id: string) => s.priorities.find((p) => p.id === id);
export const statusOf = (s: TaskSettings, id: string) => s.statuses.find((x) => x.id === id);
export const isDone = (s: TaskSettings, statusId: string) => statusOf(s, statusId)?.category === "done";

/** Priority first, then nearest deadline (no deadline last), then oldest. */
export function compareTasks(s: TaskSettings) {
  return (a: { priorityId: string; dueDate: string | null; createdAt: string }, b: typeof a) =>
    (priorityOf(s, a.priorityId)?.rank ?? 99) - (priorityOf(s, b.priorityId)?.rank ?? 99) ||
    (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") || a.createdAt.localeCompare(b.createdAt);
}

export function dueInfo(due: string | null, today: string, done: boolean): { label: string; tone: "none" | "ok" | "soon" | "overdue" } {
  if (!due) return { label: "No deadline", tone: "none" };
  if (done) return { label: due, tone: "ok" };
  const d = Math.round((Date.parse(due) - Date.parse(today)) / 86400_000);
  if (d < 0) return { label: `Overdue by ${-d} day${d === -1 ? "" : "s"}`, tone: "overdue" };
  if (d === 0) return { label: "Due today", tone: "soon" };
  if (d === 1) return { label: "Due tomorrow", tone: "soon" };
  return { label: `Due in ${d} days`, tone: d <= 3 ? "soon" : "ok" };
}

/** Validation for admin edits so the config can never lock the module. */
export function validateTaskSettings(s: TaskSettings): string | null {
  if (s.priorities.length < 2) return "Keep at least two priority levels";
  if (new Set(s.priorities.map((p) => p.id)).size !== s.priorities.length || new Set(s.statuses.map((p) => p.id)).size !== s.statuses.length) return "Duplicate ids";
  if (s.priorities.some((p) => !p.name.trim()) || s.statuses.some((p) => !p.name.trim())) return "Every level and status needs a name";
  if (!s.statuses.some((x) => x.category === "todo")) return "At least one status must be of type “Not started”";
  if (!s.statuses.some((x) => x.category === "done")) return "At least one status must be of type “Done”";
  if (!s.statuses.some((x) => x.category === "active")) return "At least one status must be of type “In progress”";
  return null;
}
