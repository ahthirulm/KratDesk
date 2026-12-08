import { NavLink, Navigate, Outlet } from "react-router-dom";
import { Building2, LayoutDashboard, LogOut, Moon, ScrollText, Settings, Sun, Users } from "lucide-react";
import { useAuth } from "@/auth";
import { allowed } from "@/data/service";
import * as svc from "@/data/service";
import type { Permission } from "@/core/permissions";
import { Logo } from "@/ui/Brand";

const NAV: { to: string; label: string; icon: typeof Users; perm?: Permission }[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/employees", label: "Employees", icon: Users, perm: "users.view" },
  { to: "/departments", label: "Departments", icon: Building2, perm: "users.view" },
  { to: "/audit", label: "Audit log", icon: ScrollText, perm: "audit.view" },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function Shell() {
  const { session, ready, signOut, org, refresh } = useAuth();
  if (!ready) return null;
  if (!session) return <Navigate to="/login" replace />;
  const items = NAV.filter((n) => !n.perm || allowed(session, n.perm));
  const dark = document.documentElement.classList.contains("dark");
  const toggle = async () => { if (allowed(session, "settings.manage")) { await svc.saveOrg(session, { theme: dark ? "light" : "dark" }); await refresh(); } else { document.documentElement.classList.toggle("dark"); } };
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[256px_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
      <aside className="bg-navy text-white lg:min-h-screen lg:sticky lg:top-0 lg:h-screen flex lg:flex-col gap-2 p-3 lg:p-4 overflow-x-auto">
        <div className="hidden lg:block px-2 py-3"><Logo light /></div>
        <nav aria-label="Main" className="flex lg:flex-col gap-1 flex-1">
          {items.map(({ to, label, icon: I }) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 whitespace-nowrap font-medium ${isActive ? "bg-brand text-white shadow" : "text-white/80 hover:bg-white/10"}`}>
              <I size={18} aria-hidden />{label}
            </NavLink>
          ))}
        </nav>
        <div className="hidden lg:block border-t border-white/15 pt-3 text-sm">
          <div className="font-semibold truncate">{session.employee.fullName}</div>
          <div className="text-white/60 truncate">{session.employee.email}</div>
          <div className="flex gap-2 mt-3">
            <button className="btn btn-ghost !text-white !border-white/30 flex-1 justify-center" onClick={toggle} aria-label="Toggle dark mode">{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
            <button className="btn btn-ghost !text-white !border-white/30 flex-1 justify-center whitespace-nowrap" onClick={signOut}><LogOut size={16} />Sign out</button>
          </div>
        </div>
        <button className="lg:hidden btn btn-ghost !text-white !border-white/30" onClick={signOut} aria-label="Sign out"><LogOut size={16} /></button>
      </aside>
      <main id="main" className="p-4 lg:p-8 max-w-7xl w-full" aria-label={org?.companyName}><Outlet /></main>
    </div>
  );
}
