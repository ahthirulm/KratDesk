import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { ShieldCheck, Globe2, CalendarClock } from "lucide-react";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import { APP_VERSION, Logo } from "@/ui/Brand";
import { COUNTRIES, Field, Notice, TIME_ZONES, useAction } from "@/ui/bits";

function Frame({ children }: { children: React.ReactNode }) {
  const secure = typeof crypto !== "undefined" && !!crypto.subtle;
  return (
    <main className="min-h-screen grid lg:grid-cols-2">
      <section className="hidden lg:flex flex-col justify-between bg-navy text-white p-12 relative overflow-hidden">
        <div aria-hidden className="absolute -right-24 -top-24 size-96 rounded-full bg-brand/30 pulse-slow" /><div aria-hidden className="absolute -left-16 bottom-10 size-64 rounded-full bg-good/25" /><div aria-hidden className="absolute right-16 bottom-24 size-24 rounded-full bg-accent/80" />
        <Logo plate height={56} />
        <div className="relative space-y-6 max-w-md">
          <h2 className="text-4xl font-extrabold leading-tight">One Workforce.<br /><span className="text-accent">Every Time Zone.</span></h2>
          <ul className="space-y-3 text-white/90">
            <li className="flex gap-3"><Globe2 className="text-good shrink-0" />Schedules that respect every region and DST change</li>
            <li className="flex gap-3"><CalendarClock className="text-accent shrink-0" />Coverage-first planning, not just shift lists</li>
            <li className="flex gap-3"><ShieldCheck className="text-brand shrink-0" />Role- and department-scoped access with audit trail</li>
          </ul>
        </div>
        <p className="relative text-sm text-white/70">Data stays in this browser. Nothing is sent to DTiQ systems. · Version {APP_VERSION}</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-5 page">
          <div className="lg:hidden"><Logo height={48} /></div>
          {!secure && <Notice kind="error">This page needs HTTPS (or localhost) for secure password hashing. Serve it through CloudFront or another HTTPS endpoint.</Notice>}
          {children}
        </div>
      </section>
    </main>
  );
}

export function LoginPage() {
  const { signIn, session, setUp, ready } = useAuth(); const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const a = useAction();
  if (!ready) return null;
  if (session) return <Navigate to="/" replace />;
  if (!setUp) return <Navigate to="/setup" replace />;
  const submit = (e: FormEvent) => { e.preventDefault(); a.run(() => signIn(email, pw)); };
  return (
    <Frame>
      <h1 className="text-3xl font-bold">Sign in</h1>
      <form onSubmit={submit} className="card p-6 space-y-4">
        <Field label="Work email"><input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        {a.error && <Notice kind="error">{a.error}</Notice>}
        <button className="btn btn-primary w-full justify-center" data-busy={a.busy} disabled={a.busy}>{a.busy ? "Signing in…" : "Sign in"}</button>
        <p className="muted text-xs">Accounts are stored on this device only. Five failed attempts lock the account for 15 minutes.</p>
      </form>
    </Frame>
  );
}

export function SetupPage() {
  const { setUp, ready, refresh } = useAuth(); const a = useAction();
  const [f, setF] = useState({ companyName: "DTiQ", fullName: "", email: "", password: "", country: "United States", setupCode: "", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (!ready) return null;
  if (setUp) return <Navigate to="/login" replace />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Frame>
      <h1 className="text-3xl font-bold">Set up your workspace</h1>
      <form className="card p-6 space-y-4" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await svc.setupOrganization(f); await refresh(); }); }}>
        <Notice kind="info">{svc.isRemote ? "Creates the first Super Administrator. Data is stored in your organisation's database on the server." : "Creates the first Super Administrator. Everything is stored in this browser's IndexedDB; export backups regularly."}</Notice>
        {svc.isRemote && <Field label="Setup code" hint="The SETUP_CODE value from the server's .env file."><input className="input" type="password" required autoComplete="off" value={f.setupCode} onChange={set("setupCode")} /></Field>}
        <Field label="Company name"><input className="input" required value={f.companyName} onChange={set("companyName")} /></Field>
        <Field label="Your full name"><input className="input" required value={f.fullName} onChange={set("fullName")} /></Field>
        <Field label="Work email"><input className="input" type="email" required value={f.email} onChange={set("email")} /></Field>
        <Field label="Password" hint="At least 12 characters."><input className="input" type="password" autoComplete="new-password" minLength={12} required value={f.password} onChange={set("password")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Country"><select className="input" value={f.country} onChange={set("country")}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Time zone"><select className="input" value={f.timeZone} onChange={set("timeZone")}>{TIME_ZONES.map((z) => <option key={z}>{z}</option>)}</select></Field>
        </div>
        {a.error && <Notice kind="error">{a.error}</Notice>}
        <button className="btn btn-accent w-full justify-center" disabled={a.busy}>{a.busy ? "Creating…" : "Create workspace"}</button>
      </form>
    </Frame>
  );
}
