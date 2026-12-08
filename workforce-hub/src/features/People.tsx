import { useEffect, useState } from "react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Department, Employee, Team } from "@/data/model";
import { COUNTRIES, Empty, Field, Notice, Page, TIME_ZONES, useAction } from "@/ui/bits";

export function Departments() {
  const { session } = useAuth(); const s = session!; const can = svc.allowed(s, "departments.manage");
  const [deps, setDeps] = useState<Department[]>([]); const [teams, setTeams] = useState<Team[]>([]);
  const [name, setName] = useState(""); const [tz, setTz] = useState(s.employee.timeZone); const a = useAction();
  const [team, setTeam] = useState<Record<string, string>>({});
  const load = async () => { setDeps(await svc.listDepartments()); setTeams(await svc.listTeams()); };
  useEffect(() => { void load(); }, []);
  return (
    <Page title="Departments" subtitle="Each department operates independently by default; managers are scoped to their department.">
      {can && (
        <form className="card p-5 grid md:grid-cols-[1fr_1fr_auto] gap-3 items-end" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await svc.createDepartment(s, name, tz); setName(""); await load(); }); }}>
          <Field label="New department"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Customer Support" /></Field>
          <Field label="Reference time zone"><select className="input" value={tz} onChange={(e) => setTz(e.target.value)}>{TIME_ZONES.map((z) => <option key={z}>{z}</option>)}</select></Field>
          <button className="btn btn-primary" data-busy={a.busy} disabled={a.busy}>Add</button>
          {a.error && <div className="md:col-span-3"><Notice kind="error">{a.error}</Notice></div>}
        </form>
      )}
      {deps.length === 0 ? <Empty>No departments yet.</Empty> : (
        <ul className="grid lg:grid-cols-2 gap-4">
          {deps.map((d) => (
            <li key={d.id} className={`card p-5 space-y-3 ${d.archived ? "opacity-60" : ""}`}>
              <div className="flex justify-between gap-2"><div><h2 className="font-bold text-lg">{d.name}</h2><p className="muted text-sm">Reference time: {d.referenceTz}</p></div>
                {d.archived && <span className="badge text-slate h-fit">Archived</span>}</div>
              <ul className="flex flex-wrap gap-2">{teams.filter((t) => t.departmentId === d.id).map((t) => <li key={t.id} className="badge text-brand">{t.name}{t.region ? ` · ${t.region}` : ""}</li>)}</ul>
              {can && !d.archived && (
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await svc.createTeam(s, d.id, team[d.id] ?? ""); setTeam({ ...team, [d.id]: "" }); await load(); }); }}>
                  <input className="input" aria-label={`New team in ${d.name}`} placeholder="Add team (e.g. APAC Support)" value={team[d.id] ?? ""} onChange={(e) => setTeam({ ...team, [d.id]: e.target.value })} /><button className="btn btn-ghost">Add team</button>
                </form>
              )}
              {can && <button className="btn btn-ghost" onClick={() => a.run(async () => { await svc.setDepartmentArchived(s, d.id, !d.archived); await load(); })}>{d.archived ? "Restore" : "Archive"}</button>}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

export function Employees() {
  const { session } = useAuth(); const s = session!; const can = svc.allowed(s, "users.manage");
  const [emps, setEmps] = useState<Employee[]>([]); const [deps, setDeps] = useState<Department[]>([]); const [q, setQ] = useState(""); const [open, setOpen] = useState(false); const a = useAction();
  const blank = { fullName: "", email: "", jobTitle: "", departmentId: "", country: COUNTRIES[0], timeZone: s.employee.timeZone, employmentType: "full-time" as const, weeklyHours: 40, startDate: new Date().toISOString().slice(0, 10), roleId: "employee", initialPassword: "" };
  const [f, setF] = useState(blank);
  const load = async () => { setEmps(await svc.listEmployees()); setDeps(await svc.listDepartments()); };
  useEffect(() => { void load(); }, []);
  const depName = (id: string | null) => deps.find((d) => d.id === id)?.name ?? "—";
  const shown = emps.filter((e) => `${e.fullName} ${e.email} ${e.employeeNo}`.toLowerCase().includes(q.toLowerCase()));
  const roles = [...s.roles.values()].filter((r) => r.permissions.every((p) => svc.allowed(s, p)));
  return (
    <Page title="Employees" subtitle={`${emps.length} people`} actions={can && <button className="btn btn-primary" onClick={() => setOpen(!open)}>{open ? "Close" : "Add employee"}</button>}>
      {open && can && (
        <form className="card p-5 grid md:grid-cols-3 gap-3" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await svc.createEmployee(s, { ...f, departmentId: f.departmentId || null, teamIds: [], managerId: null }); setF(blank); setOpen(false); await load(); }); }}>
          <Field label="Full name"><input className="input" required value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="Work email"><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Job title"><input className="input" value={f.jobTitle} onChange={(e) => setF({ ...f, jobTitle: e.target.value })} /></Field>
          <Field label="Department"><select className="input" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}><option value="">None</option>{deps.filter((d) => !d.archived).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          <Field label="Country"><select className="input" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Time zone (IANA)"><select className="input" value={f.timeZone} onChange={(e) => setF({ ...f, timeZone: e.target.value })}>{TIME_ZONES.map((z) => <option key={z}>{z}</option>)}</select></Field>
          <Field label="Employment type"><select className="input" value={f.employmentType} onChange={(e) => setF({ ...f, employmentType: e.target.value as typeof f.employmentType })}><option>full-time</option><option>part-time</option><option>contract</option></select></Field>
          <Field label="Weekly hours"><input className="input" type="number" min={0} max={80} value={f.weeklyHours} onChange={(e) => setF({ ...f, weeklyHours: +e.target.value })} /></Field>
          <Field label="Start date"><input className="input" type="date" required value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
          <Field label="Role"><select className="input" value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="Initial password" hint="12+ characters. Share securely."><input className="input" type="password" autoComplete="new-password" required minLength={12} value={f.initialPassword} onChange={(e) => setF({ ...f, initialPassword: e.target.value })} /></Field>
          <div className="flex items-end"><button className="btn btn-accent" disabled={a.busy}>Create employee</button></div>
          {a.error && <div className="md:col-span-3"><Notice kind="error">{a.error}</Notice></div>}
        </form>
      )}
      <input className="input max-w-sm" type="search" aria-label="Search employees" placeholder="Search name, email, ID…" value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length === 0 ? <Empty>No matching employees.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm"><caption className="sr-only">Employees</caption>
            <thead><tr className="text-left muted border-b border-[var(--line)]">{["ID", "Name", "Department", "Country", "Time zone", "Status", ""].map((h) => <th key={h} scope="col" className="p-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{shown.map((e) => (
              <tr key={e.id} className="border-b border-[var(--line)] last:border-0">
                <td className="p-3 tabular-nums">{e.employeeNo}</td><td className="p-3"><div className="font-semibold">{e.fullName}</div><div className="muted">{e.email}</div></td>
                <td className="p-3">{depName(e.departmentId)}</td><td className="p-3">{e.country}</td><td className="p-3">{e.timeZone}</td>
                <td className="p-3"><span className={`badge ${e.status === "active" ? "text-green-700 dark:text-good" : "text-slate"}`}>{e.status === "active" ? "● Active" : "○ Inactive"}</span></td>
                <td className="p-3 text-right">{can && e.id !== s.employee.id && <button className="btn btn-ghost" onClick={() => a.run(async () => { await svc.setEmployeeStatus(s, e.id, e.status === "active" ? "inactive" : "active"); await load(); })}>{e.status === "active" ? "Deactivate" : "Activate"}</button>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
