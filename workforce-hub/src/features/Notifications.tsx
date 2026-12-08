import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth";
import * as svc from "@/data/service";
import type { Notification } from "@/data/model";
import { Empty, Page } from "@/ui/bits";

export function NotificationsPage() {
  const { session } = useAuth(); const s = session!; const [rows, setRows] = useState<Notification[]>([]);
  useEffect(() => { svc.listNotifications(s).then(setRows).then(() => svc.markNotificationsRead(s)); }, [s]);
  return (
    <Page title="Notifications" subtitle="Leave decisions, approval requests and balance changes.">
      {rows.length === 0 ? <Empty>No notifications.</Empty> : <ul className="card divide-y divide-[var(--line)] stagger">{rows.map((n) => (
        <li key={n.id} className="p-4 flex gap-3"><span className={`mt-1.5 size-2.5 rounded-full shrink-0 ${n.read ? "bg-slate" : "bg-accent"}`} aria-label={n.read ? "Read" : "Unread"} />
          <div className="flex-1"><div className="font-semibold">{n.title}</div><p className="text-sm muted">{n.body}</p><time className="text-xs muted">{new Date(n.at).toLocaleString()}</time></div>
          {n.link && <Link className="btn btn-ghost self-center" to={n.link}>Open</Link>}</li>))}</ul>}
    </Page>
  );
}
