import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarOff, Clock4, Coffee, Moon, PlayCircle, Radio, UserCheck } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { LiveState } from "@/core/schedule";
import { formatInZone } from "@/core/time";
import { Avatar } from "@/ui/clock";
import { Empty, Page } from "@/ui/bits";

const LANES: { state: LiveState[]; title: string; hint: string; color: string; icon: typeof Radio }[] = [
  { state: ["working"], title: "Online & working", hint: "Clocked in", color: "#71BF44", icon: UserCheck },
  { state: ["break"], title: "On break", hint: "Clocked in, on a break", color: "#F79227", icon: Coffee },
  { state: ["late", "starting"], title: "Should be working", hint: "On shift, not clocked in", color: "#D64545", icon: AlertTriangle },
  { state: ["upcoming"], title: "Starting soon", hint: "Shift begins within 8 hours", color: "#117FC3", icon: PlayCircle },
  { state: ["leave"], title: "On leave", hint: "Approved leave today", color: "#818B98", icon: CalendarOff },
  { state: ["off"], title: "Off shift", hint: "Nothing scheduled right now", color: "#0F2B4D", icon: Moon },
];
const t12 = (t: string, h24: boolean) => { const [h, m] = t.split(":").map(Number); return h24 ? t : `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };

export function LiveBoardPage() {
  const { session, org } = useAuth(); const s = session!; const h24 = org?.timeFormat === "24h";
  const [rows, setRows] = useState<svc.LivePerson[] | null>(null); const [stamp, setStamp] = useState(new Date()); const [team, setTeam] = useState(""); const [q, setQ] = useState("");
  const load = useCallback(async () => { setRows(await svc.liveBoard(s)); setStamp(new Date()); }, [s]);
  useEffect(() => { void load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, [load]);
  const teams = useMemo(() => [...new Set((rows ?? []).map((r) => r.team))].sort(), [rows]);
  const shown = (rows ?? []).filter((r) => (!team || r.team === team) && (!q || r.employee.fullName.toLowerCase().includes(q.toLowerCase())));
  if (!rows) return null;
  return (
    <Page title="Live board" subtitle="Who is online, on shift, on break or on leave — right now, in one view."
      actions={<div className="flex gap-2 items-end flex-wrap"><select className="input !w-auto" aria-label="Filter by team" value={team} onChange={(e) => setTeam(e.target.value)}><option value="">All teams</option>{teams.map((t) => <option key={t}>{t}</option>)}</select><input className="input !w-44" type="search" aria-label="Search people" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-xs muted flex items-center gap-1.5 pb-2"><span className="size-2 rounded-full bg-good pulse" aria-hidden />Updated {stamp.toLocaleTimeString()} · refreshes every 30s</span></div>}>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 stagger">
        {LANES.map((l) => { const n = shown.filter((r) => l.state.includes(r.result.state)).length; const I = l.icon; return (
          <div key={l.title} className="card p-4 lift border-t-4" style={{ borderTopColor: l.color }}><div className="flex items-center gap-2 muted text-xs font-semibold"><I size={14} aria-hidden />{l.title}</div><div className="text-3xl font-extrabold mt-1" style={{ color: l.color }}>{n}</div></div>); })}
      </div>
      {shown.length === 0 ? <Empty>No people in your scope yet.</Empty> : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
          {LANES.map((l) => { const people = shown.filter((r) => l.state.includes(r.result.state)); const I = l.icon; return (
            <section key={l.title} aria-label={l.title} className="card overflow-hidden">
              <header className="px-4 py-3 flex items-center gap-2 border-b border-[var(--line)]" style={{ background: `color-mix(in srgb, ${l.color} 12%, var(--card))` }}><I size={16} style={{ color: l.color }} aria-hidden /><h2 className="font-bold">{l.title}</h2><span className="badge ml-auto" style={{ color: l.color }}>{people.length}</span></header>
              {people.length === 0 ? <p className="p-4 text-sm muted">{l.hint}: nobody.</p> : (
                <ul className="divide-y divide-[var(--line)] lane-enter">{people.map((r) => { const sh = r.result.shift ?? r.result.nextShift; return (
                  <li key={r.employee.id} className="p-3 flex gap-3 items-start">
                    <Avatar id={r.employee.id} name={r.employee.fullName} />
                    <div className="min-w-0 flex-1"><div className="font-semibold truncate">{r.employee.fullName}</div><div className="text-xs muted truncate">{r.team} · local {formatInZone(stamp, r.employee.timeZone, { hour: "numeric", minute: "2-digit" })}</div>
                      <div className="text-xs mt-1 flex flex-wrap gap-1.5 items-center">
                        {sh && <span className="badge" style={{ color: l.color }}><Clock4 size={11} aria-hidden />{r.result.shift ? "Now" : "Next"}: {t12(sh.start, h24)}–{t12(sh.end, h24)} {sh.label}</span>}
                        {r.since && <span className="muted">since {new Date(r.since).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}
                        {r.result.flags.map((f) => <span key={f} className="badge text-red-700 dark:text-red-300"><AlertTriangle size={11} aria-hidden />{f}</span>)}</div></div>
                  </li>); })}</ul>)}
            </section>); })}
        </div>)}
    </Page>
  );
}
