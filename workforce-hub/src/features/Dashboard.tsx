import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Clock, Globe2, Users } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Department, Employee } from "@/data/model";
import { formatInZone } from "@/core/time";
import { Empty, Page } from "@/ui/bits";

function Stat({ icon: I, label, value, color }: { icon: typeof Users; label: string; value: number | string; color: string }) {
  return <div className="card p-5 flex items-center gap-4"><span className="size-12 rounded-xl grid place-items-center text-white" style={{ background: color }}><I aria-hidden /></span><div><div className="text-2xl font-bold">{value}</div><div className="muted text-sm">{label}</div></div></div>;
}

export function Dashboard() {
  const { session } = useAuth(); const s = session!;
  const [emps, setEmps] = useState<Employee[]>([]); const [deps, setDeps] = useState<Department[]>([]); const [now, setNow] = useState(new Date());
  useEffect(() => { svc.listEmployees().then(setEmps); svc.listDepartments().then(setDeps); const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const active = emps.filter((e) => e.status === "active");
  const zones = [...new Map(active.map((e) => [e.timeZone, e])).keys()].sort();
  const canSeeAll = svc.allowed(s, "users.view");
  return (
    <Page title={`Welcome, ${s.employee.fullName.split(" ")[0]}`} subtitle="One Workforce. Every Time Zone.">
      {canSeeAll && (
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Stat icon={Users} label="Active employees" value={active.length} color="#117FC3" />
          <Stat icon={Building2} label="Departments" value={deps.filter((d) => !d.archived).length} color="#0F2B4D" />
          <Stat icon={Globe2} label="Countries" value={new Set(active.map((e) => e.country)).size} color="#71BF44" />
          <Stat icon={Clock} label="Time zones" value={zones.length} color="#F79227" />
        </div>
      )}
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
      <p className="muted text-sm">Scheduling, leave, attendance and holidays arrive in Phases 2–4. See <code>docs/02-product-plan.md</code>.</p>
    </Page>
  );
}
