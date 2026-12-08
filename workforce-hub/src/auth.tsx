import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as svc from "@/data/service";
import type { OrgSettings } from "@/data/model";

interface Ctx { session: svc.Session | null; org: OrgSettings | null; ready: boolean; setUp: boolean; signIn(e: string, p: string): Promise<void>; signOut(reason?: "manual" | "idle"): void; refresh(): Promise<void> }
const C = createContext<Ctx>(null!);
export const useAuth = () => useContext(C);
const KEY = "dtiq.session";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<svc.Session | null>(null);
  const [org, setOrg] = useState<OrgSettings | null>(null);
  const [ready, setReady] = useState(false); const [setUp, setSetUp] = useState(false);
  const last = useRef(Date.now());

  const refresh = useCallback(async () => {
    setSetUp(await svc.isSetUp()); setOrg(await svc.getOrg());
    const id = sessionStorage.getItem(KEY);
    if (id) { try { setSession(await svc.buildSession(id)); } catch { sessionStorage.removeItem(KEY); setSession(null); } }
  }, []);
  useEffect(() => { refresh().finally(() => setReady(true)); }, [refresh]);

  const sessRef = useRef<svc.Session | null>(null); sessRef.current = session;
  const signOut = useCallback((reason: "manual" | "idle" = "manual") => { const s = sessRef.current; sessionStorage.removeItem(KEY); setSession(null); if (s) void svc.logout(s, reason); }, []);
  const signIn = useCallback(async (e: string, p: string) => { const s = await svc.login(e, p); sessionStorage.setItem(KEY, s.employee.id); setSession(s); last.current = Date.now(); }, []);

  // idle timeout from org policy
  useEffect(() => {
    if (!session) return;
    const bump = () => { last.current = Date.now(); };
    const evs = ["pointerdown", "keydown"] as const; evs.forEach((e) => addEventListener(e, bump));
    const t = setInterval(() => { if (Date.now() - last.current > (org?.sessionIdleMinutes ?? 30) * 60_000) signOut("idle"); }, 15_000);
    return () => { evs.forEach((e) => removeEventListener(e, bump)); clearInterval(t); };
  }, [session, org, signOut]);

  // theme
  useEffect(() => {
    const apply = () => document.documentElement.classList.toggle("dark", org?.theme === "dark" || (org?.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches));
    apply(); const m = matchMedia("(prefers-color-scheme: dark)"); m.addEventListener("change", apply); return () => m.removeEventListener("change", apply);
  }, [org?.theme]);

  const v = useMemo(() => ({ session, org, ready, setUp, signIn, signOut, refresh }), [session, org, ready, setUp, signIn, signOut, refresh]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
