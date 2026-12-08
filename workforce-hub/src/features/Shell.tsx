import { useEffect, useState } from "react";
import { NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { Activity, ListChecks, BarChart3, Bell, CalendarRange, CalendarDays, CheckSquare, LayoutDashboard, LogOut, Moon, ScrollText, Settings, Sun, Users, Building2 } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Permission } from "@/core/permissions";
import { APP_VERSION, Logo } from "@/ui/Brand";
import { ToastHost } from "@/ui/toast";

const NAV: { to: string; label: string; icon: typeof Users; perm?: Permission; any?: Permission[] }[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/schedule", label: "Schedule", icon: CalendarRange, any: ["schedule.view.own", "schedule.view.team", "schedule.view.department", "schedule.view.global"] },
  { to: "/live", label: "Live board", icon: Activity, any: ["schedule.view.team", "schedule.view.department", "schedule.view.global"] },
  { to: "/leave", label: "Leave & PTO", icon: CalendarDays, perm: "leave.request" },
  { to: "/tasks", label: "Tasks", icon: ListChecks },
  { to: "/approvals", label: "Approvals", icon: CheckSquare, any: ["leave.approve", "leave.override"] },
  { to: "/employees", label: "Employees", icon: Users, perm: "users.view" },
  { to: "/departments", label: "Departments", icon: Building2, perm: "users.view" },
  { to: "/reports", label: "Reports", icon: BarChart3, perm: "reports.export" },
  { to: "/audit", label: "Audit & logins", icon: ScrollText, perm: "audit.view" },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function Shell() {
  const { session, ready, signOut, org, refresh } = useAuth();
  const loc = useLocation(); const [pending, setPending] = useState(0); const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!session) return; let on = true;
    const load = async () => { const [q, n] = await Promise.all([svc.listApprovalQueue(session), svc.listNotifications(session)]); if (on) { setPending(q.length); setUnread(n.filter((x) => !x.read).length); } };
    void load(); const t = setInterval(load, 15_000); return () => { on = false; clearInterval(t); };
  }, [session, loc.pathname]);
  if (!ready) return null;
  if (!session) return <Navigate to="/login" replace />;
  const items = NAV.filter((n) => (n.perm ? svc.allowed(session, n.perm) : n.any ? n.any.some((p) => svc.allowed(session, p)) : true));
  const dark = document.documentElement.classList.contains("dark");
  const toggle = async () => { if (svc.allowed(session, "settings.manage")) { await svc.saveOrg(session, { theme: dark ? "light" : "dark" }); await refresh(); } else document.documentElement.classList.toggle("dark"); };
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[264px_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
      <aside className="bg-navy text-white lg:min-h-screen lg:sticky lg:top-0 lg:h-screen flex lg:flex-col gap-2 p-3 lg:p-4 overflow-x-auto">
        <div className="hidden lg:block px-1 py-2"><Logo plate height={40} /></div>
        <nav aria-label="Main" className="flex lg:flex-col gap-1 flex-1">
          {items.map(({ to, label, icon: I }) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `navlink flex items-center gap-3 rounded-xl px-3 py-2.5 whitespace-nowrap font-medium ${isActive ? "bg-brand text-white shadow" : "text-white/85 hover:bg-white/10"}`}>
              <I size={18} aria-hidden /><span className="flex-1">{label}</span>
              {to === "/approvals" && pending > 0 && <span className="pop bg-accent text-navy text-xs font-bold rounded-full px-2 py-0.5" aria-label={`${pending} waiting`}>{pending}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="hidden lg:block border-t border-white/15 pt-3 text-sm">
          <div className="font-semibold truncate">{session.employee.fullName}</div>
          <div className="text-white/70 truncate">{session.employee.email}</div>
          <div className="flex gap-2 mt-3">
            <NavLink to="/notifications" className="btn btn-ghost !text-white !border-white/30 justify-center relative" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}><Bell size={16} />{unread > 0 && <span className="pulse absolute -top-1 -right-1 bg-accent text-navy text-[10px] font-bold rounded-full min-w-5 h-5 grid place-items-center">{unread}</span>}</NavLink>
            <button className="btn btn-ghost !text-white !border-white/30 justify-center" onClick={toggle} aria-label="Toggle dark mode">{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
            <button className="btn btn-ghost !text-white !border-white/30 flex-1 justify-center whitespace-nowrap" onClick={() => signOut()}><LogOut size={16} />Sign out</button>
          </div>
          <div className="text-white/50 text-xs mt-3">Workforce Hub v{APP_VERSION}</div>
        </div>
        <button className="lg:hidden btn btn-ghost !text-white !border-white/30" onClick={() => signOut()} aria-label="Sign out"><LogOut size={16} /></button>
      </aside>
      <main id="main" className="p-4 lg:p-8 max-w-7xl w-full" aria-label={org?.companyName}><div key={loc.pathname}><Outlet /></div></main>
      <ToastHost />
    </div>
  );
}
