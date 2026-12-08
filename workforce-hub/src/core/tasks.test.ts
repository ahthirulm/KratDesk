import { describe, expect, it } from "vitest";
import { compareTasks, DEFAULT_TASK_SETTINGS as S, dueInfo, taskAccess, validateTaskSettings, type AccessCtx, type TaskFacts } from "./tasks";

const T = (o: Partial<TaskFacts> = {}): TaskFacts => ({ assigneeId: "bob", creatorId: "andrew", sharedWith: [], visibility: "normal", ...o });
const C = (o: Partial<AccessCtx> = {}): AccessCtx => ({ me: "bob", managesAssignee: false, teammate: false, settings: S, ...o });

describe("task access", () => {
  it("assignee sees and updates status but cannot re-prioritise someone else's task", () => {
    const a = taskAccess(T(), C());
    expect(a.view).toBe("full"); expect(a.changeStatus).toBe(true); expect(a.editPriority).toBe(false); expect(a.editDue).toBe(false);
  });
  it("assignee may re-prioritise their own self-created task, or any when allowed by config", () => {
    expect(taskAccess(T({ creatorId: "bob" }), C()).editPriority).toBe(true);
    expect(taskAccess(T(), C({ settings: { ...S, assigneeCanEditPriority: true } })).editDue).toBe(true);
  });
  it("manager over the assignee can change priority, deadline and reassign", () => {
    const a = taskAccess(T({ creatorId: "x" }), C({ me: "andrew", managesAssignee: true }));
    expect([a.view, a.editPriority, a.editDue, a.reassign]).toEqual(["full", true, true, true]);
  });
  it("private tasks hide from managers (placeholder only) and from teammates", () => {
    const mgr = taskAccess(T({ visibility: "private", creatorId: "bob" }), C({ me: "andrew", managesAssignee: true }));
    expect([mgr.view, mgr.editPriority, mgr.comment]).toEqual(["placeholder", false, false]);
    expect(taskAccess(T({ visibility: "private" }), C({ me: "carl", teammate: true, settings: { ...S, teammatesSeeEachOther: true } })).view).toBe("none");
    expect(taskAccess(T({ visibility: "private" }), C({ me: "andrew" })).view).toBe("full"); // creator keeps access
    expect(taskAccess(T({ visibility: "private", creatorId: "bob" }), C({ me: "andrew", managesAssignee: true, settings: { ...S, privatePlaceholder: false } })).view).toBe("none");
  });
  it("shared-with grants access; unrelated people see nothing", () => {
    expect(taskAccess(T({ sharedWith: ["dee"] }), C({ me: "dee" })).view).toBe("full");
    expect(taskAccess(T(), C({ me: "zed" })).view).toBe("none");
  });
  it("teammate visibility is opt-in", () => {
    expect(taskAccess(T(), C({ me: "carl", teammate: true })).view).toBe("none");
    expect(taskAccess(T(), C({ me: "carl", teammate: true, settings: { ...S, teammatesSeeEachOther: true } })).view).toBe("full");
  });
});

describe("ordering and deadlines", () => {
  it("sorts by priority, then deadline, no-deadline last", () => {
    const mk = (priorityId: string, dueDate: string | null, createdAt = "1") => ({ priorityId, dueDate, createdAt });
    const list = [mk("low", "2026-01-01"), mk("high", null), mk("urgent", "2026-05-01"), mk("high", "2026-02-01")];
    expect(list.sort(compareTasks(S)).map((x) => `${x.priorityId}:${x.dueDate}`)).toEqual(["urgent:2026-05-01", "high:2026-02-01", "high:null", "low:2026-01-01"]);
  });
  it("describes deadlines", () => {
    expect(dueInfo("2026-12-05", "2026-12-08", false)).toEqual({ label: "Overdue by 3 days", tone: "overdue" });
    expect(dueInfo("2026-12-08", "2026-12-08", false).label).toBe("Due today");
    expect(dueInfo("2026-12-05", "2026-12-08", true).tone).toBe("ok");
    expect(dueInfo(null, "2026-12-08", false).tone).toBe("none");
  });
  it("rejects configs that would break the module", () => {
    expect(validateTaskSettings(S)).toBeNull();
    expect(validateTaskSettings({ ...S, statuses: S.statuses.filter((x) => x.category !== "done") })).toMatch(/Done/);
    expect(validateTaskSettings({ ...S, priorities: [S.priorities[0]] })).toMatch(/two/);
  });
});
