import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Copy, Plus, Send, Trash2 } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Employee, Shift, ShiftColor, ShiftTemplate, Team } from "@/data/model";
import { spanOf, weeklyHours } from "@/core/schedule";
import { Avatar, ClockWidget } from "@/ui/clock";
import { Field, Notice, Page, useAction, useEscape } from "@/ui/bits";
import { toast } from "@/ui/toast";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(Date.parse(s + "T00:00:00Z") + n * 86400_000));
const weekStartOf = (d: string, first: number) => { const w = new Date(d + "T00:00:00Z").getUTCDay(); return addDays(d, -((w - first + 7) % 7)); };
const hm = (t: string, h24: boolean) => { const [h, m] = t.split(":").map(Number); if (h24) return t; const p = h < 12 ? "AM" : "PM"; return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${p}`; };
const COLORS: ShiftColor[] = ["blue", "green", "orange", "navy", "gray"];
type Cell = { emp: Employee | null; team: Team | null; date: string };

export function SchedulePage() {
  const { session, org } = useAuth(); const s = session!; const first = org?.firstDayOfWeek ?? 1; const h24 = org?.timeFormat === "24h";
  const [week, setWeek] = useState(() => weekStartOf(iso(new Date()), first));
  const [data, setData] = useState<svc.ScheduleData | null>(null); const [tpls, setTpls] = useState<ShiftTemplate[]>([]);
  const [edit, setEdit] = useState<{ shift?: Shift; cell: Cell } | null>(null); const [teamF, setTeamF] = useState(""); const [q, setQ] = useState(""); const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [over, setOver] = useState(""); const [showConf, setShowConf] = useState(false); const a = useAction();
  const load = useCallback(async () => { setData(await svc.loadSchedule(s, week)); setTpls(await svc.getShiftTemplates()); }, [s, week]);
  useEffect(() => { void load(); }, [load]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  if (!data) return null;
  const inWeek = data.shifts.filter((x) => x.date >= week && x.date <= days[6]);
  const nameOf = (id: string | null) => data.people.find((p) => p.id === id)?.fullName ?? "Open shift";
  const groups = [...data.teams.filter((t) => !t.archived && (!teamF || t.id === teamF)).map((t) => ({ team: t as Team | null, id: t.id, name: t.name })), ...(teamF ? [] : [{ team: null, id: "none", name: "No team" }])]
    .map((g) => ({ ...g, people: data.people.filter((p) => (g.team ? p.teamIds[0] === g.team.id : !p.teamIds[0] || !data.teams.some((t) => t.id === p.teamIds[0])) && (!q || p.fullName.toLowerCase().includes(q.toLowerCase()))) }))
    .filter((g) => g.people.length > 0 || inWeek.some((x) => !x.employeeId && x.teamId === g.id));
  const confIds = Object.keys(data.conflicts).filter((id) => inWeek.some((x) => x.id === id));
  const drafts = inWeek.filter((x) => x.status === "draft").length;
  const dayStat = (d: string) => { const xs = inWeek.filter((x) => x.date === d && x.employeeId); return { n: new Set(xs.map((x) => x.employeeId)).size, h: Math.round(xs.reduce((t, x) => t + spanOf(x).hours, 0)) }; };
  const range = `${new Date(week + "T00:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric" })} – ${new Date(days[6] + "T00:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`;
  const today = iso(new Date());
  const drop = (c: Cell, e: React.DragEvent) => { e.preventDefault(); setOver(""); const id = e.dataTransfer.getData("text/shift"); if (id) void a.run(async () => { await svc.moveShift(s, id, c.emp?.id ?? null, c.date, c.team?.id ?? null); await load(); }, "Shift moved"); };
  const card = (x: Shift) => {
    const cf = data.conflicts[x.id];
    return (
      <button key={x.id} type="button" draggable={data.canEdit} onDragStart={(e) => e.dataTransfer.setData("text/shift", x.id)} onClick={() => data.canEdit && setEdit({ shift: x, cell: { emp: data.people.find((p) => p.id === x.employeeId) ?? null, team: data.teams.find((t) => t.id === x.teamId) ?? null, date: x.date } })}
        className={`sh sh-${x.color} ${x.status === "draft" ? "sh-draft" : ""} w-full text-left px-2.5 py-2 text-xs relative cursor-${data.canEdit ? "grab" : "default"}`} aria-label={`${x.label} ${hm(x.start, h24)} to ${hm(x.end, h24)}${x.status === "draft" ? ", draft" : ""}${cf ? ", conflict: " + cf.map((c) => c.message).join("; ") : ""}`}>
        <div className="font-semibold whitespace-nowrap">{hm(x.start, h24)} - {hm(x.end, h24)}</div><div className="opacity-80">{x.label}</div>
        {x.status === "draft" && <span className="absolute bottom-1 right-1.5 text-[10px] font-bold uppercase opacity-70">Draft</span>}
        {cf && <span className="absolute top-1.5 right-1.5 text-red-600" title={cf.map((c) => c.message).join("\n")}><AlertTriangle size={14} aria-hidden /></span>}
      </button>
    );
  };
  const slot = (k: string, c: Cell, children?: React.ReactNode) => {
    const key = `${c.emp?.id ?? "open" + c.team?.id}|${c.date}`;
    return (
      <div key={k} className={`cell border-l border-[var(--line)] p-1.5 min-h-[76px] space-y-1.5 relative ${over === key ? "drop" : ""} ${c.date === today ? "bg-brand/5" : ""}`} onDragOver={(e) => { if (data.canEdit) { e.preventDefault(); setOver(key); } }} onDragLeave={() => setOver("")} onDrop={(e) => drop(c, e)}>
        {children}
        {data.canEdit && <button type="button" className="add absolute bottom-1 right-1 size-6 rounded-md bg-brand text-white grid place-items-center" aria-label={`Add shift for ${c.emp?.fullName ?? "open shift"} on ${c.date}`} onClick={() => setEdit({ cell: c })}><Plus size={14} aria-hidden /></button>}
      </div>
    );
  };
  const cols = "grid grid-cols-[230px_repeat(7,minmax(150px,1fr))]";
  return (
    <Page title="Schedule" subtitle={data.canEdit ? "Click a cell to add a shift, drag a card to move it. Times are in each person's local time zone. Drafts are invisible to employees until you publish." : "Your published shifts and approved leave."} 
      actions={<ClockWidget compact />}>
      <div className="card p-3 flex flex-wrap items-center gap-2">
        <button className="btn btn-ghost" onClick={() => setWeek(weekStartOf(today, first))}>Today</button>
        <button className="btn btn-ghost !px-2" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft size={18} /></button>
        <button className="btn btn-ghost !px-2" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={18} /></button>
        <h2 className="font-bold text-lg px-1" aria-live="polite">{range}</h2>
        {confIds.length > 0 && <button className="btn btn-ghost !text-red-700 dark:!text-red-300" aria-expanded={showConf} onClick={() => setShowConf(!showConf)}><AlertTriangle size={14} aria-hidden />{confIds.length} conflict{confIds.length === 1 ? "" : "s"}</button>}
        <div className="ml-auto flex flex-wrap gap-2 items-center">
          <select className="input !w-auto" aria-label="Filter by team" value={teamF} onChange={(e) => setTeamF(e.target.value)}><option value="">All teams</option>{data.teams.filter((t) => !t.archived).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <input className="input !w-44" type="search" aria-label="Search people" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          {data.canEdit && <>
            <button className="btn btn-ghost" data-busy={a.busy} onClick={() => a.run(async () => { const n = await svc.copyWeek(s, week, addDays(week, 7)); toast(`${n} shift(s) copied to next week as drafts`); await load(); })}><Copy size={14} aria-hidden />Copy to next week</button>
            <button className="btn btn-accent" disabled={drafts === 0} data-busy={a.busy} onClick={() => a.run(async () => { const r = await svc.publishWeek(s, week); toast(`Published ${r.published} shift(s)${r.skipped ? `, ${r.skipped} outside your scope skipped` : ""}`); await load(); })}><Send size={14} aria-hidden />Publish{drafts ? ` (${drafts})` : ""}</button></>}
        </div>
      </div>
      {a.error && <Notice kind="error">{a.error}</Notice>}
      {showConf && <div className="card p-4 pop"><h3 className="font-bold mb-2">Conflicts this week</h3><ul className="text-sm space-y-1">{confIds.map((id) => { const x = inWeek.find((y) => y.id === id)!; return <li key={id}><b>{nameOf(x.employeeId)}</b> · {x.date} {x.label}: {data.conflicts[id].map((c) => c.message).join("; ")}</li>; })}</ul></div>}

      <div className="card overflow-x-auto" role="table" aria-label="Weekly schedule">
        <div className="min-w-[1300px]">
          <div className={`${cols} border-b border-[var(--line)] sticky top-0 z-10 bg-[var(--card)]`} role="row">
            <div className="p-3 text-sm font-semibold self-end sticky left-0 bg-[var(--card)] z-20" role="columnheader">Week: {Math.round(inWeek.filter((x) => x.employeeId).reduce((t, x) => t + spanOf(x).hours, 0))} Hrs</div>
            {days.map((d) => { const st = dayStat(d); const dt = new Date(d + "T00:00:00"); return (
              <div key={d} className={`p-3 border-l border-[var(--line)] ${d === today ? "bg-brand/10" : ""}`} role="columnheader"><div className="flex justify-between items-start"><div><div className={`text-2xl font-bold ${d === today ? "text-brand" : ""}`}>{dt.getDate()}</div><div className="text-xs muted">{dt.toLocaleDateString(undefined, { weekday: "short" })}</div></div><div className="text-xs text-right muted"><div>{st.n} people</div><div>{st.h} Hrs</div></div></div></div>); })}
          </div>
          {groups.length === 0 && <div className="p-10 text-center muted">Nothing to show yet. Create teams under Departments and add employees to them.</div>}
          {groups.map((g) => {
            const hrs = Math.round(g.people.reduce((t, p) => t + weeklyHours(inWeek, p.id), 0)); const isC = collapsed.has(g.id);
            const openShifts = inWeek.filter((x) => !x.employeeId && (g.team ? x.teamId === g.id : !x.teamId));
            return (
              <section key={g.id} aria-label={g.name}>
                <div className="flex items-center gap-3 px-3 py-3 border-b border-[var(--line)] bg-[var(--bg)]">
                  <button className="flex items-center gap-2 font-bold text-lg" aria-expanded={!isC} onClick={() => { const n = new Set(collapsed); isC ? n.delete(g.id) : n.add(g.id); setCollapsed(n); }}><ChevronDown size={18} className={`transition-transform ${isC ? "-rotate-90" : ""}`} aria-hidden />{g.name}</button>
                  <span className="text-sm muted">{hrs} Hrs · {g.people.length} member{g.people.length === 1 ? "" : "s"}</span>
                </div>
                {!isC && <>
                  <div className={`${cols} border-b border-[var(--line)]`} role="row"><div className="p-3 flex items-center gap-3 sticky left-0 bg-[var(--card)] z-10"><span className="size-9 rounded-full bg-slate/30 grid place-items-center text-xs font-bold" aria-hidden>OS</span><div><div className="font-semibold text-sm">Open shifts</div><div className="text-xs muted">{openShifts.length} shifts</div></div></div>
                    {days.map((d) => slot(d, { emp: null, team: g.team, date: d }, openShifts.filter((x) => x.date === d).map(card)))}</div>
                  {g.people.map((p) => (
                    <div key={p.id} className={`${cols} border-b border-[var(--line)]`} role="row">
                      <div className="p-3 flex items-center gap-3 sticky left-0 bg-[var(--card)] z-10 min-w-0"><Avatar id={p.id} name={p.fullName} /><div className="min-w-0"><div className="font-semibold text-sm truncate" title={p.fullName}>{p.fullName}</div><div className="text-xs muted">{weeklyHours(inWeek, p.id)} Hrs · {p.timeZone.split("/").pop()?.replace("_", " ")}</div></div></div>
                      {days.map((d) => { const lv = data.leave.find((l) => l.employeeId === p.id && d >= l.startDate && d <= l.endDate); return (
                        slot(d, { emp: p, team: g.team, date: d }, <>
                          {lv && <div className="sh sh-leave px-2.5 py-2 text-xs" aria-label={`${lv.label}, all day`}><div className="font-semibold">{lv.label}</div><div className="opacity-80">All day</div></div>}
                          {inWeek.filter((x) => x.employeeId === p.id && x.date === d).map(card)}
                        </>)); })}
                    </div>))}
                </>}
              </section>);
          })}
        </div>
      </div>
      {edit && <ShiftDialog key={edit.shift?.id ?? "new"} init={edit} data={data} tpls={tpls} h24={h24} onClose={() => setEdit(null)} onDone={async () => { setEdit(null); await load(); }} />}
    </Page>
  );
}

function ShiftDialog({ init, data, tpls, h24, onClose, onDone }: { init: { shift?: Shift; cell: Cell }; data: svc.ScheduleData; tpls: ShiftTemplate[]; h24: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  useEscape(onClose);
  const { session } = useAuth(); const s = session!; const a = useAction(); const x = init.shift;
  const [f, setF] = useState({ employeeId: x ? x.employeeId : init.cell.emp?.id ?? null, teamId: x?.teamId ?? init.cell.team?.id ?? null, date: x?.date ?? init.cell.date, start: x?.start ?? "09:00", end: x?.end ?? "17:00", label: x?.label ?? "Day", color: (x?.color ?? "blue") as ShiftColor, notes: x?.notes ?? "", saveTpl: false });
  const dept = data.teams.find((t) => t.id === f.teamId)?.departmentId ?? x?.departmentId ?? null;
  const pick = (id: string) => { const t = tpls.find((y) => y.id === id); if (t) setF({ ...f, label: t.label, start: t.start, end: t.end, color: t.color }); };
  const hours = (() => { try { return spanOf({ date: f.date, start: f.start, end: f.end, tz: "UTC" }).hours; } catch { return 0; } })();
  const save = () => a.run(async () => { await svc.saveShift(s, { id: x?.id, employeeId: f.employeeId, teamId: f.teamId, departmentId: dept, date: f.date, start: f.start, end: f.end, label: f.label, color: f.color, notes: f.notes }); if (f.saveTpl) await svc.addShiftTemplate(s, { label: f.label, start: f.start, end: f.end, color: f.color }); await onDone(); }, x ? "Shift updated" : "Shift added (draft)");
  return (
    <div className="fixed inset-0 z-40 bg-navy/60 grid place-items-center p-4" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <form role="dialog" aria-modal="true" aria-label={x ? "Edit shift" : "Add shift"} className="card pop w-full max-w-xl p-5 grid sm:grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h2 className="font-bold text-lg sm:col-span-2">{x ? "Edit shift" : "Add shift"}</h2>
        <Field label="Start from a template"><select className="input" defaultValue="" onChange={(e) => pick(e.target.value)} autoFocus><option value="">Custom</option>{tpls.map((t) => <option key={t.id} value={t.id}>{t.label} ({hm(t.start, h24)}–{hm(t.end, h24)})</option>)}</select></Field>
        <Field label="Shift name"><input className="input" required maxLength={40} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        <Field label="Assigned to"><select className="input" value={f.employeeId ?? ""} onChange={(e) => setF({ ...f, employeeId: e.target.value || null })}><option value="">Open shift (unassigned)</option>{data.people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></Field>
        <Field label="Date"><input className="input" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Start"><input className="input" type="time" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field label="End" hint={f.end <= f.start ? "Ends the next day (overnight shift)" : undefined}><input className="input" type="time" required value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        <fieldset><legend className="label">Colour</legend><div className="flex gap-2">{COLORS.map((c) => <label key={c} className="cursor-pointer"><input type="radio" className="sr-only peer" name="color" checked={f.color === c} onChange={() => setF({ ...f, color: c })} /><span className={`sh sh-${c} block size-8 peer-checked:ring-2 peer-checked:ring-[var(--ink)] peer-focus-visible:outline`} title={c} /><span className="sr-only">{c}</span></label>)}</div></fieldset>
        <Field label="Notes"><input className="input" maxLength={300} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="sm:col-span-2 text-sm muted flex flex-wrap gap-3 items-center"><span className="badge text-brand">{hours} hours</span>{!x && <label className="flex items-center gap-2"><input type="checkbox" checked={f.saveTpl} onChange={(e) => setF({ ...f, saveTpl: e.target.checked })} />Save as template</label>}{x && <span>{x.status === "published" ? "Published — employee is notified of changes" : "Draft"}</span>}</div>
        {a.error && <div className="sm:col-span-2"><Notice kind="error">{a.error}</Notice></div>}
        <div className="sm:col-span-2 flex flex-wrap gap-2 justify-end">
          {x && <button type="button" className="btn btn-ghost !text-red-700 dark:!text-red-300 mr-auto" onClick={() => a.run(async () => { await svc.deleteShift(s, x.id); await onDone(); }, "Shift deleted")}><Trash2 size={14} aria-hidden />Delete</button>}
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" data-busy={a.busy}>{x ? "Save changes" : "Add shift"}</button>
        </div>
      </form>
    </div>
  );
}
