// Notification inbox + fan-out to the user's push devices. Deduped by key so cron re-runs never spam.
import { uid, now } from './util.js';
import { sendPush, pushConfigured } from './push.js';

/** Returns true if a new notification was created (false = already sent for this key). */
export async function notify(env, userId, { kind, title, body, url = '/#/inbox', key = null, push = true }) {
  const id = uid();
  const r = await env.DB.prepare('INSERT OR IGNORE INTO notifications(id,user_id,kind,title,body,url,dedupe_key,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .bind(id, userId, kind, title.slice(0, 120), body.slice(0, 400), url, key, now()).run();
  if (!r.meta.changes) return false;
  if (push && pushConfigured(env)) await pushToUser(env, userId, { title, body, url, tag: kind });
  return true;
}
export async function pushToUser(env, userId, msg) {
  const u = await env.DB.prepare('SELECT notify_push FROM users WHERE id=?').bind(userId).first();
  if (!u || !u.notify_push) return 0;
  const { results } = await env.DB.prepare('SELECT * FROM push_subs WHERE user_id=?').bind(userId).all();
  let sent = 0;
  for (const s of results) {
    const r = await sendPush(env, s, msg);
    if (r === 'ok') sent++; else if (r === 'gone') await env.DB.prepare('DELETE FROM push_subs WHERE id=?').bind(s.id).run();
  }
  return sent;
}
