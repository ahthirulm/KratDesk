import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Download, Lock, LogIn, LogOut, ShieldCheck, TimerOff, XCircle } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { AuditEntry } from "@/core/audit";
import { Empty, Notice, Page } from "@/ui/bits";
import { downloadCsv } from "@/ui/csv";

type Cat = "security" | "people" | "leave" | "schedule" | "tasks" | "settings" | "data";
const CAT: Record<Cat, { label: string; cls: string }> = {
  security: { label: "Security", cls: "text-red-700 dark:text-red-300" }, people: { label: "People & org", cls: "text-brand" },
  leave: { label: "Leave", cls: "text-green-700 dark:text-good" }, tasks: { label: "Tasks", cls: "text-brand" }, schedule: { label: "Schedule & attendance", cls: "text-navy dark:text-white" }, settings: { label: "Settings", cls: "text-orange-700 dark:text-accent" }, data: { label: "Data", cls: "text-slate" },
};
export const categoryOf = (action: string): Cat => action.startsWith("auth.") ? "security" : action.startsWith("leave.") ? "leave" : /^(schedule|attendance)\./.test(action) ? "schedule" : /^tasks?\./.test(action) ? "tasks" : /^(user|department|team|org)\./.test(action) ? "people" : action.startsWith("data.") ? "data" : "settings";

const LABEL: Record<string, string> = { "auth.login": "Sign-in", "auth.login_failed": "Failed sign-in", "auth.login_blocked": "Blocked sign-in", "auth.locked": "Account locked", "auth.logout": "Sign-out", "auth.password_changed": "Password changed", "leave.submitted": "Leave requested", "leave.approved": "Leave approved", "leave.rejected": "Leave rejected", "leave.overridden": "Leave override", "leave.cancelled": "Leave cancelled", "leave.balance_adjusted": "Balance adjusted", "user.created": "Employee created" };
const label = (a: string) => LABEL[a] ?? a.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase());
const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
const humanKey = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
const humanVal = (v: unknown): string => v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? (Array.isArray(v) ? (v.length ? v.map(humanVal).join(", ") : "—") : "…") : String(v);

function Changes({ e }: { e: AuditEntry }) {
  const b = (e.before ?? {}) as Record<string, unknown>, a = (e.after ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => typeof (a[k] ?? b[k]) !== "object" && !["id", "createdAt", "updatedAt", "version", "password"].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  if (!keys.length) return <span className="muted">No field-level changes recorded.</span>;
  return <dl className="grid sm:grid-cols-[max-content_1fr] gap-x-4 gap-y-1">{keys.slice(0, 12).map((k) => <div key={k} className="contents"><dt className="font-semibold">{humanKey(k)}</dt><dd>{b[k] !== undefined && <span className="muted line-through mr-2">{humanVal(b[k])}</span>}{a[k] !== undefined && <span>{humanVal(a[k])}</span>}</dd></div>)}</dl>;
}

const RESULT: Record<string, { text: string; cls: string; icon: typeof LogIn }> = {
  success: { text: "Signed in", cls: "text-green-700 dark:text-good", icon: CheckCircle2 }, failed: { text: "Failed", cls: "text-red-700 dark:text-red-300", icon: XCircle },
  blocked: { text: "Blocked (locked)", cls: "text-red-700 dark:text-red-300", icon: Lock }, locked: { text: "Account locked", cls: "text-red-700 dark:text-red-300", icon: Lock },
  logout: { text: "Signed out", cls: "text-slate", icon: LogOut }, "idle-timeout": { text: "Idle sign-out", cls: "text-orange-700 dark:text-accent", icon: TimerOff },
};

export function AuditPage() {
  const { session } = useAuth(); const s = session!;
  const [rows, setRows] = useState<AuditEntry[]>([]); const [broken, setBroken] = useState<number | null>(null); const [tab, setTab] = useState<"activity" | "logins">("activity");
  const [q, setQ] = useState(""); const [cat, setCat] = useState<"" | Cat>(""); const [res, setRes] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { svc.listAudit(s).then((r) => { setRows([...r.entries].reverse()); setBroken(r.brokenAt); }); }, [s]);
  const inRange = (e: AuditEntry) => (!from || e.at.slice(0, 10) >= from) && (!to || e.at.slice(0, 10) <= to);
  const match = (e: AuditEntry) => !q || `${e.actorName} ${e.summary} ${e.action} ${(e.details?.email as string) ?? ""}`.toLowerCase().includes(q.toLowerCase());
  const activity = useMemo(() => rows.filter((e) => inRange(e) && match(e) && (!cat || categoryOf(e.action) === cat)), [rows, q, cat, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const logins = useMemo(() => rows.filter((e) => e.action.startsWith("auth.") && !!e.details?.result && e.action !== "auth.password_changed" && inRange(e) && match(e) && (!res || e.details?.result === res)), [rows, q, res, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const week = Date.now() - 7 * 86400_000;
  const all7 = rows.filter((e) => e.details?.result && new Date(e.at).getTime() > week);
  const tile = (n: number, l: string, c: string) => <div className="card p-4 lift"><div className="text-2xl font-bold" style={{ color: c }}>{n}</div><div className="muted text-sm">{l}</div></div>;
  const lastSeen = useMemo(() => { const m = new Map<string, AuditEntry>(); for (const e of [...rows].reverse()) if (e.action === "auth.login") m.set(e.actorId, e); return [...m.values()].sort((a, b) => b.at.localeCompare(a.at)); }, [rows]);
  return (
    <Page title="Audit & login history" subtitle="Plain-language record of who did what, and when. Entries cannot be edited from the app."
      actions={<button className="btn btn-ghost" onClick={() => tab === "activity" ? downloadCsv("audit-activity.csv", ["When", "Who", "Category", "What happened"], activity.map((e) => [fmt(e.at), e.actorName ?? e.actorId, CAT[categoryOf(e.action)].label, e.summary ?? e.action])) : downloadCsv("login-history.csv", ["When", "Person", "Email", "Result", "Browser", "OS", "Time zone"], logins.map((e) => [fmt(e.at), e.actorName ?? "", e.details?.email ?? "", RESULT[e.details?.result as string]?.text ?? "", e.details?.browser ?? "", e.details?.os ?? "", e.details?.timeZone ?? ""]))}><Download size={16} aria-hidden />Export CSV</button>}>
      {broken === null ? <Notice kind="ok"><ShieldCheck size={14} className="inline" aria-hidden /> Integrity check passed: all {rows.length} entries form an unbroken chain.</Notice> : <Notice kind="error">Integrity check FAILED: entry #{broken} or an earlier one has been altered.</Notice>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 stagger">
        {tile(all7.filter((e) => e.details?.result === "success").length, "Sign-ins (7 days)", "#117FC3")}
        {tile(all7.filter((e) => e.details?.result === "failed").length, "Failed attempts (7 days)", "#D64545")}
        {tile(all7.filter((e) => e.details?.result === "locked").length, "Lock-outs (7 days)", "#F79227")}
        {tile(new Set(all7.filter((e) => e.details?.result === "success").map((e) => e.actorId)).size, "Active people (7 days)", "#71BF44")}
      </div>
      <div role="tablist" aria-label="Audit views" className="flex gap-2">{(["activity", "logins"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`btn ${tab === t ? "btn-primary" : "btn-ghost"}`}>{t === "activity" ? "Activity log" : "Login history"}</button>)}</div>
      <div className="card p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <label className="lg:col-span-2"><span className="label">Search</span><input className="input" type="search" placeholder="Person, action, email…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {tab === "activity" ? <label><span className="label">Category</span><select className="input" value={cat} onChange={(e) => setCat(e.target.value as Cat | "")}><option value="">All</option>{(Object.keys(CAT) as Cat[]).map((c) => <option key={c} value={c}>{CAT[c].label}</option>)}</select></label>
          : <label><span className="label">Result</span><select className="input" value={res} onChange={(e) => setRes(e.target.value)}><option value="">All</option>{Object.entries(RESULT).map(([k, v]) => <option key={k} value={k}>{v.text}</option>)}</select></label>}
        <label><span className="label">From</span><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label><span className="label">To</span><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {tab === "activity" ? (activity.length === 0 ? <Empty>No matching activity.</Empty> : (
        <ol className="card divide-y divide-[var(--line)]">{activity.map((e) => { const c = categoryOf(e.action); const isOpen = open === e.seq; return (
          <li key={e.seq} className="p-4">
            <div className="flex flex-wrap items-start gap-3">
              <div className="w-44 shrink-0 text-sm"><div className="font-semibold">{new Date(e.at).toLocaleDateString(undefined, { dateStyle: "medium" })}</div><div className="muted">{new Date(e.at).toLocaleTimeString()}</div></div>
              <div className="flex-1 min-w-60"><p><b>{e.actorName ?? e.actorId}</b> — {e.summary ?? label(e.action)}</p><span className={`badge mt-1 ${CAT[c].cls}`}>{CAT[c].label}</span> <span className="muted text-xs ml-1">{label(e.action)}</span></div>
              {(e.before != null || e.after != null) && <button className="btn btn-ghost" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : e.seq)}>{isOpen ? "Hide changes" : "View changes"}</button>}
            </div>
            {isOpen && <div className="pop mt-3 rounded-xl bg-[var(--bg)] p-3 text-sm"><Changes e={e} /></div>}
          </li>); })}</ol>)) : (
        <div className="grid xl:grid-cols-[1fr_280px] gap-4 items-start">
          {logins.length === 0 ? <Empty>No matching sign-in events.</Empty> : (
            <div className="card overflow-x-auto"><table className="w-full text-sm"><caption className="sr-only">Login history</caption>
              <thead><tr className="text-left muted border-b border-[var(--line)]">{["When", "Person", "Result", "Browser · OS", "Time zone"].map((h) => <th scope="col" key={h} className="p-3">{h}</th>)}</tr></thead>
              <tbody>{logins.map((e) => { const r = RESULT[e.details?.result as string] ?? RESULT.failed; const I = r.icon; return (
                <tr key={e.seq} className="border-b border-[var(--line)] last:border-0"><td className="p-3 whitespace-nowrap">{fmt(e.at)}</td><td className="p-3"><div className="font-semibold">{e.actorId === "unknown" ? "Unknown account" : e.actorName}</div><div className="muted">{String(e.details?.email ?? "")}</div></td>
                  <td className="p-3"><span className={`badge ${r.cls}`}><I size={12} aria-hidden />{r.text}</span></td><td className="p-3">{String(e.details?.browser ?? "—")} · {String(e.details?.os ?? "—")}</td><td className="p-3">{String(e.details?.timeZone ?? "—")}</td></tr>); })}</tbody></table></div>)}
          <aside className="card p-4"><h2 className="font-bold mb-2 flex gap-2 items-center"><LogIn size={16} aria-hidden />Last sign-in per person</h2>{lastSeen.length === 0 ? <p className="muted text-sm">No sign-ins yet.</p> : <ul className="space-y-2 text-sm">{lastSeen.map((e) => <li key={e.actorId}><div className="font-semibold">{e.actorName}</div><div className="muted">{fmt(e.at)}</div></li>)}</ul>}</aside>
        </div>)}
    </Page>
  );
}
