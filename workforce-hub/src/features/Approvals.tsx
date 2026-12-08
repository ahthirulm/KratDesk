import { useCallback, useEffect, useState } from "react";
import { Check, ShieldAlert, X } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { LeaveRequest } from "@/data/model";
import { Empty, fmtRange, Notice, Page, StatusBadge, useAction } from "@/ui/bits";

export function ApprovalsPage() {
  const { session } = useAuth(); const s = session!; const a = useAction();
  const [queue, setQueue] = useState<{ request: LeaveRequest; mode: "approver" | "override" }[]>([]); const [hist, setHist] = useState<LeaveRequest[]>([]); const [note, setNote] = useState<Record<string, string>>({});
  const load = useCallback(async () => { setQueue(await svc.listApprovalQueue(s)); setHist((await svc.listLeave(s)).filter((r) => r.status !== "pending" && r.employeeId !== s.employee.id)); }, [s]);
  useEffect(() => { void load(); }, [load]);
  const act = (r: LeaveRequest, o: "approved" | "rejected") => a.run(async () => { await svc.decideLeave(s, r.id, o, note[r.id] ?? ""); await load(); }, o === "approved" ? `Approved ${r.employeeName}'s request` : `Rejected ${r.employeeName}'s request`);
  return (
    <Page title="Approvals" subtitle="Requests routed to you by your role and scope. Anything outside your scope never appears here.">
      {a.error && <Notice kind="error">{a.error}</Notice>}
      {queue.length === 0 ? <Empty>You're all caught up — nothing is waiting for your decision.</Empty> : (
        <div className="grid lg:grid-cols-2 gap-4 stagger">
          {queue.map(({ request: r, mode }) => (
            <article key={r.id} className="card p-5 space-y-3 lift">
              <div className="flex justify-between gap-2"><div><h2 className="font-bold text-lg">{r.employeeName}</h2><p className="muted text-sm">{r.typeName} · {r.days} day{r.days === 1 ? "" : "s"} · {fmtRange(r.startDate, r.endDate)}</p></div><span className="badge text-brand h-fit">{r.stage === "hr" ? "HR stage" : "Stage 1"}</span></div>
              {r.reason && <p className="text-sm rounded-lg bg-[var(--bg)] p-3">“{r.reason}”</p>}
              {r.decisions.map((d, i) => <p key={i} className="text-xs muted">{d.byName} {d.outcome} at the {d.stage} stage{d.comment && `: “${d.comment}”`}</p>)}
              {mode === "override" && <Notice kind="info"><ShieldAlert size={14} className="inline" aria-hidden /> You are not in the normal approval chain for this request. Deciding is an <b>override</b> and needs a written justification; it is recorded in the audit log.</Notice>}
              <label className="block"><span className="label">{mode === "override" ? "Justification (required)" : "Comment (required when rejecting)"}</span><input className="input" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} /></label>
              <div className="flex gap-2"><button className="btn btn-primary" data-busy={a.busy} onClick={() => act(r, "approved")}><Check size={16} aria-hidden />{mode === "override" ? "Override & approve" : "Approve"}</button><button className="btn btn-ghost" onClick={() => act(r, "rejected")}><X size={16} aria-hidden />Reject</button></div>
            </article>))}
        </div>)}
      <section aria-labelledby="hist"><h2 id="hist" className="font-bold text-lg mb-3">Recent decisions</h2>
        {hist.length === 0 ? <Empty>No decisions yet.</Empty> : <div className="card divide-y divide-[var(--line)]">{hist.slice(0, 15).map((r) => <div key={r.id} className="p-4 flex flex-wrap justify-between gap-2"><div><div className="font-semibold">{r.employeeName} · {r.typeName}</div><div className="muted text-sm">{fmtRange(r.startDate, r.endDate)} · decided by {r.decisions.at(-1)?.byName ?? "—"}</div></div><StatusBadge status={r.status} /></div>)}</div>}
      </section>
    </Page>
  );
}
