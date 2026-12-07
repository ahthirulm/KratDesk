// Separate free Worker with a daily Cron Trigger: bill reminders, budget alerts, monthly AI digest, push + optional email.
import { EmailMessage } from 'cloudflare:email';
import { runDaily } from '../server/jobs.js';

const b64 = (s) => { const u = new TextEncoder().encode(s); let x = ''; for (const c of u) x += String.fromCharCode(c); return btoa(x).replace(/.{1,76}/g, '$&\r\n'); };
function mailer(env) {
  if (!env.EMAIL || !env.MAIL_FROM) return null;
  return async (to, subject, text) => {
    const raw = [`From: SpendWise <${env.MAIL_FROM}>`, `To: ${to}`, `Subject: =?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(subject)))}?=`, `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@${env.MAIL_FROM.split('@')[1]}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text)].join('\r\n');
    await env.EMAIL.send(new EmailMessage(env.MAIL_FROM, to, raw));
  };
}
export default {
  async scheduled(_ev, env, ctx) { ctx.waitUntil(runDaily(env, { mailer: mailer(env) }).then((s) => console.log('daily', JSON.stringify(s)))); },
  async fetch() { return new Response('Not found', { status: 404 }); },
};
