import { useEffect, useState } from "react";
import { Bot, Download, ShieldAlert } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import { DATA_CLASS_INFO, DEFAULT_GROK, type DataClass, type GrokSettings, type OrgSettings } from "@/data/model";
import type { TaskSettings } from "@/core/tasks";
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
      <div className="sm:col-span-2 flex items-center gap-3">{can && <button className="btn btn-primary" data-busy={a.busy} disabled={a.busy}>Save</button>}{a.error && <Notice kind="error">{a.error}</Notice>}{a.done && <Notice kind="ok">{a.done}</Notice>}</div>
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
      <div className="flex items-center gap-3"><button className="btn btn-primary" data-busy={a.busy} disabled={a.busy}>Save integration</button>{a.error && <Notice kind="error">{a.error}</Notice>}{a.done && <Notice kind="ok">{a.done}</Notice>}</div>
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


function TaskSettingsCard() {
  const { session } = useAuth(); const s = session!; const a = useAction(); const [t, setT] = useState<TaskSettings | null>(null);
  useEffect(() => { svc.getTaskSettings().then(setT); }, []);
  if (!svc.allowed(s, "tasks.settings") || !t) return null;
  const mv = <K extends "priorities" | "statuses">(k: K, i: number, d: -1 | 1) => { const arr = [...t[k]]; const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; setT({ ...t, [k]: k === "priorities" ? (arr as TaskSettings["priorities"]).map((p, n) => ({ ...p, rank: n })) : arr } as TaskSettings); };
  const tog = (k: keyof TaskSettings, label: string, hint?: string) => <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={t[k] as boolean} onChange={(e) => setT({ ...t, [k]: e.target.checked })} /><span><b>{label}</b>{hint && <span className="muted block text-xs">{hint}</span>}</span></label>;
  const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";
  return (
    <form className="card p-5 space-y-5" onSubmit={(e) => { e.preventDefault(); a.run(async () => setT(await svc.saveTaskSettings(s, t)), "Task settings saved"); }}>
      <h2 className="font-bold text-lg">Task tracker</h2>
      <div className="grid lg:grid-cols-2 gap-5">
        <fieldset><legend className="label">Priority levels (top = most important)</legend><ul className="space-y-2">{t.priorities.map((p, i) => (
          <li key={p.id} className="flex gap-2 items-center"><input type="color" aria-label={`${p.name} colour`} value={p.color} onChange={(e) => setT({ ...t, priorities: t.priorities.map((x) => x.id === p.id ? { ...x, color: e.target.value } : x) })} className="size-9 rounded" /><input className="input" aria-label="Priority name" value={p.name} onChange={(e) => setT({ ...t, priorities: t.priorities.map((x) => x.id === p.id ? { ...x, name: e.target.value } : x) })} />
            <button type="button" className="btn btn-ghost !px-2" aria-label={`Move ${p.name} up`} onClick={() => mv("priorities", i, -1)}>↑</button><button type="button" className="btn btn-ghost !px-2" aria-label={`Move ${p.name} down`} onClick={() => mv("priorities", i, 1)}>↓</button>
            <button type="button" className="btn btn-ghost !px-2" aria-label={`Remove ${p.name}`} onClick={() => setT({ ...t, priorities: t.priorities.filter((x) => x.id !== p.id).map((x, n) => ({ ...x, rank: n })) })}>✕</button></li>))}</ul>
          <button type="button" className="btn btn-ghost mt-2" onClick={() => setT({ ...t, priorities: [...t.priorities, { id: slug("p" + Date.now()), name: "New level", color: "#117FC3", rank: t.priorities.length }] })}>+ Add level</button></fieldset>
        <fieldset><legend className="label">Statuses</legend><ul className="space-y-2">{t.statuses.map((x, i) => (
          <li key={x.id} className="flex gap-2 items-center flex-wrap"><input type="color" aria-label={`${x.name} colour`} value={x.color} onChange={(e) => setT({ ...t, statuses: t.statuses.map((y) => y.id === x.id ? { ...y, color: e.target.value } : y) })} className="size-9 rounded" /><input className="input !w-40" aria-label="Status name" value={x.name} onChange={(e) => setT({ ...t, statuses: t.statuses.map((y) => y.id === x.id ? { ...y, name: e.target.value } : y) })} />
            <select className="input !w-auto" aria-label={`Type of ${x.name}`} value={x.category} onChange={(e) => setT({ ...t, statuses: t.statuses.map((y) => y.id === x.id ? { ...y, category: e.target.value as typeof x.category } : y) })}><option value="todo">Not started</option><option value="active">In progress</option><option value="blocked">Blocked</option><option value="done">Done</option></select>
            <button type="button" className="btn btn-ghost !px-2" aria-label={`Move ${x.name} up`} onClick={() => mv("statuses", i, -1)}>↑</button><button type="button" className="btn btn-ghost !px-2" aria-label={`Remove ${x.name}`} onClick={() => setT({ ...t, statuses: t.statuses.filter((y) => y.id !== x.id) })}>✕</button></li>))}</ul>
          <button type="button" className="btn btn-ghost mt-2" onClick={() => setT({ ...t, statuses: [...t.statuses, { id: slug("s" + Date.now()), name: "New status", color: "#117FC3", category: "active" }] })}>+ Add status</button></fieldset>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="space-y-3"><h3 className="font-semibold">Who can assign</h3><p className="muted text-xs">Managers and team leads assign within their scope through their role. These rules cover colleagues.</p>
          {tog("allowPeerAssign", "Colleagues can assign tasks to each other")}
          <Field label="Colleague scope"><select className="input" disabled={!t.allowPeerAssign} value={t.peerScope} onChange={(e) => setT({ ...t, peerScope: e.target.value as TaskSettings["peerScope"] })}><option value="team">Same team</option><option value="department">Same department</option><option value="company">Anyone in the company</option></select></Field>
          {tog("peerNeedsAccept", "Colleague requests must be accepted first", "The task appears on the assignee's list only after they accept (or they can decline with a reason).")}
          <Field label="Highest priority a colleague may set"><select className="input" value={t.peerMinRank} onChange={(e) => setT({ ...t, peerMinRank: +e.target.value })}>{t.priorities.map((p) => <option key={p.id} value={p.rank}>{p.name}{p.rank === 0 ? " (no limit)" : ""}</option>)}</select></Field></div>
        <div className="space-y-3"><h3 className="font-semibold">Visibility & control</h3>
          {tog("allowPrivate", "Allow private tasks", "Only the assignee and the person who created the task can see the details.")}
          {tog("privatePlaceholder", "Show managers a hidden “private task” in workload counts", "Managers can see how busy someone is without seeing what the private task is.")}
          {tog("teammatesSeeEachOther", "Teammates can see each other's non-private tasks")}
          {tog("assigneeCanEditPriority", "Assignees can change priority and deadline of tasks others gave them", "When off, they use “Request change”, which notifies the assigner and their manager.")}</div>
      </div>
      <div className="flex items-center gap-3"><button className="btn btn-primary" data-busy={a.busy}>Save task settings</button>{a.error && <Notice kind="error">{a.error}</Notice>}{a.done && <Notice kind="ok">{a.done}</Notice>}</div>
    </form>
  );
}

export function SettingsPage() { return <Page title="Settings"><OrgCard /><TaskSettingsCard /><GrokCard /><BackupCard /></Page>; }
