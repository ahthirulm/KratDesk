import { useCallback, useEffect, useState } from "react";
import { Clock, Coffee, LogOut as Out } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { AttendanceSession } from "@/data/model";
import { useAction } from "./bits";

const dur = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60000)); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };

/** Clock in/out + break controls. Records real timestamps; never edits past ones. */
export function ClockWidget({ compact = false }: { compact?: boolean }) {
  const { session } = useAuth(); const s = session!; const a = useAction();
  const [cur, setCur] = useState<AttendanceSession | undefined>(); const [now, setNow] = useState(Date.now());
  const load = useCallback(async () => setCur(await svc.getOpenSession(s)), [s]);
  useEffect(() => { void load(); const t = setInterval(() => setNow(Date.now()), 20_000); return () => clearInterval(t); }, [load]);
  const onBreak = !!cur?.breaks.some((b) => !b.end);
  const worked = cur ? now - Date.parse(cur.start) - cur.breaks.reduce((x, b) => x + ((b.end ? Date.parse(b.end) : now) - Date.parse(b.start)), 0) : 0;
  const go = (fn: (x: svc.Session) => Promise<unknown>, ok: string) => a.run(async () => { await fn(s); await load(); }, ok);
  return (
    <div className={`flex items-center gap-2 flex-wrap ${compact ? "" : "card p-4"}`} aria-label="Time clock">
      {cur && <span className={`badge ${onBreak ? "text-orange-700 dark:text-accent" : "text-green-700 dark:text-good"}`}><span className={`size-2 rounded-full bg-current ${onBreak ? "" : "pulse"}`} aria-hidden />{onBreak ? "On break" : "Working"} · {dur(worked)}</span>}
      {!cur ? <button className="btn btn-primary" data-busy={a.busy} onClick={() => go(svc.clockIn, "Clocked in")}><Clock size={16} aria-hidden />Clock in</button> : <>
        {onBreak ? <button className="btn btn-accent" onClick={() => go(svc.endBreak, "Break ended")}><Coffee size={16} aria-hidden />End break</button> : <button className="btn btn-ghost" onClick={() => go(svc.startBreak, "Break started")}><Coffee size={16} aria-hidden />Start break</button>}
        <button className="btn btn-ghost" onClick={() => go(svc.clockOut, "Clocked out")}><Out size={16} aria-hidden />Clock out</button></>}
    </div>
  );
}
export const avatarColor = (id: string) => ["#117FC3", "#F79227", "#71BF44", "#0F2B4D", "#818B98"][[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 5];
export const initials = (n: string) => n.split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
export function Avatar({ id, name, size = 36 }: { id: string; name: string; size?: number }) { return <span className="rounded-full grid place-items-center text-white font-bold shrink-0" style={{ width: size, height: size, background: avatarColor(id), fontSize: size * 0.38 }} aria-hidden>{initials(name)}</span>; }
