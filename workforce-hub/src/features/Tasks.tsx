import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Flame, Lock, MessageSquare, Plus, Trash2, X } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Employee, Task } from "@/data/model";
import { dueInfo, isDone, priorityOf, statusOf, type TaskSettings } from "@/core/tasks";
import { Avatar } from "@/ui/clock";
import { Empty, Field, Notice, Page, useAction, useEscape } from "@/ui/bits";

type View = svc.TaskView; const isFull = (v: View): v is Extract<View, { task: Task }> => "task" in v;
const todayStr = () => new Date().toISOString().slice(0, 10);

function PriorityChip({ st, id }: { st: TaskSettings; id: string }) { const p = priorityOf(st, id); return <span className="badge" style={{ color: p?.color }}><span aria-hidden>{p?.rank === 0 ? "▲▲" : p?.rank === 1 ? "▲" : p && p.rank >= st.priorities.length - 1 ? "▽" : "●"}</span>{p?.name ?? id}</span>; }
function DueChip({ t, st }: { t: Task; st: TaskSettings }) { const d = dueInfo(t.dueDate, todayStr(), isDone(st, t.statusId)); return <span className={`text-xs font-semibold ${d.tone === "overdue" ? "text-red-700 dark:text-red-300" : d.tone === "soon" ? "text-orange-700 dark:text-accent" : "muted"}`}>{d.tone === "overdue" && <AlertTriangle size={12} className="inline mr-1" aria-hidden />}{d.label}</span>; }

export function TasksPage() {
  const { session } = useAuth(); const s = session!; const me = s.employee.id;
  const [st, setSt] = useState<TaskSettings | null>(null); const [views, setViews] = useState<View[]>([]); const [emps, setEmps] = useState<Employee[]>([]);
  const [tab, setTab] = useState<"mine" | "requests" | "by-me" | "team">("mine"); const [showDone, setShowDone] = useState(false); const [open, setOpen] = useState<string | null>(null); const [creating, setCreating] = useState(false); const [person, setPerson] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set()); const a = useAction();
  const load = useCallback(async () => { setSt(await svc.getTaskSettings()); setViews(await svc.listTasks(s)); setEmps(await svc.listEmployees()); }, [s]);
  useEffect(() => { void load(); const t = setInterval(load, 20_000); return () => clearInterval(t); }, [load]);
  if (!st) return null;
  const full = views.filter(isFull).map((v) => v.task); const isMgr = svc.allowed(s, "tasks.manage");
  const mine = full.filter((t) => t.assigneeId === me && !t.requested), reqs = full.filter((t) => t.assigneeId === me && t.requested), byMe = full.filter((t) => t.creatorId === me && t.assigneeId !== me);
  const list = (tab === "mine" ? mine : tab === "by-me" ? byMe : tab === "requests" ? reqs : []).filter((t) => showDone || !isDone(st, t.statusId));
  const upd = (id: string, p: svc.TaskPatch, ok = "Saved") => a.run(async () => { await svc.updateTask(s, id, p); await load(); }, ok);
  const ppl = emps.filter((e) => e.status === "active");
  const nameOf = (id: string) => emps.find((e) => e.id === id)?.fullName ?? "";
  const row = (t: Task) => { const acc = (views.find((v) => isFull(v) && v.task.id === t.id) as Extract<View, { task: Task }>).access; const other = tab === "by-me" || t.assigneeId !== me; return (
    <li key={t.id} className="p-3 grid grid-cols-[auto_1fr_auto] md:grid-cols-[auto_minmax(0,1fr)_150px_150px_130px] gap-3 items-center">
      <PriorityChip st={st} id={t.priorityId} />
      <button className="text-left min-w-0" onClick={() => setOpen(t.id)}><span className="font-semibold truncate block">{t.visibility === "private" && <Lock size={13} className="inline mr-1 text-slate" aria-label="Private" />}{t.title}</span><span className="text-xs muted truncate block">{other ? `For ${t.assigneeName}` : t.creatorId === me ? "Created by you" : `From ${t.creatorName}`}{t.createdByPeer && t.creatorId !== me ? " · colleague request" : ""}</span></button>
      <div className="hidden md:block"><select className="input !min-h-9 !py-1 text-sm" aria-label={`Status of ${t.title}`} value={t.statusId} disabled={!acc.changeStatus} onChange={(e) => upd(t.id, { statusId: e.target.value }, "Status updated")} style={{ borderColor: statusOf(st, t.statusId)?.color }}>{st.statuses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <div className="hidden md:block"><DueChip t={t} st={st} /></div>
      <div className="text-right"><button className="btn btn-ghost !min-h-8 !py-1 text-sm" onClick={() => setOpen(t.id)}>Open</button></div>
    </li>); };
  const empty = tab === "mine" ? "Nothing on your plate. Add a task for yourself or wait for an assignment." : tab === "requests" ? "No colleague requests waiting for you." : "You haven't assigned tasks to anyone.";
  return (
    <Page title="Tasks" subtitle="What you're working on, its priority, deadline and status — and what you've asked of others."
      actions={<button className="btn btn-accent" onClick={() => setCreating(true)}><Plus size={16} aria-hidden />New task</button>}>
      <div className="flex flex-wrap gap-2 items-center" role="tablist" aria-label="Task views">
        {([["mine", `My tasks (${mine.filter((t) => !isDone(st, t.statusId)).length})`], ["requests", `Requests${reqs.length ? ` (${reqs.length})` : ""}`], ["by-me", "Assigned by me"], ...(isMgr ? [["team", "Team workload"]] : [])] as [typeof tab, string][]).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`btn ${tab === k ? "btn-primary" : "btn-ghost"}`} onClick={() => { setTab(k); setSel(new Set()); }}>{l}</button>)}
        {tab !== "team" && <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />Show completed</label>}
      </div>
      {a.error && <Notice kind="error">{a.error}</Notice>}
      {tab === "requests" && reqs.length > 0 && <ul className="grid gap-3 stagger">{reqs.map((t) => <li key={t.id} className="card p-4 flex flex-wrap items-center gap-3 border-l-4 border-l-accent"><div className="flex-1 min-w-52"><div className="font-semibold">{t.title}</div><div className="text-sm muted">{t.creatorName} asked you · <PriorityChip st={st} id={t.priorityId} /> · <DueChip t={t} st={st} /></div></div><DeclineButtons id={t.id} onDone={load} /></li>)}</ul>}
      {tab !== "team" && tab !== "requests" && (list.length === 0 ? <Empty>{empty}</Empty> : <ul className="card divide-y divide-[var(--line)] stagger">{list.map(row)}</ul>)}
      {tab === "team" && <TeamWorkload st={st} views={views} emps={ppl} person={person} setPerson={setPerson} sel={sel} setSel={setSel} load={load} open={setOpen} />}
      {open && (() => { const v = views.find((x) => isFull(x) && x.task.id === open); return v && isFull(v) ? <Drawer key={open} v={v} st={st} people={ppl} nameOf={nameOf} onClose={() => setOpen(null)} reload={load} /> : null; })()}
      {creating && <NewTask st={st} onClose={() => setCreating(false)} onDone={async () => { setCreating(false); await load(); }} />}
    </Page>
  );
}

function DeclineButtons({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const { session } = useAuth(); const s = session!; const a = useAction(); const [why, setWhy] = useState(false); const [r, setR] = useState("");
  return <div className="flex flex-wrap gap-2 items-center">{!why ? <><button className="btn btn-primary" onClick={() => a.run(async () => { await svc.respondToTaskRequest(s, id, true); await onDone(); }, "Request accepted")}><Check size={14} aria-hidden />Accept</button><button className="btn btn-ghost" onClick={() => setWhy(true)}><X size={14} aria-hidden />Decline</button></> : <><input className="input !w-60" autoFocus placeholder="Reason for declining" value={r} onChange={(e) => setR(e.target.value)} /><button className="btn btn-ghost" onClick={() => a.run(async () => { await svc.respondToTaskRequest(s, id, false, r); await onDone(); }, "Request declined")}>Send</button></>}{a.error && <span className="text-xs text-red-700 dark:text-red-300">{a.error}</span>}</div>;
}

function TeamWorkload({ st, views, emps, person, setPerson, sel, setSel, load, open }: { st: TaskSettings; views: View[]; emps: Employee[]; person: string | null; setPerson: (p: string | null) => void; sel: Set<string>; setSel: (s: Set<string>) => void; load: () => Promise<void>; open: (id: string) => void }) {
  const { session } = useAuth(); const s = session!; const a = useAction(); const [bp, setBp] = useState(""); const [bd, setBd] = useState("");
  const today = todayStr();
  const stats = useMemo(() => emps.filter((e) => e.id !== s.employee.id || views.some((v) => isFull(v) && v.task.assigneeId === e.id)).map((e) => {
    const mine = views.filter((v) => (isFull(v) ? v.task.assigneeId : v.assigneeId) === e.id);
    const open = mine.filter((v) => isFull(v) && !isDone(st, v.task.statusId)) as Extract<View, { task: Task }>[];
    return { e, open: open.length, overdue: open.filter((v) => v.task.dueDate && v.task.dueDate < today).length, urgent: open.filter((v) => priorityOf(st, v.task.priorityId)?.rank === 0).length, hidden: mine.filter((v) => !isFull(v)).length, blocked: open.filter((v) => statusOf(st, v.task.statusId)?.category === "blocked").length };
  }).filter((x) => x.open || x.hidden), [views, emps, st, today, s.employee.id]);
  const rows = person ? views.filter(isFull).filter((v) => v.task.assigneeId === person && !isDone(st, v.task.statusId)) : [];
  const top = st.priorities.find((p) => p.rank === 0) ?? st.priorities[0];
  const bulk = () => a.run(async () => { const r = await svc.bulkUpdateTasks(s, [...sel], { priorityId: bp || undefined, dueDate: bd || undefined }); setSel(new Set()); setBp(""); setBd(""); await load(); if (r.failed.length) throw new Error(`${r.ok} updated, ${r.failed.length} not permitted`); }, "Tasks updated");
  const maxLoad = Math.max(1, ...stats.map((x) => x.open + x.hidden));
  return (
    <div className="space-y-4">
      {stats.length === 0 ? <Empty>No tasks in your scope yet.</Empty> : <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3 stagger">{stats.map(({ e, ...n }) => (
        <button key={e.id} onClick={() => { setPerson(person === e.id ? null : e.id); setSel(new Set()); }} aria-pressed={person === e.id} className={`card p-4 text-left lift ${person === e.id ? "ring-2 ring-brand" : ""}`}>
          <div className="flex items-center gap-3"><Avatar id={e.id} name={e.fullName} /><div className="min-w-0"><div className="font-semibold truncate">{e.fullName}</div><div className="text-xs muted">{n.open} open{n.hidden ? ` · ${n.hidden} private (details hidden)` : ""}</div></div></div>
          <div className="h-2 rounded-full bg-[var(--line)] mt-3 overflow-hidden" role="img" aria-label={`Workload ${n.open + n.hidden} tasks`}><div className="bar h-full rounded-full bg-brand" style={{ width: `${((n.open + n.hidden) / maxLoad) * 100}%` }} /></div>
          <div className="flex gap-2 mt-3 flex-wrap text-xs">{n.urgent > 0 && <span className="badge text-red-700 dark:text-red-300"><Flame size={11} aria-hidden />{n.urgent} {top.name.toLowerCase()}</span>}{n.overdue > 0 && <span className="badge text-red-700 dark:text-red-300"><AlertTriangle size={11} aria-hidden />{n.overdue} overdue</span>}{n.blocked > 0 && <span className="badge text-orange-700 dark:text-accent">{n.blocked} blocked</span>}</div>
        </button>))}</div>}
      {person && <section className="card overflow-hidden pop" aria-label="Tasks for selected person">
        <div className="p-3 flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--bg)]">
          <h2 className="font-bold mr-2">{emps.find((e) => e.id === person)?.fullName}'s tasks · sorted by priority, then deadline</h2>
          {sel.size > 0 && <><span className="badge text-brand">{sel.size} selected</span><select className="input !w-auto !min-h-9" aria-label="Set priority for selected" value={bp} onChange={(e) => setBp(e.target.value)}><option value="">Priority…</option>{st.priorities.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><input className="input !w-auto !min-h-9" type="date" aria-label="Set deadline for selected" value={bd} onChange={(e) => setBd(e.target.value)} /><button className="btn btn-primary !min-h-9" disabled={!bp && !bd} data-busy={a.busy} onClick={bulk}>Apply</button></>}
        </div>
        {a.error && <div className="p-3"><Notice kind="error">{a.error}</Notice></div>}
        {rows.length === 0 ? <p className="p-4 muted text-sm">No open tasks you can see for this person.</p> : <ul className="divide-y divide-[var(--line)]">{rows.map(({ task: t, access }) => (
          <li key={t.id} className="p-3 grid grid-cols-[auto_1fr] lg:grid-cols-[auto_minmax(0,1fr)_150px_160px_auto] gap-3 items-center">
            <input type="checkbox" aria-label={`Select ${t.title}`} checked={sel.has(t.id)} disabled={!access.editPriority} onChange={(e) => { const n = new Set(sel); e.target.checked ? n.add(t.id) : n.delete(t.id); setSel(n); }} />
            <button className="text-left min-w-0" onClick={() => open(t.id)}><span className="font-semibold block truncate">{t.visibility === "private" && <Lock size={13} className="inline mr-1" aria-hidden />}{t.title}</span><span className="text-xs muted"><DueChip t={t} st={st} /> · {statusOf(st, t.statusId)?.name}</span></button>
            <select className="input !min-h-9 !py-1 text-sm" aria-label={`Priority of ${t.title}`} disabled={!access.editPriority} value={t.priorityId} onChange={(e) => a.run(async () => { await svc.updateTask(s, t.id, { priorityId: e.target.value }); await load(); }, "Priority updated")} style={{ borderColor: priorityOf(st, t.priorityId)?.color }}>{st.priorities.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <input className="input !min-h-9 !py-1 text-sm" type="date" aria-label={`Deadline of ${t.title}`} disabled={!access.editDue} value={t.dueDate ?? ""} onChange={(e) => a.run(async () => { await svc.updateTask(s, t.id, { dueDate: e.target.value || null }); await load(); }, "Deadline updated")} />
            {access.editPriority && priorityOf(st, t.priorityId)?.rank !== 0 ? <button className="btn btn-ghost !min-h-9 !text-red-700 dark:!text-red-300" onClick={() => a.run(async () => { await svc.updateTask(s, t.id, { priorityId: top.id }); await load(); }, `Marked ${top.name}`)}><Flame size={14} aria-hidden />Make {top.name.toLowerCase()}</button> : <span />}
          </li>))}</ul>}
      </section>}
    </div>
  );
}

function Drawer({ v, st, people, nameOf, onClose, reload }: { v: Extract<View, { task: Task }>; st: TaskSettings; people: Employee[]; nameOf: (id: string) => string; onClose: () => void; reload: () => Promise<void> }) {
  useEscape(onClose);
  const { session } = useAuth(); const s = session!; const { task: t, access: acc } = v; const a = useAction(); const [c, setC] = useState(""); const [d, setD] = useState({ title: t.title, description: t.description });
  const go = (p: svc.TaskPatch, ok = "Saved") => a.run(async () => { await svc.updateTask(s, t.id, p); await reload(); }, ok);
  const canAssign = acc.reassign;
  const [assignables, setAssignables] = useState<Employee[]>([]); useEffect(() => { if (canAssign) svc.assignableTo(s).then(setAssignables); }, [canAssign, s]);
  return (
    <div className="fixed inset-0 z-40 bg-navy/50 flex justify-end" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <aside role="dialog" aria-modal="true" aria-label="Task details" className="card !rounded-none w-full max-w-lg h-full overflow-y-auto p-5 space-y-4 toast">
        <div className="flex justify-between gap-2"><div className="flex flex-wrap gap-2 items-center"><PriorityChip st={st} id={t.priorityId} />{t.visibility === "private" && <span className="badge text-slate"><Lock size={11} aria-hidden />Private</span>}{t.requested && <span className="badge text-accent">Awaiting acceptance</span>}</div><button className="btn btn-ghost !px-2" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
        {acc.editDetails ? <input className="input text-lg font-bold" aria-label="Title" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} onBlur={() => d.title !== t.title && go({ title: d.title })} /> : <h2 className="text-xl font-bold">{t.title}</h2>}
        {acc.editDetails ? <textarea className="input" rows={4} aria-label="Description" placeholder="Description" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} onBlur={() => d.description !== t.description && go({ description: d.description })} /> : t.description && <p className="text-sm whitespace-pre-wrap">{t.description}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status"><select className="input" disabled={!acc.changeStatus || t.requested} value={t.statusId} onChange={(e) => go({ statusId: e.target.value }, "Status updated")}>{st.statuses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          <Field label="Priority"><select className="input" disabled={!acc.editPriority} value={t.priorityId} onChange={(e) => go({ priorityId: e.target.value }, "Priority updated")}>{st.priorities.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Deadline"><input className="input" type="date" disabled={!acc.editDue} value={t.dueDate ?? ""} onChange={(e) => go({ dueDate: e.target.value || null }, "Deadline updated")} /></Field>
          <Field label="Estimate (hours)"><input className="input" type="number" min={0} step={0.5} disabled={!(acc.editDetails || t.assigneeId === s.employee.id)} defaultValue={t.estimateHours ?? ""} onBlur={(e) => { const n = e.target.value === "" ? null : +e.target.value; if (n !== t.estimateHours) void go({ estimateHours: n }); }} /></Field>
          <Field label="Assigned to">{canAssign ? <select className="input" value={t.assigneeId} onChange={(e) => go({ assigneeId: e.target.value }, "Reassigned")}>{[...assignables, ...people.filter((p) => p.id === t.assigneeId && !assignables.some((x) => x.id === p.id))].map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select> : <div className="input flex items-center">{t.assigneeName}</div>}</Field>
          <Field label="Assigned by"><div className="input flex items-center">{t.creatorName}</div></Field>
        </div>
        {acc.togglePrivate && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={t.visibility === "private"} onChange={(e) => go({ visibility: e.target.checked ? "private" : "normal" }, e.target.checked ? "Task is now private" : "Task is now visible to managers")} /><span><b>Private task</b> — managers only see that you have a private task, not what it is.</span></label>}
        {!acc.editPriority && t.assigneeId === s.employee.id && !t.requested && <div className="rounded-xl bg-[var(--bg)] p-3 text-sm"><p className="mb-2">Priority and deadline are set by {t.creatorName}. Need a change?</p><div className="flex gap-2"><input className="input" placeholder="e.g. Can this move to Friday?" value={c} onChange={(e) => setC(e.target.value)} /><button className="btn btn-ghost" disabled={!c.trim()} onClick={() => a.run(async () => { await svc.commentOnTask(s, t.id, c, "change-request"); setC(""); await reload(); }, "Change request sent")}>Request change</button></div></div>}
        {a.error && <Notice kind="error">{a.error}</Notice>}
        <section aria-label="History"><h3 className="font-bold mb-2 flex gap-2 items-center"><MessageSquare size={16} aria-hidden />Activity</h3>
          <ol className="space-y-2 text-sm">{[...t.events].reverse().map((e) => <li key={e.id} className={`rounded-lg p-2 ${e.kind === "change-request" ? "bg-accent/15 border-l-4 border-l-accent" : e.kind === "comment" ? "bg-[var(--bg)]" : ""}`}><b>{e.byName}</b> <span className="muted text-xs">{new Date(e.at).toLocaleString()}</span><div>{e.kind === "change-request" && <span className="badge text-accent mr-1">Change request</span>}{e.text}</div></li>)}</ol>
          {acc.comment && <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); if (c.trim()) a.run(async () => { await svc.commentOnTask(s, t.id, c); setC(""); await reload(); }, "Comment added"); }}><input className="input" aria-label="Add a comment" placeholder="Add a comment…" value={c} onChange={(e) => setC(e.target.value)} /><button className="btn btn-primary" disabled={!c.trim()}>Post</button></form>}
        </section>
        {acc.remove && <button className="btn btn-ghost !text-red-700 dark:!text-red-300" onClick={() => { if (confirm("Delete this task? This cannot be undone.")) a.run(async () => { await svc.deleteTask(s, t.id); await reload(); onClose(); }, "Task deleted"); }}><Trash2 size={14} aria-hidden />Delete task</button>}
        <p className="text-xs muted">{nameOf(t.assigneeId) && `Created ${new Date(t.createdAt).toLocaleDateString()}`}{t.completedAt && ` · completed ${new Date(t.completedAt).toLocaleDateString()}`}</p>
      </aside>
    </div>
  );
}

function NewTask({ st, onClose, onDone }: { st: TaskSettings; onClose: () => void; onDone: () => Promise<void> }) {
  useEscape(onClose);
  const { session } = useAuth(); const s = session!; const a = useAction(); const [who, setWho] = useState<Employee[]>([]);
  const [f, setF] = useState({ title: "", description: "", assigneeId: s.employee.id, priorityId: st.priorities[Math.min(2, st.priorities.length - 1)].id, dueDate: "", estimateHours: "", priv: false });
  useEffect(() => { svc.assignableTo(s).then(setWho); }, [s]);
  const target = who.find((p) => p.id === f.assigneeId); const peer = f.assigneeId !== s.employee.id && !svc.canDo(s, "tasks.assign", { employeeId: target?.id, departmentId: target?.departmentId ?? undefined, teamIds: target?.teamIds });
  const prios = st.priorities.filter((p) => !peer || p.rank >= st.peerMinRank);
  useEffect(() => { if (!prios.some((p) => p.id === f.priorityId)) setF((x) => ({ ...x, priorityId: prios[0]?.id ?? x.priorityId })); }, [peer]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fixed inset-0 z-40 bg-navy/60 grid place-items-center p-4" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <form role="dialog" aria-modal="true" aria-label="New task" className="card pop w-full max-w-xl p-5 grid sm:grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await svc.createTask(s, { title: f.title, description: f.description, assigneeId: f.assigneeId, priorityId: f.priorityId, dueDate: f.dueDate || null, estimateHours: f.estimateHours === "" ? null : +f.estimateHours, visibility: f.priv ? "private" : "normal" }); await onDone(); }, f.assigneeId === s.employee.id ? "Task added" : peer && st.peerNeedsAccept ? "Request sent — they need to accept" : "Task assigned"); }}>
        <h2 className="font-bold text-lg sm:col-span-2">New task</h2>
        <div className="sm:col-span-2"><Field label="What needs doing?"><input className="input" autoFocus required maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Details (optional)"><textarea className="input" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <Field label="Assign to"><select className="input" value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>{who.map((p) => <option key={p.id} value={p.id}>{p.id === s.employee.id ? "Myself" : p.fullName}</option>)}</select></Field>
        <Field label="Priority" hint={peer ? "Colleague requests have a priority cap set by your administrator." : undefined}><select className="input" value={f.priorityId} onChange={(e) => setF({ ...f, priorityId: e.target.value })}>{prios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Deadline"><input className="input" type="date" min={todayStr()} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
        <Field label="Estimate (hours)"><input className="input" type="number" min={0} step={0.5} value={f.estimateHours} onChange={(e) => setF({ ...f, estimateHours: e.target.value })} /></Field>
        {st.allowPrivate && <label className="sm:col-span-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.priv} onChange={(e) => setF({ ...f, priv: e.target.checked })} /><span><Lock size={13} className="inline mr-1" aria-hidden /><b>Private</b> — only you and the assignee can see the details. Managers see a hidden "private task" in workload counts.</span></label>}
        {peer && st.peerNeedsAccept && <div className="sm:col-span-2"><Notice kind="info">This is a request: {target?.fullName} must accept before it appears on their list.</Notice></div>}
        {a.error && <div className="sm:col-span-2"><Notice kind="error">{a.error}</Notice></div>}
        <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" data-busy={a.busy}>{peer && st.peerNeedsAccept ? "Send request" : "Create task"}</button></div>
      </form>
    </div>
  );
}
