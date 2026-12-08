import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Clock, Globe2, Users } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Department, Employee } from "@/data/model";
import { formatInZone } from "@/core/time";
import { ClockWidget } from "@/ui/clock";
import { Empty, Page, StatusBadge, fmtRange, useCountUp } from "@/ui/bits";
import type { LeaveRequest } from "@/data/model";

function Stat({ icon: I, label, value, color }: { icon: typeof Users; label: string; value: number; color: string }) {
  const v = useCountUp(value);
  return <div className="card p-5 flex items-center gap-4 lift"><span className="size-12 rounded-xl grid place-items-center text-white" style={{ background: color }}><I aria-hidden /></span><div><div className="text-2xl font-bold tabular-nums">{v}</div><div className="muted text-sm">{label}</div></div></div>;
}

export function Dashboard() {
  const { session } = useAuth(); const s = session!;
  const [emps, setEmps] = useState<Employee[]>([]); const [deps, setDeps] = useState<Department[]>([]); const [now, setNow] = useState(new Date()); const [mine, setMine] = useState<LeaveRequest[]>([]); const [waiting, setWaiting] = useState(0); const [tasks, setTasks] = useState<{ title: string; due: string | null; prio: string; color: string; late: boolean }[]>([]);
  useEffect(() => { svc.listEmployees().then(setEmps); svc.listDepartments().then(setDeps); svc.listLeave(s).then((r) => setMine(r.filter((x) => x.employeeId === s.employee.id).slice(0, 4))); svc.listApprovalQueue(s).then((q) => setWaiting(q.length)); void (async () => { const st = await svc.getTaskSettings(); const tv = await svc.listTasks(s); const today = new Date().toISOString().slice(0, 10); setTasks(tv.flatMap((v) => "task" in v && v.task.assigneeId === s.employee.id && !v.task.requested && st.statuses.find((x) => x.id === v.task.statusId)?.category !== "done" ? [{ title: v.task.title, due: v.task.dueDate, prio: st.priorities.find((p) => p.id === v.task.priorityId)?.name ?? "", color: st.priorities.find((p) => p.id === v.task.priorityId)?.color ?? "#818B98", late: !!v.task.dueDate && v.task.dueDate < today }] : []).slice(0, 5)); })(); const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const active = emps.filter((e) => e.status === "active");
  const zones = [...new Map(active.map((e) => [e.timeZone, e])).keys()].sort();
  const canSeeAll = svc.allowed(s, "users.view");
  return (
    <Page title={`Welcome, ${s.employee.fullName.split(" ")[0]}`} subtitle="One Workforce. Every Time Zone.">
      {canSeeAll && (
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 stagger">
          <Stat icon={Users} label="Active employees" value={active.length} color="#117FC3" />
          <Stat icon={Building2} label="Departments" value={deps.filter((d) => !d.archived).length} color="#0F2B4D" />
          <Stat icon={Globe2} label="Countries" value={new Set(active.map((e) => e.country)).size} color="#71BF44" />
          <Stat icon={Clock} label="Time zones" value={zones.length} color="#F79227" />
        </div>
      )}
      <section aria-labelledby="tc"><h2 id="tc" className="sr-only">Time clock</h2><ClockWidget /></section>
      {waiting > 0 && <Link to="/approvals" className="card p-4 flex items-center justify-between lift border-l-4 border-l-accent"><span className="font-semibold">{waiting} leave request{waiting === 1 ? " is" : "s are"} waiting for your decision</span><span className="btn btn-accent">Review</span></Link>}
      <section className="card p-5" aria-labelledby="tk"><div className="flex justify-between items-center mb-3"><h2 id="tk" className="font-bold">My top tasks</h2><Link className="text-brand underline text-sm" to="/tasks">All tasks</Link></div>
        {tasks.length === 0 ? <p className="muted text-sm">No open tasks.</p> : <ul className="divide-y divide-[var(--line)]">{tasks.map((t, i) => <li key={i} className="py-2 flex items-center gap-3"><span className="badge" style={{ color: t.color }}>{t.prio}</span><span className="flex-1 truncate">{t.title}</span><span className={`text-xs font-semibold ${t.late ? "text-red-700 dark:text-red-300" : "muted"}`}>{t.late ? "Overdue · " : ""}{t.due ?? "No deadline"}</span></li>)}</ul>}</section>
      <section className="card p-5" aria-labelledby="mine"><h2 id="mine" className="font-bold mb-3">My recent leave</h2>
        {mine.length === 0 ? <p className="muted text-sm">No leave requests yet. <Link className="text-brand underline" to="/leave">Request leave</Link></p> : <ul className="divide-y divide-[var(--line)]">{mine.map((r) => <li key={r.id} className="py-2 flex justify-between gap-2"><span>{r.typeName} · {fmtRange(r.startDate, r.endDate)}</span><StatusBadge status={r.status} /></li>)}</ul>}</section>
      <section className="card p-5" aria-labelledby="clock">
        <h2 id="clock" className="font-bold mb-3 flex items-center gap-2"><Globe2 size={18} aria-hidden />World clock</h2>
        {zones.length === 0 ? <Empty>No employees yet. <Link className="text-brand underline" to="/employees">Add your first employee</Link> to see their local times here.</Empty> : (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[s.employee.timeZone, ...zones.filter((z) => z !== s.employee.timeZone)].map((z) => (
              <li key={z} className="rounded-xl border border-[var(--line)] p-3 flex justify-between"><span className="font-medium">{z.replace("_", " ")}{z === s.employee.timeZone && <span className="badge text-brand ml-2">you</span>}</span><time className="tabular-nums">{formatInZone(now, z, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</time></li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted text-sm">Scheduling, attendance and holidays arrive in later phases. See <code>docs/02-product-plan.md</code>.</p>
    </Page>
  );
}
