# 02 · Product plan — DTiQ Workforce Hub (standalone, S3-hosted)

## 1. Architecture decision

**Constraint from the product owner:** no connection to DTiQ infrastructure; the app lives in an S3 bucket.

| Layer | Choice | Why |
|---|---|---|
| Hosting | Static files in a private S3 bucket, fronted by CloudFront (OAC) | S3 website endpoints are HTTP-only; Web Crypto (password hashing, key sealing) needs HTTPS |
| App | React 19 + TypeScript + Vite + Tailwind v4, hash routing | No server rewrite rules needed; relative asset paths work under any prefix |
| Persistence | IndexedDB in the user's browser (`src/data/store.ts`) | No backend exists; data stays on the device |
| Auth | Local accounts, PBKDF2-SHA256 (310k iterations), lockout after 5 failures, idle sign-out | No Entra/Cognito by decision |
| Authorization | Deny-by-default, scope-aware engine (`src/core/permissions.ts`) enforced in the **service layer** (`src/data/service.ts`), UI only mirrors it | Single choke point; unit-tested |
| Audit | Hash-chained append-only log, verified on view | Tamper-*evident* |
| Secrets | Grok key sealed with a non-extractable device AES-GCM key; excluded from backups and audit | See limits below |

### Honest limits of a no-backend design (read before relying on it)

1. **Data is per browser profile.** Two managers on two laptops do not share a schedule. Without a shared backend
   this is a single-workstation / single-operator tool, or a "export → hand over file" workflow.
2. **Authorization is not a security boundary against the device owner.** Anyone with devtools access to the browser
   profile can read or edit IndexedDB. The brief's "enforce in backend authorization" cannot be met without a backend.
   The engine is built so it can move behind an API unchanged when one exists.
3. **Hash-chain audit is tamper-evident, not tamper-proof** (someone can rebuild the chain). Keep exported backups.
4. **No email/Teams/Outlook push, no real-time multi-user availability, no background jobs** (nothing runs when the tab is closed).
5. **Grok key in a browser is exposed to that device's user**, and direct browser calls depend on xAI's CORS policy.

**Upgrade path (when you want multi-user):** swap `src/data/store.ts` for an HTTP client; `service.ts` function
signatures stay, `core/` is reused server-side. Options then: Cloudflare/AWS Lambda + Postgres, or Supabase.

## 2. Permission matrix (default roles → permissions, scope in brackets)

| Permission | Super Admin | Admin | HR Admin | Dept Manager | Team Lead | Employee | Auditor |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| schedule.view.own | ✔ | | | ✔ | ✔ | ✔ | |
| schedule.view.team | ✔ | | | | ✔ | | |
| schedule.view.department | ✔ | | | ✔ | | | |
| schedule.view.global | ✔ | ✔ | ✔ | | | | |
| schedule.create / publish | ✔ | ✔ | | ✔ / ✔ | ✔ / – | | |
| leave.request | ✔ | | | ✔ | ✔ | ✔ | |
| leave.approve | ✔ | ✔ | ✔ | ✔ | ✔ (delegated) | | |
| leave.override / balance.manage | ✔ | – / ✔ | ✔ / ✔ | | | | |
| attendance.adjust | ✔ | ✔ | ✔ | ✔ | | | |
| users.view / users.manage | ✔ | ✔ | ✔ | view | | | view |
| departments.manage / roles.manage | ✔ | dept only | | | | | |
| reports.export | ✔ | ✔ | ✔ | ✔ | | | ✔ |
| settings.manage / integrations.manage | ✔ | settings | | | | | |
| audit.view | ✔ | ✔ | ✔ | | | | ✔ |
| data.backup | ✔ | | | | | | |

Rules: assignments are effective-dated (temporary delegation) and scoped (`global | department | team | own`);
a user cannot grant a role containing a permission they do not hold (escalation guard, tested).

## 3. Navigation (permission-adaptive)

Built (v0.4.0): **Dashboard · Tasks · Schedule · Live board · Leave & PTO · Approvals · Employees · Departments · Reports · Audit & logins · Notifications · Settings** (Organization, Grok/AI, Backup).
Planned: My Schedule, Team Schedule, Global Calendar, Leave & PTO, Attendance, Availability, Shift Marketplace,
Approvals, Reports. Unbuilt modules are intentionally *not shown* — no dead buttons.

## 4. UI/UX specification

* **Palette** (solid brand colours): Navy `#0F2B4D` (chrome, text), Brand Blue `#117FC3` (primary/active),
  Orange `#F79227` (primary CTA accent, warnings), Green `#71BF44` (ok/coverage), Gray `#818B98` (neutral).
  Semantic red reserved for errors/understaffed. Dark mode swaps surfaces to navy; accents unchanged.
* **Components:** 16px-radius cards, soft navy shadow, 40px minimum control height, visible 3px focus ring,
  skip link, table captions, `prefers-reduced-motion` respected.
* **Accessibility (WCAG 2.2 AA targets):** status is never colour-only (● Active / ○ Inactive, text + icon),
  form errors use `role=alert`, all inputs labelled.
* **Scheduling grid (Phase 2), derived from the written Teams-Shifts description (screenshot was not attached):**
  sticky employee column with avatar + weekly hours, collapsible department/team/region groups, 7-day columns with
  holiday badges, colour-coded shift cards (drag/resize/copy), open-shift row, coverage strip per day with
  green/orange/red/gray heat, conflict icon only for *same-person* overlap, time-zone switch
  (viewer / employee / dept reference / UTC), virtualised rows.

## 5. Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Foundation (v0.1): branded shell, local auth, RBAC engine, org/dept/team/employee mgmt, audit chain, backup export, Grok settings, S3 deploy script, tested time-zone & coverage primitives | **Done in this change** |
| 2 | Scheduling (v0.3 — **partly done**): weekly grid modelled on Teams Shifts, shift templates, open shifts, drafts → publish with notifications, copy week, drag-to-move, conflict detection (overlap / leave / rest), clock in/out/break, manager **Live board**. **Still to do:** staffing-requirement intervals + coverage heatmap, recurring shifts, draft-vs-published diff, day/month/timeline views, swaps & open-shift requests | partly done |
| 3 | Leave (v0.2 — **done** except holidays): leave types, append-only balance ledger, requests, role-routed approvals, optional HR second stage, override with justification, in-app notifications, HR balance adjustments. **Still to do:** public-holiday calendars, accrual/carry-over rules, per-department delegation UI | partly done |
| 4 | Attendance: clock in/out/breaks, corrections, statuses, swaps, open shifts | |
| 5 | Reports + CSV/Excel/PDF export, bulk import with preview, ICS calendar export, rules-based schedule assistant, backup **import**, Grok-assisted summaries | |
| 6 | Hardening: a11y audit, perf (virtualisation), e2e tests, CloudFront/OAC IaC, DR drill | |

Dropped by the architecture change: Entra SSO/SCIM, Teams/Outlook/Graph push, SES email, server-side notifications,
RDS. In-app and browser notifications and `.ics` export remain feasible.

## 6. Cost-conscious S3 deployment

* Bucket: private, Block Public Access ON, SSE-S3, versioning ON (rollback = restore previous object versions).
* CloudFront with Origin Access Control, TLS 1.2+, HTTP→HTTPS redirect, response-headers policy
  (HSTS, `X-Content-Type-Options`, `Referrer-Policy`, frame-ancestors none). Page CSP is already in `index.html`
  (`connect-src` allows only self and `api.x.ai`).
* Deploy: `BUCKET=… DISTRIBUTION_ID=… npm run deploy:s3` (hashed assets cached 1 year, `index.html` no-cache).
* Expected cost: a few cents to low dollars/month. Use your own AWS account, not DTiQ's.
* **Production deploys require explicit approval.**

## 7. Key risks and mitigations

| Risk | Mitigation |
|---|---|
| Data loss (browser storage cleared) | Export backup in Settings; `navigator.storage.persist()` planned; backup import in Phase 5 |
| Local data tampering | Audit hash chain; limits documented; move to backend for real enforcement |
| Weak passwords | 12-char minimum, PBKDF2 310k, lockout, idle timeout |
| XSS stealing session/key | Strict CSP, React escaping, no `dangerouslySetInnerHTML`, no third-party scripts |
| Privilege escalation | Service-layer checks + escalation guard (tested) |
| PII exposure | Data minimisation; backups exclude credentials; leave reasons HR-only by design |
| AI data leakage | Grok disabled by default; per-data-class allow-list; names pseudonymised; leave reasons never with names; human review required |
| DST/overnight errors | Elapsed-time calculation tested across US spring-forward/fall-back |
| HTTP hosting breaks crypto | Login page warns; use CloudFront |

## 8. Grok (xAI) integration

Settings → *Grok (xAI) integration* (requires `integrations.manage`): enable flag, HTTPS base URL (default
`https://api.x.ai/v1`), model id, sealed API key, **data-class allow-list**, name pseudonymisation, test-connection,
and audit entries for every change/test. Nothing calls Grok yet; Phase 5 features (schedule summaries, leave trends,
staffing suggestions) will go through one gateway function that enforces these settings and returns *proposals only*.
Ship a small proxy before using real employee data so the key is not in the browser.

## 9. Open questions for you

1. Single-operator (one browser) acceptable, or do you need multi-user sharing? That decides whether a backend is added.
2. Please provide the Shifts screenshot and the official logo SVG.
3. Grok model id and who owns the xAI key.

## 10. Leave approval routing (v0.2)

A request is routed to the nearest eligible tier; eligibility comes from real permissions + scope, never from a stored list:

1. **Line manager** (employee's `managerId`, if they hold `leave.approve` over the employee)
2. **Team lead(s)** with a team-scoped `leave.approve` for one of the employee's teams
3. **Department manager(s)** with a department-scoped grant
4. **HR / Administrator** (global `leave.approve`) — used when nobody local exists (e.g. a manager's own leave) or as the second stage

Rules: nobody approves their own request; inactive users and expired delegations are skipped; leave types can require
an **HR second stage**; HR/Super Admin outside the chain may **override**, which needs a written justification; two
people deciding at once cannot both succeed (single-transaction version check); medical-type reasons are visible only to
the employee and HR. Every step writes a plain-language audit entry and an in-app notification.

## 11. Audit & login history (v0.2)

* **Activity log:** one sentence per event ("Mo Manager — Approved Bob Builder's Annual Leave request (3 day(s), …)"), category chips, search, date range, expandable before→after changes, CSV export.
* **Login history:** every sign-in, failure, lock-out, blocked attempt, sign-out and idle timeout with browser/OS/time zone, per-person last sign-in, 7-day tiles, CSV export.
* Hash-chain integrity check shown on the page.

## 12. Schedule grid and Live board (v0.3)

**Schedule** (modelled on the supplied Teams Shifts screenshot): weeks navigated with Today / ◀ ▶; people grouped by team
(collapsible) with weekly hours and member counts; an *Open shifts* row per team; colour-coded shift cards using the brand
palette; approved leave as grey "All day" cards (restricted types show only "Leave"); ⚠ markers plus a conflicts list;
per-day headcount and hours; sticky people column; search and team filter. Managers click a cell to add a shift (templates,
overnight shifts, "save as template"), drag a card to move it, copy the week forward and publish drafts. Employees only see
**published** shifts for themselves; drafts are visible only to people who can edit that team/department.
Times are shown in each person's own time zone; hours are real elapsed time (DST-correct).

**Conflicts** are real problems only: the same person double-booked, a shift on approved leave, or less than 8h rest.
Many people on the same hours is normal coverage and is *not* flagged.

**Live board** (managers: anyone with team/department/global schedule view): one screen, six lanes refreshed every 30s —
Online & working · On break · Should be working (late / not clocked in) · Starting soon · On leave · Off shift — with local
time per person, current/next shift, "since" time and flags (Not clocked in, Missing clock-out, Long break). Clocking in is
the source of truth for "online"; it is never inferred. Scope follows permissions: a manager sees only their people, and
leave appears only as "On leave" (no type or reason).

## 13. Task tracker (v0.4)

**Purpose:** record what each person is working on, with priority, deadline and status; let managers, team leads and
(optionally) colleagues assign work; let managers re-prioritise quickly; allow private tasks.

**Everything is configurable** (Settings → Task tracker, needs `tasks.settings`): priority levels (name, colour, order — top is
most important), statuses (name, colour, type: Not started / In progress / Blocked / Done), colleague assignment on/off and
scope (team / department / company), acceptance requirement, the highest priority a colleague may set, private tasks on/off,
whether managers see a hidden "private task" placeholder, teammate visibility, and whether assignees may edit priority
and deadline themselves. The config can't strand existing tasks or remove the last Not-started/In-progress/Done status.

**Who can do what** (one pure function, `core/tasks.ts`, enforced in the service layer):

| Action | Assignee | Creator | Manager / team lead in scope | Colleague |
|---|---|---|---|---|
| See details | ✔ | ✔ | ✔ (not private) | only if shared / teammate option |
| Change status | ✔ | ✔ | ✔ | – |
| Change priority & deadline | own tasks, or if config allows; otherwise **Request change** | ✔ | ✔ | – |
| Reassign / edit title / delete | – | ✔ | ✔ | – |
| Make private | on self-created tasks | ✔ | – | – |

**Assigning:** managers/team leads with `tasks.assign` assign within their scope immediately. Colleagues (if enabled)
create a **request**: capped priority, waits in the assignee's *Requests* tab until accepted or declined with a reason.

**Re-prioritising (the "Andrew" case):** *Team workload* shows each person's open / urgent / overdue / blocked counts and a
load bar; selecting a person lists their tasks sorted by priority then deadline, with inline priority and deadline editing,
a one-click **Make urgent**, and bulk set-priority / set-deadline over multiple tasks. Every change is recorded in the task's
activity history, notifies the assignee, and appears as a sentence in the audit log.

**Privacy:** a private task is visible only to the assignee, creator and anyone it is explicitly shared with. Managers
see "N private (details hidden)" in the workload counts — never the title, priority or deadline. Private task titles are
never written to the audit log or notifications to others.

**Integrity:** version checks stop two people overwriting each other; deadlines show Overdue / Due today / Due tomorrow;
accepted-state changes require acceptance first.
