import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Department, Employee, LeaveRequest } from "@/data/model";
import { Empty, Page } from "@/ui/bits";
import { downloadCsv } from "@/ui/csv";

const COLORS = ["#117FC3", "#F79227", "#71BF44", "#0F2B4D", "#818B98"];

function Bars({ title, rows, onExport, unit = "" }: { title: string; rows: [string, number][]; onExport: () => void; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <section className="card p-5 lift" aria-label={title}>
      <div className="flex justify-between items-center mb-3"><h2 className="font-bold">{title}</h2><button className="btn btn-ghost" onClick={onExport} aria-label={`Export ${title} as CSV`}><Download size={14} aria-hidden />CSV</button></div>
      {rows.length === 0 ? <p className="muted text-sm">No data yet.</p> : <ul className="space-y-2">{rows.map(([k, v], i) => (
        <li key={k} className="grid grid-cols-[130px_1fr_auto] items-center gap-3 text-sm"><span className="truncate" title={k}>{k}</span>
          <span className="h-3 rounded-full bg-[var(--line)] overflow-hidden"><span className="bar block h-full rounded-full" style={{ width: `${(v / max) * 100}%`, background: COLORS[i % COLORS.length], animationDelay: `${i * 60}ms` }} /></span>
          <span className="tabular-nums font-semibold">{v}{unit}</span></li>))}</ul>}
    </section>
  );
}
const tally = <T,>(items: T[], key: (t: T) => string, w: (t: T) => number = () => 1) => { const m = new Map<string, number>(); items.forEach((i) => m.set(key(i), (m.get(key(i)) ?? 0) + w(i))); return [...m.entries()].sort((a, b) => b[1] - a[1]); };

export function ReportsPage() {
  const { session } = useAuth(); const s = session!;
  const [emps, setEmps] = useState<Employee[]>([]); const [deps, setDeps] = useState<Department[]>([]); const [reqs, setReqs] = useState<LeaveRequest[]>([]); const [year, setYear] = useState(new Date().getFullYear());
  useEffect(() => { svc.listEmployees().then(setEmps); svc.listDepartments().then(setDeps); svc.listLeave(s).then(setReqs); }, [s]);
  const dn = (id: string | null) => deps.find((d) => d.id === id)?.name ?? "No department";
  // visibility: only people in departments where the viewer holds reports.export
  const people = useMemo(() => emps.filter((e) => svc.canDo(s, "reports.export", { departmentId: e.departmentId ?? undefined, employeeId: e.id })), [emps, s]);
  const ids = new Set(people.map((p) => p.id));
  const leave = useMemo(() => reqs.filter((r) => ids.has(r.employeeId) && r.startDate.startsWith(String(year))), [reqs, people, year]); // eslint-disable-line react-hooks/exhaustive-deps
  const approved = leave.filter((r) => r.status === "approved");
  const decided = leave.flatMap((r) => r.decisions.map((d) => ({ d, r }))).filter((x) => x.d.outcome !== undefined);
  const avgHours = decided.length ? decided.reduce((a, x) => a + (new Date(x.d.at).getTime() - new Date(x.r.createdAt).getTime()), 0) / decided.length / 3600_000 : 0;
  const exp = (name: string, head: string[], rows: [string, number][]) => () => downloadCsv(name, head, rows);
  const byDept = tally(people, (e) => dn(e.departmentId)), byCountry = tally(people, (e) => e.country), byTz = tally(people, (e) => e.timeZone);
  const lType = tally(approved, (r) => r.typeName, (r) => r.days), lDept = tally(approved, (r) => dn(r.departmentId), (r) => r.days), lStatus = tally(leave, (r) => r.status[0].toUpperCase() + r.status.slice(1));
  const lMonth = tally(approved, (r) => r.startDate.slice(0, 7), (r) => r.days).sort((a, b) => a[0].localeCompare(b[0]));
  return (
    <Page title="Reports" subtitle="Scoped to the departments you are allowed to report on."
      actions={<div className="flex gap-2 items-end"><label><span className="label">Year</span><select className="input" value={year} onChange={(e) => setYear(+e.target.value)}>{[year - 1, year, year + 1].filter((v, i, a) => a.indexOf(v) === i).map((y) => <option key={y}>{y}</option>)}</select></label>
        <button className="btn btn-primary" onClick={() => downloadCsv(`leave-requests-${year}.csv`, ["Employee", "Department", "Type", "From", "To", "Days", "Status", "Decided by", "Decision comment"], leave.map((r) => [r.employeeName, dn(r.departmentId), r.typeName, r.startDate, r.endDate, r.days, r.status, r.decisions.at(-1)?.byName ?? "", r.decisions.at(-1)?.comment ?? ""]))}><Download size={14} aria-hidden />All leave (CSV)</button></div>}>
      {people.length === 0 ? <Empty>You don't have reporting access to any department yet.</Empty> : (
        <>
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 stagger">
            {[["People in scope", people.length, "#117FC3"], ["Leave days taken / booked", approved.reduce((a, r) => a + r.days, 0), "#71BF44"], ["Requests waiting", leave.filter((r) => r.status === "pending").length, "#F79227"], ["Avg. decision time (h)", Math.round(avgHours * 10) / 10, "#0F2B4D"]].map(([l, v, c]) => (
              <div key={l as string} className="card p-5 lift"><div className="text-3xl font-extrabold" style={{ color: c as string }}>{v as number}</div><div className="muted text-sm">{l as string}</div></div>))}
          </div>
          <div className="grid lg:grid-cols-2 gap-4 stagger">
            <Bars title="Headcount by department" rows={byDept} onExport={exp("headcount-by-department.csv", ["Department", "Employees"], byDept)} />
            <Bars title="Headcount by country" rows={byCountry} onExport={exp("headcount-by-country.csv", ["Country", "Employees"], byCountry)} />
            <Bars title="Employees by time zone" rows={byTz} onExport={exp("headcount-by-timezone.csv", ["Time zone", "Employees"], byTz)} />
            <Bars title={`Leave days by type (${year})`} unit=" d" rows={lType} onExport={exp("leave-by-type.csv", ["Leave type", "Days"], lType)} />
            <Bars title={`Leave days by department (${year})`} unit=" d" rows={lDept} onExport={exp("leave-by-department.csv", ["Department", "Days"], lDept)} />
            <Bars title={`Leave days by month (${year})`} unit=" d" rows={lMonth} onExport={exp("leave-by-month.csv", ["Month", "Days"], lMonth)} />
            <Bars title="Requests by status" rows={lStatus} onExport={exp("leave-by-status.csv", ["Status", "Requests"], lStatus)} />
          </div>
        </>)}
    </Page>
  );
}
