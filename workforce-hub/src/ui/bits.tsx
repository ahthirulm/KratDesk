import { useState, type ReactNode } from "react";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block"><span className="label">{label}</span>{children}{hint && <span className="muted text-xs mt-1 block">{hint}</span>}</label>;
}
export function Page({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-6">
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
    try { await fn(); setDone(ok); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong"); } finally { setBusy(false); }
  };
  return { busy, error, done, run };
}
export const TIME_ZONES = [...new Set(["UTC", ...(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [])])];
export const COUNTRIES = ["United States", "Sri Lanka", "Poland", "Philippines", "Australia", "United Kingdom", "Canada"];
