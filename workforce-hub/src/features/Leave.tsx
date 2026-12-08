import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, ShieldCheck, Undo2 } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Employee, LeaveRequest, LeaveType } from "@/data/model";
import { countLeaveDays, TIER_LABEL, type Approver } from "@/core/leave";
import { Empty, Field, fmtRange, Notice, Page, StatusBadge, useAction } from "@/ui/bits";

export function LeavePage() {
  const { session } = useAuth(); const s = session!; const year = new Date().getFullYear();
  const [types, setTypes] = useState<LeaveType[]>([]); const [bal, setBal] = useState<svc.Balance[]>([]); const [reqs, setReqs] = useState<LeaveRequest[]>([]); const [route, setRoute] = useState<Approver[]>([]);
  const [f, setF] = useState({ typeId: "annual", startDate: "", endDate: "", halfDay: false, reason: "" }); const a = useAction(); const c = useAction();
  const load = useCallback(async () => { setTypes(await svc.getLeaveTypes()); setBal(await svc.getBalances(s.employee.id, year)); setReqs((await svc.listLeave(s)).filter((r) => r.employeeId === s.employee.id)); setRoute(await svc.previewRouting(s)); }, [s, year]);
  useEffect(() => { void load(); }, [load]);
  const type = types.find((t) => t.id === f.typeId);
  const days = useMemo(() => { try { return f.startDate && f.endDate ? countLeaveDays(f.startDate, f.endDate, f.halfDay) : null; } catch { return null; } }, [f]);
  const first = route[0]?.tier === "hr-admin" ? route.filter((r) => r.tier === "hr-admin") : route.filter((r) => r.tier !== "hr-admin");
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Page title="Leave & PTO" subtitle={`Balances for ${year}. Requests go to the right approver automatically.`}>
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4 stagger">
        {bal.map((b) => {
          const pct = b.entitlement ? Math.min(100, Math.round(((b.used + b.pending) / (b.entitlement + b.adjustments)) * 100)) : 0;
          return (
            <div key={b.typeId} className="card p-5 lift">
              <div className="flex justify-between items-start"><h2 className="font-bold">{b.typeName}</h2><span className="size-3 rounded-full" style={{ background: b.color }} aria-hidden /></div>
              <div className="text-3xl font-extrabold mt-2">{b.available === null ? "∞" : b.available}<span className="text-sm font-medium muted"> {b.available === null ? "no limit" : "days available"}</span></div>
              {b.entitlement !== null && <div className="h-2 rounded-full bg-[var(--line)] mt-3 overflow-hidden" role="img" aria-label={`${pct}% used or reserved`}><div className="bar h-full rounded-full" style={{ width: `${pct}%`, background: b.color }} /></div>}
              <dl className="grid grid-cols-4 gap-1 text-xs mt-3 muted"><div><dt>Entitled</dt><dd className="font-semibold text-[var(--ink)]">{b.entitlement ?? "—"}</dd></div><div><dt>Adjust</dt><dd className="font-semibold text-[var(--ink)]">{b.adjustments > 0 ? "+" : ""}{b.adjustments}</dd></div><div><dt>Taken</dt><dd className="font-semibold text-[var(--ink)]">{b.used}</dd></div><div><dt>Pending</dt><dd className="font-semibold text-[var(--ink)]">{b.pending}</dd></div></dl>
            </div>
          );
        })}
      </div>

      <form className="card p-5 grid md:grid-cols-4 gap-3 items-end" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await svc.submitLeave(s, f); setF({ ...f, startDate: "", endDate: "", reason: "", halfDay: false }); await load(); }, "Leave request submitted"); }}>
        <h2 className="font-bold text-lg md:col-span-4">Request leave</h2>
        <Field label="Leave type"><select className="input" value={f.typeId} onChange={(e) => setF({ ...f, typeId: e.target.value })}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <Field label="From"><input className="input" type="date" required min={today} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value, endDate: f.endDate < e.target.value ? e.target.value : f.endDate })} /></Field>
        <Field label="To"><input className="input" type="date" required min={f.startDate || today} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
        <label className="flex items-center gap-2 pb-2"><input type="checkbox" checked={f.halfDay} onChange={(e) => setF({ ...f, halfDay: e.target.checked, endDate: e.target.checked ? f.startDate : f.endDate })} />Half day</label>
        <div className="md:col-span-4"><Field label={type?.restricted ? "Reason (visible only to you and HR)" : "Reason (optional)"}><textarea className="input" rows={2} maxLength={500} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field></div>
        <div className="md:col-span-4 flex flex-wrap items-center gap-3">
          <div className="text-sm" aria-live="polite">{days !== null && <span className="badge text-brand pop">{days} working day{days === 1 ? "" : "s"}</span>}</div>
          <div className="text-sm muted flex items-center gap-2 flex-wrap"><ArrowRight size={14} aria-hidden />Goes to: {first.length ? first.map((p) => <span key={p.id} className="badge text-navy dark:text-white">{p.name} · {TIER_LABEL[p.tier]}</span>) : <span className="text-red-700 dark:text-red-300">no eligible approver — ask an administrator</span>}{type?.requiresHrApproval && <span className="badge text-accent"><ShieldCheck size={12} aria-hidden />then HR confirmation</span>}</div>
          <button className="btn btn-accent ml-auto" data-busy={a.busy} disabled={a.busy || !days}>Submit request</button>
        </div>
        {a.error && <div className="md:col-span-4"><Notice kind="error">{a.error}</Notice></div>}
      </form>

      <section aria-labelledby="mine"><h2 id="mine" className="font-bold text-lg mb-3">My requests</h2>
        {reqs.length === 0 ? <Empty>No leave requests yet.</Empty> : (
          <div className="card divide-y divide-[var(--line)] stagger">
            {reqs.map((r) => (
              <div key={r.id} className="p-4 flex flex-wrap gap-3 items-center justify-between">
                <div><div className="font-semibold">{r.typeName} · {r.days} day{r.days === 1 ? "" : "s"}</div><div className="muted text-sm">{fmtRange(r.startDate, r.endDate)}</div>
                  {r.status === "pending" && <div className="text-xs muted mt-1">{r.stage === "hr" ? "Waiting for HR confirmation" : "Waiting for your manager / approver"}</div>}
                  {r.decisions.map((d, i) => <div key={i} className="text-xs muted mt-1">{d.byName} {d.outcome} ({d.stage}){d.comment && ` — “${d.comment}”`}</div>)}</div>
                <div className="flex items-center gap-2"><StatusBadge status={r.status} />
                  {(r.status === "pending" || (r.status === "approved" && r.endDate >= today)) && <button className="btn btn-ghost" data-busy={c.busy} onClick={() => c.run(async () => { await svc.cancelLeave(s, r.id); await load(); }, "Request cancelled")}><Undo2 size={14} aria-hidden />Cancel</button>}</div>
              </div>))}
          </div>)}
        {c.error && <Notice kind="error">{c.error}</Notice>}
      </section>
      {svc.allowed(s, "leave.balance.manage") && <HrPanel />}
    </Page>
  );
}

function HrPanel() {
  const { session } = useAuth(); const s = session!; const a = useAction();
  const [emps, setEmps] = useState<Employee[]>([]); const [types, setTypes] = useState<LeaveType[]>([]);
  const [f, setF] = useState({ employeeId: "", typeId: "annual", days: 1, note: "" });
  useEffect(() => { svc.listEmployees().then((e) => { setEmps(e); setF((x) => ({ ...x, employeeId: e[0]?.id ?? "" })); }); svc.getLeaveTypes().then(setTypes); }, []);
  return (
    <form className="card p-5 grid md:grid-cols-4 gap-3 items-end" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await svc.adjustBalance(s, f.employeeId, f.typeId, f.days, f.note); setF({ ...f, note: "" }); }, "Balance adjusted and recorded in the ledger"); }}>
      <h2 className="font-bold text-lg md:col-span-4">HR: adjust a leave balance</h2>
      <Field label="Employee"><select className="input" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>{emps.map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}</select></Field>
      <Field label="Leave type"><select className="input" value={f.typeId} onChange={(e) => setF({ ...f, typeId: e.target.value })}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
      <Field label="Days (+ add / − remove)"><input className="input" type="number" step="0.5" value={f.days} onChange={(e) => setF({ ...f, days: +e.target.value })} /></Field>
      <Field label="Reason (required)"><input className="input" required minLength={5} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Carryover from 2025" /></Field>
      <div className="md:col-span-4 flex items-center gap-3"><button className="btn btn-primary" data-busy={a.busy}>Record adjustment</button><span className="muted text-xs">Adjustments are append-only and appear in the audit log.</span>{a.error && <Notice kind="error">{a.error}</Notice>}</div>
    </form>
  );
}
