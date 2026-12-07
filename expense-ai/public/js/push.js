// Web Push enrolment (browser side). The server sends; the service worker shows.
import { get, post } from './api.js';
const b64u = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - (s.length % 4)) % 4); return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export async function pushState() {
  if (!pushSupported()) return { supported: false };
  const info = await get('/push/key'); const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && (await reg.pushManager.getSubscription());
  return { supported: true, server: info.enabled, key: info.key, subscribed: !!sub && Notification.permission === 'granted', permission: Notification.permission, devices: info.devices };
}
export async function enablePush() {
  const s = await pushState(); if (!s.supported) throw new Error('This browser does not support push. On iPhone: Add to Home Screen first (iOS 16.4+).');
  if (!s.server) throw new Error('Push is not configured on the server yet.');
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser/site settings.');
  const reg = await navigator.serviceWorker.ready; let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(s.key) });
  await post('/push/subscribe', sub.toJSON());
}
export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) { await post('/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
}
