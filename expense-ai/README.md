# SpendWise — private, AI-powered family expense tracker

Type **“bought shoe for 25000LKR today”** and it is recorded with the right title, category, currency and date.
Runs entirely on **Cloudflare’s free tier** (Pages + D1 + Workers AI). No build step, no dependencies in production.

> This folder is self-contained and independent of the KratDesk POS app in the parent repo.
> You can move it to its own repository unchanged (set Pages "root directory" to `expense-ai` if you keep it here).

## Features
| Area | What you get |
|---|---|
| **AI entry** | Natural language → title, amount, currency, category, date. Several items per sentence (“lunch 1200 and bus 80”). Income detection. Undo in one tap. |
| **AI accuracy** | Amount/currency/date come from a deterministic, tested parser — the model never invents numbers. Category = *your own past choice for that item* → AI constrained to *your* category list → keyword rules. AI failure never blocks recording. |
| **AI insights** | “Summarise with AI” and “Ask your data” (“how much did I spend on food last month?”). The model only turns a question into a filter; the server computes the numbers. |
| **Reports** | Period picker, vs-previous-period, savings rate, category change, weekday pattern, top items, largest purchases, income sources, per-currency, 12-month trend, month-end forecast, CSV / print-to-PDF. |
| **Accounts** | Bank, savings, card, cash, wallet. Live balances, transfers (incl. cross-currency). |
| **Savings plans** | Target + deadline → required monthly amount, your real pace, ETA, “on track / behind”. |
| **Budgets, recurring** | Monthly budgets (overall or per category); recurring rent/subscriptions/salary. |
| **Split & share** | Groups (family, house rent, trips). Split equally, by %, shares or exact amounts; any payer; any currency; minimal “who pays whom”; settle-up records; recurring shared rent. |
| **Loans** | Borrow/lend between members. The other person must accept; partial repayments; balances per currency. |
| **Multi-currency** | 45 currencies, live rates (cached 12 h, offline fallback). Each item keeps its own currency; totals in your main currency. |
| **Accounts for others** | No public sign-up. Admin creates users (random temp password, forced change on first login), resets passwords, disables, promotes. Audit log. |

## Privacy & security model
* **Every query is scoped to the signed-in user.** Group data only for members; loans only for the two parties. Admins manage accounts but have **no endpoint** to read anyone’s transactions. Users can’t browse the user list (add people by exact username).
* Passwords: PBKDF2-SHA-256 (100k, Workers’ maximum) over an HMAC with a server-side secret (`APP_SECRET`), per-user salt, constant-time compare, dummy hash for unknown users (no username enumeration).
* Sessions: 256-bit random token, only its SHA-256 stored; `HttpOnly; Secure; SameSite=Strict` cookie (`__Host-` prefix on HTTPS); password change/reset signs out all devices.
* Brute force: 5 failures per username *and* per IP → exponential lockout.
* CSRF: SameSite=Strict + same-origin `Origin` check + custom header on every write.
* Strict CSP (`script-src 'self'`, no inline script/style, no third-party requests), HSTS, `frame-ancestors 'none'`, `no-referrer`, `nosniff`. UI is built with `textContent` only (no `innerHTML`) → no XSS sink. CSV export is formula-injection safe. Body-size limits, strict validation, parameterised SQL everywhere.
* **Hidden from search engines:** `X-Robots-Tag: noindex…` on pages *and* API, `<meta robots>`, and `robots.txt` disallowing everything (incl. AI crawlers).
* Honest limits: data is encrypted in transit and at rest by Cloudflare, but **not end-to-end encrypted** — whoever owns the Cloudflare account/database can technically read it. Don’t give database access to people you don’t trust. For an extra lock, put **Cloudflare Access** (free ≤ 50 users) in front of the domain.
* AI privacy: text you type is sent only to Cloudflare Workers AI (your own account), not to a third party. Exchange rates come from the free `open.er-api.com` (no personal data sent).

## Deploy without Git or the CLI (zip upload)
`spendwise-upload.zip` (rebuild with `npm run build:zip`) contains the static app plus a bundled `_worker.js` API.
1. Cloudflare dashboard → **Storage & databases → D1 → Create** a database named `spendwise` → open it → **Console** → paste the contents of `schema.sql` → Run.
2. **Workers & Pages → Create → Pages → Upload assets** → name it `spendwise` → upload `spendwise-upload.zip` → Deploy.
3. Project → **Settings → Bindings**: add **D1 database** (variable `DB` → `spendwise`) and **Workers AI** (variable `AI`).
4. **Settings → Variables and secrets**: add secrets `APP_SECRET` (32+ random characters, never change later) and `SETUP_TOKEN` (any long random string).
5. **Deployments → Retry/redeploy** so the bindings apply, then **Custom domains → `expense.scopule.com`**.
6. Open the site, create the admin account with `SETUP_TOKEN`, then add family members from **Admin**.
To update later, upload a fresh zip (the database and secrets are kept).

## Deploy with the CLI (≈10 minutes, free)
Prerequisites: a free Cloudflare account, Node 20+, and your domain on Cloudflare DNS (for `expense.scopule.com`).

```bash
cd expense-ai
npm install
npx wrangler login
npx wrangler d1 create spendwise          # copy the printed database_id into wrangler.toml
npx wrangler d1 migrations apply spendwise --remote
npx wrangler pages project create spendwise --production-branch main
openssl rand -base64 48 | npx wrangler pages secret put APP_SECRET --project-name spendwise
openssl rand -hex 16    | tee /dev/stderr | npx wrangler pages secret put SETUP_TOKEN --project-name spendwise
npx wrangler pages deploy public --project-name spendwise
```
Keep the `SETUP_TOKEN` it prints (stderr). Then in the Cloudflare dashboard:
1. **Workers & Pages → spendwise → Settings → Bindings**: confirm **D1 → `DB`** and **Workers AI → `AI`** (they come from `wrangler.toml`; add them by hand if the dashboard doesn’t show them).
2. **Custom domains → Set up a custom domain → `expense.scopule.com`** (HTTPS is automatic).
3. Open the site → *Create admin account* (needs `SETUP_TOKEN`). Afterwards delete the `SETUP_TOKEN` secret — the setup route stays locked once a user exists anyway.
4. **Admin → New user** for each family member and send them their username + temporary password privately.

> **Never change `APP_SECRET` after users exist** — it is part of every password hash (changing it locks everyone out).

Auto-deploy from Git instead: Pages → Create → Connect to Git → root directory `expense-ai`, build command *(none)*, output directory `public`.

### Backups
```bash
npx wrangler d1 export spendwise --remote --output backup.sql
```
Cloudflare also keeps 30-day point-in-time recovery for D1 (`wrangler d1 time-travel`).

### Free-tier headroom
Pages Functions 100k requests/day, D1 5M reads + 100k writes/day, Workers AI 10k neurons/day (each AI call costs a few; the app caps each user at 300 AI calls/day and falls back to the rule parser when AI is unavailable). A family will not get near any of these.

## Develop locally
```bash
npm install
cp wrangler.toml /tmp/wrangler.prod.toml && sed -i '/^\[ai\]/,$d' wrangler.toml   # AI binding needs a Cloudflare login even locally; the app falls back to rules without it
printf 'APP_SECRET=local-dev-secret-0123456789abcdef0123456789\nSETUP_TOKEN=setup-123\n' > .dev.vars
npx wrangler d1 migrations apply spendwise --local
npx wrangler pages dev --port 8799
```
Tests: `npm test` (parser, split/settlement maths, AI guard-rails with a fake model). `tests/smoke.sh` is an end-to-end API check against a fresh local DB.

## Layout
`public/` static app (vanilla ES modules) · `functions/api/[[path]].js` single API entry · `server/` routes, auth, AI, reports · `shared/` parser + money maths (used by server and tests) · `migrations/` D1 schema.


## Bills & scheduled payments
Add school fees, loan instalments, rent etc. under **Bills** (once/weekly/monthly/quarterly/yearly, optional instalment count, autopay). Due items show on the dashboard; "Pay" records the expense and advances the due date. Export `/api/bills/calendar` as `.ics` to get phone-calendar reminders. Pages has no background jobs, so in-app reminders appear when the app is opened (add a cron Worker for true push).

## Smart bar
The dashboard bar routes anything you type (expense, bill, savings, transfer, loan, split, question) and shows a confirmation card before saving.

## Install as an app
Open the site on your phone and use *Add to Home Screen* (Settings has an install button).

## Deploying without wrangler asset upload
`node build-embed.mjs` produces `dist-embed/_worker.js` (all assets embedded). Upload it to the Pages deployments API as `_worker.js`; apply new migrations with `wrangler d1 migrations apply spendwise --remote`.

## Phone alerts, budgets, digests (v3)
* **Push + inbox:** Settings → *Turn on for this device*. A separate free Worker (`cron/`, build with `node build-cron.mjs`) runs every morning: due/overdue bills, 80%/100% personal and shared budget alerts, autopay, and a monthly AI summary on the 1st. Push uses VAPID keys (`VAPID_PUBLIC`, `VAPID_PRIVATE_JWK`, `VAPID_SUBJECT`) set on **both** the Pages project and the cron Worker. Admin → *Run reminders now* triggers it manually.
* **Email (optional):** enable Cloudflare Email Routing for your domain, verify each recipient address, then add a `send_email` binding named `EMAIL` and a `MAIL_FROM` variable (an address on your domain) to the cron Worker. Users add their address in Settings. Without it, reminders still arrive by push and in the inbox.
* **Receipt scan:** camera button on Home. Uses Workers AI vision; an admin must click *Enable receipt scanning* once (accepts Meta's Llama 3.2 licence). The result is an editable draft — it is never saved automatically.
* **Bank CSV import:** Transactions → *Import CSV*. Column auto-detect (single amount or debit/credit), AI + history categories, possible duplicates unticked.
* **Trips:** travel mode with local currency default, budget and per-day allowance. **Shared budgets:** per group, owner-set.
* **Extra lock (optional):** put Cloudflare Access (Zero Trust, free for ≤50 users) in front of `expense.scopule.com` → Add application → Self-hosted → allow only your family's emails. Keep `/manifest.webmanifest`, `/sw.js`, `/icon*.png` unprotected via a Bypass policy so the installed app keeps working.
* **WhatsApp:** deliberately not included. Only Meta's paid Business API may initiate messages; unofficial libraries risk banning the number.
