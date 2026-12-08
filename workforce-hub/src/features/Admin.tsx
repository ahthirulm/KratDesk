import { useEffect, useState } from "react";
import { Bot, Download, ShieldAlert } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import { DATA_CLASS_INFO, DEFAULT_GROK, type DataClass, type GrokSettings, type OrgSettings } from "@/data/model";
import type { AuditEntry } from "@/core/audit";
import { Field, Notice, Page, TIME_ZONES, useAction } from "@/ui/bits";

function OrgCard() {
  const { session, org, refresh } = useAuth(); const s = session!; const a = useAction(); const [f, setF] = useState<OrgSettings | null>(org);
  const can = svc.allowed(s, "settings.manage");
  if (!f) return null;
  return (
    <form className="card p-5 grid sm:grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await svc.saveOrg(s, f); await refresh(); }, "Saved"); }}>
      <h2 className="font-bold text-lg sm:col-span-2">Organization</h2>
      <Field label="Company name"><input className="input" disabled={!can} value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} /></Field>
      <Field label="Default time zone"><select className="input" disabled={!can} value={f.defaultTz} onChange={(e) => setF({ ...f, defaultTz: e.target.value })}>{TIME_ZONES.map((z) => <option key={z}>{z}</option>)}</select></Field>
      <Field label="Time format"><select className="input" disabled={!can} value={f.timeFormat} onChange={(e) => setF({ ...f, timeFormat: e.target.value as OrgSettings["timeFormat"] })}><option value="12h">12-hour</option><option value="24h">24-hour</option></select></Field>
      <Field label="First day of week"><select className="input" disabled={!can} value={f.firstDayOfWeek} onChange={(e) => setF({ ...f, firstDayOfWeek: +e.target.value as OrgSettings["firstDayOfWeek"] })}><option value={1}>Monday</option><option value={0}>Sunday</option><option value={6}>Saturday</option></select></Field>
      <Field label="Theme"><select className="input" disabled={!can} value={f.theme} onChange={(e) => setF({ ...f, theme: e.target.value as OrgSettings["theme"] })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></Field>
      <Field label="Idle sign-out (minutes)"><input className="input" type="number" min={5} max={480} disabled={!can} value={f.sessionIdleMinutes} onChange={(e) => setF({ ...f, sessionIdleMinutes: +e.target.value })} /></Field>
      <div className="sm:col-span-2 flex items-center gap-3">{can && <button className="btn btn-primary" disabled={a.busy}>Save</button>}{a.error && <Notice kind="error">{a.error}</Notice>}{a.done && <Notice kind="ok">{a.done}</Notice>}</div>
    </form>
  );
}

function GrokCard() {
  const { session } = useAuth(); const s = session!; const a = useAction(); const t = useAction();
  const [g, setG] = useState<GrokSettings>(DEFAULT_GROK); const [key, setKey] = useState(""); const [test, setTest] = useState("");
  const can = svc.allowed(s, "integrations.manage");
  useEffect(() => { svc.getGrok().then(setG); }, []);
  const toggle = (c: DataClass) => setG({ ...g, allowedData: g.allowedData.includes(c) ? g.allowedData.filter((x) => x !== c) : [...g.allowedData, c] });
  if (!can) return <div className="card p-5"><h2 className="font-bold text-lg flex gap-2 items-center"><Bot />Grok (xAI) integration</h2><p className="muted text-sm mt-2">Only users who can manage integrations may view this.</p></div>;
  return (
    <form className="card p-5 space-y-4" onSubmit={(e) => { e.preventDefault(); a.run(async () => { setG(await svc.saveGrok(s, g, key === "" ? undefined : key)); setKey(""); }, "Saved"); }}>
      <div className="flex items-start justify-between gap-3"><h2 className="font-bold text-lg flex gap-2 items-center"><Bot aria-hidden />Grok (xAI) integration</h2><span className={`badge ${g.enabled ? "text-green-700 dark:text-good" : "text-slate"}`}>{g.enabled ? "● Enabled" : "○ Disabled"}</span></div>
      <Notice kind="info">Prepared for later use: nothing is sent to Grok until you enable it and a feature uses it. AI output is always a proposal that a person must review before anything is published.</Notice>
      <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={g.enabled} onChange={(e) => setG({ ...g, enabled: e.target.checked })} />Enable Grok integration</label>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="API base URL" hint="HTTPS only."><input className="input" value={g.baseUrl} onChange={(e) => setG({ ...g, baseUrl: e.target.value })} /></Field>
        <Field label="Model" hint="Enter the model id from your xAI console."><input className="input" value={g.model} onChange={(e) => setG({ ...g, model: e.target.value })} /></Field>
        <Field label={`API key ${g.hasKey ? `(saved ${g.keyHint})` : ""}`} hint="Stored encrypted with a device-bound key; never included in backups. Leave blank to keep the current key."><input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={g.hasKey ? "••••••••" : "xai-…"} /></Field>
        <div className="flex items-end gap-2">{g.hasKey && <button type="button" className="btn btn-ghost" onClick={() => a.run(async () => { setG(await svc.saveGrok(s, { ...g, enabled: false }, "")); }, "Key removed")}>Remove key</button>}
          <button type="button" className="btn btn-ghost" disabled={!g.hasKey || t.busy} onClick={() => t.run(async () => setTest((await svc.testGrok(s)).message))}>Test connection</button></div>
      </div>
      {test && <Notice kind="info">{test}</Notice>}
      <fieldset className="space-y-2"><legend className="label">Data Grok may receive</legend>
        {(Object.keys(DATA_CLASS_INFO) as DataClass[]).map((c) => (
          <label key={c} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={g.allowedData.includes(c)} onChange={() => toggle(c)} />{DATA_CLASS_INFO[c].label}{DATA_CLASS_INFO[c].sensitive && <span className="badge text-accent"><ShieldAlert size={12} aria-hidden />Sensitive</span>}</label>))}
      </fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={g.redactNames} onChange={(e) => setG({ ...g, redactNames: e.target.checked })} />Replace employee names with pseudonyms before sending</label>
      <div className="flex items-center gap-3"><button className="btn btn-primary" disabled={a.busy}>Save integration</button>{a.error && <Notice kind="error">{a.error}</Notice>}{a.done && <Notice kind="ok">{a.done}</Notice>}</div>
      <p className="muted text-xs">Browser limits: direct calls from a static site depend on the provider's CORS policy, and any key in a browser is exposed to this device's user. For production use, route calls through a small proxy you control.</p>
    </form>
  );
}

function BackupCard() {
  const { session } = useAuth(); const s = session!; const a = useAction();
  if (!svc.allowed(s, "data.backup")) return null;
  const dl = () => a.run(async () => {
    const blob = new Blob([JSON.stringify(await svc.exportBackup(s), null, 2)], { type: "application/json" });
    const u = URL.createObjectURL(blob); const l = document.createElement("a"); l.href = u; l.download = `workforce-hub-backup-${new Date().toISOString().slice(0, 10)}.json`; l.click(); URL.revokeObjectURL(u);
  });
  return <div className="card p-5 space-y-3"><h2 className="font-bold text-lg">Backup</h2><p className="muted text-sm">Data lives only in this browser. Export regularly. Backups exclude passwords and API keys.</p><button className="btn btn-ghost" onClick={dl} disabled={a.busy}><Download size={16} aria-hidden />Export backup (JSON)</button>{a.error && <Notice kind="error">{a.error}</Notice>}</div>;
}

export function SettingsPage() { return <Page title="Settings"><OrgCard /><GrokCard /><BackupCard /></Page>; }

export function AuditPage() {
  const { session } = useAuth(); const [rows, setRows] = useState<AuditEntry[]>([]); const [broken, setBroken] = useState<number | null>(null);
  useEffect(() => { svc.listAudit(session!).then((r) => { setRows([...r.entries].reverse()); setBroken(r.brokenAt); }); }, [session]);
  return (
    <Page title="Audit log" subtitle="Hash-chained, append-only record of sensitive actions.">
      {broken === null ? <Notice kind="ok">Chain verified: {rows.length} entries intact.</Notice> : <Notice kind="error">Tampering detected at entry #{broken}.</Notice>}
      <div className="card overflow-x-auto"><table className="w-full text-sm"><caption className="sr-only">Audit entries</caption>
        <thead><tr className="text-left muted border-b border-[var(--line)]">{["#", "When", "Action", "Target"].map((h) => <th scope="col" className="p-3" key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.seq} className="border-b border-[var(--line)] last:border-0"><td className="p-3 tabular-nums">{r.seq}</td><td className="p-3 whitespace-nowrap">{new Date(r.at).toLocaleString()}</td><td className="p-3 font-mono">{r.action}</td><td className="p-3 muted truncate max-w-xs">{r.target}</td></tr>)}</tbody></table></div>
    </Page>
  );
}
