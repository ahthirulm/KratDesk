import { useEffect, useState, type ReactNode } from "react";
import { toast } from "./toast";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block"><span className="label">{label}</span>{children}{hint && <span className="muted text-xs mt-1 block">{hint}</span>}</label>;
}
export function Page({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-6 page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold">{title}</h1>{subtitle && <p className="muted text-sm mt-1">{subtitle}</p>}</div>{actions}
      </div>{children}
    </div>
  );
}
export function Notice({ kind, children }: { kind: "error" | "ok" | "info"; children: ReactNode }) {
  const c = { error: "border-red-500 text-red-700 dark:text-red-300", ok: "border-good text-green-800 dark:text-green-300", info: "border-brand" }[kind];
  return <div role={kind === "error" ? "alert" : "status"} className={`border-l-4 rounded-md px-3 py-2 text-sm bg-[var(--card)] ${c}`}>{kind === "error" ? "⚠ " : kind === "ok" ? "✓ " : "ℹ "}{children}</div>;
}
export function Empty({ children }: { children: ReactNode }) { return <div className="card p-8 text-center muted">{children}</div>; }

/** Runs an async action with busy/error state. */
export function useAction() {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [done, setDone] = useState("");
  const run = async (fn: () => Promise<unknown>, ok = "") => {
    setBusy(true); setError(""); setDone("");
    try { await fn(); setDone(ok); if (ok) toast(ok); } catch (e) { const m = e instanceof Error ? e.message : "Something went wrong"; setError(m); toast(m, "error"); } finally { setBusy(false); }
  };
  return { busy, error, done, run };
}
export const TIME_ZONES = [...new Set(["UTC", ...(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [])])];
export const COUNTRIES = ["United States", "Sri Lanka", "Poland", "Philippines", "Australia", "United Kingdom", "Canada"];

export function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(0);
  useEffect(() => { if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(target); return; } const t0 = performance.now(); let raf = 0; const tick = (t: number) => { const k = Math.min(1, (t - t0) / ms); setV(Math.round(target * (1 - (1 - k) ** 3))); if (k < 1) raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf); }, [target, ms]);
  return v;
}
export const STATUS_STYLE: Record<string, { cls: string; icon: string; label: string }> = {
  pending: { cls: "text-orange-700 dark:text-accent", icon: "◔", label: "Pending" },
  approved: { cls: "text-green-700 dark:text-good", icon: "✓", label: "Approved" },
  rejected: { cls: "text-red-700 dark:text-red-300", icon: "✕", label: "Rejected" },
  cancelled: { cls: "text-slate", icon: "⊘", label: "Cancelled" },
};
export const StatusBadge = ({ status }: { status: string }) => { const x = STATUS_STYLE[status] ?? STATUS_STYLE.cancelled; return <span className={`badge ${x.cls}`}><span aria-hidden>{x.icon}</span>{x.label}</span>; };
export const fmtDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const fmtRange = (a: string, b: string) => (a === b ? fmtDate(a) : `${fmtDate(a)} → ${fmtDate(b)}`);

/** Close a modal on Escape no matter where focus is. */
export function useEscape(onClose: () => void) {
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, [onClose]);
}
