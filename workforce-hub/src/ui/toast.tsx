import { useEffect, useState } from "react";
type T = { id: number; text: string; kind: "ok" | "error" };
const subs = new Set<(t: T) => void>(); let n = 0;
export const toast = (text: string, kind: T["kind"] = "ok") => subs.forEach((f) => f({ id: ++n, text, kind }));
export function ToastHost() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => { const f = (t: T) => { setItems((x) => [...x, t]); setTimeout(() => setItems((x) => x.filter((y) => y.id !== t.id)), 4500); }; subs.add(f); return () => { subs.delete(f); }; }, []);
  return <div className="fixed bottom-4 right-4 z-50 space-y-2" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast card px-4 py-3 text-sm font-semibold border-l-4 ${t.kind === "ok" ? "border-l-good" : "border-l-red-500"}`}>{t.kind === "ok" ? "✓ " : "⚠ "}{t.text}</div>)}</div>;
}
