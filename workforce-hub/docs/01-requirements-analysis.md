# 01 · Requirements analysis, open decisions and suggestions

> **Revision (scope change):** the product owner decided the app will **not connect to DTiQ infrastructure**
> and will be hosted as static files in an S3 bucket. Decisions D1 (Entra), D3 (RDS sizing) and the
> NestJS/PostgreSQL/Cognito/SES recommendations in section 4 are **superseded** by
> `02-product-plan.md`, which describes the standalone, browser-local architecture actually built.

## 1. Scope read-back

DTiQ Workforce Hub is a multi-country workforce platform: scheduling (Shifts-style),
leave/PTO, holidays, attendance, availability, swaps/open shifts, reporting, M365 integration,
all behind department-scoped RBAC. Thirty sections of the brief reduce to **six capability
clusters**, which drive the phase plan:

| Cluster | Brief sections | Core risk |
|---|---|---|
| Identity & access | 3, 4, 5, 23 | Scope-aware authorization enforced server-side |
| People & org | 4, 6, 26F/G | Time-zone / holiday-calendar / policy assignment per person |
| Scheduling | 7, 8, 16, 26A–E | Time-zone/DST correctness; coverage ≠ overlap |
| Leave & holidays | 9, 10 | Atomic, immutable, auditable balance ledger |
| Attendance & status | 11, 12, 13 | Never mutate recorded timestamps; privacy |
| Platform | 14, 15, 17–19, 22, 25, 28 | Integrations, reporting, ops cost |

## 2. Business decisions that are still open (need an owner)

These change schema or workflow, so they must be answered before the phase that depends on them.

| # | Decision | Needed by | Default I will build with |
|---|---|---|---|
| D1 | Entra tenant ID, app registration owner, group→role mapping source (security groups vs app roles) | Phase 1 | Entra **app roles + group claims**, configurable mapping table |
| D2 | Are external/contractor users in scope (local auth)? | Phase 1 | **Off.** Entra B2B guests only; no password DB |
| D3 | Org size & growth (drives RDS sizing, Lambda vs container) | Phase 1 | ≤ 2,000 employees, ≤ 300 concurrent |
| D4 | Leave year: calendar vs anniversary vs per-country | Phase 3 | Per-policy leave year start, calendar default |
| D5 | Accrual method per country (upfront, monthly, per hour worked) | Phase 3 | Policy-defined; upfront + monthly supported |
| D6 | Do pay/premium calculations belong here, or only export to payroll? | Phase 4 | **Export only**; no pay calc in v1 |
| D7 | Holiday data source (Nager.Date vs Calendarific vs manual) and who reviews yearly | Phase 3 | Provider adapter + mandatory admin review/lock |
| D8 | Medical leave handling: reason text stored or only "restricted" flag? | Phase 3 | Store category only; free-text visible to HR only |
| D9 | Data residency (EU staff in Poland/UK → GDPR; Sri Lanka PDPA; Philippines DPA; Australia Privacy Act) | Phase 1 | Single region `eu-west-1`/`us-east-1` pending legal; PII minimization |
| D10 | Works-council / labour-law constraints for Poland, UK, Australia (rest, max hours) | Phase 2 | Rest/hour rules fully configurable per policy; no legal defaults shipped |
| D11 | Retention periods per record type | Phase 6 | Configurable; no default deletion |
| D12 | Who may use Grok, on which data, which plan/key owner | Phase 5 | Integration is **off**, disabled for all data classes until an admin opts in |
| D13 | Production go-live sign-off owner ("do not deploy without approval") | Phase 6 | Manual approval gate in CI/CD |

## 3. Dependencies & assumptions

* Entra ID app registration (redirect URIs per environment), optional Graph permissions
  (Calendars.ReadWrite, User.Read.All, Group.Read.All) — **not assumed granted**; every Graph feature
  is feature-flagged and degrades gracefully.
* An AWS account/organisation with separate dev/staging/prod accounts (or at minimum separate VPCs).
* SES production access (out of sandbox) and a verified sending domain.
* DTiQ logo asset (SVG) — the repo has none; the UI ships a typographic placeholder wordmark
  clearly marked for replacement.
* The Microsoft Teams Shifts screenshot referenced in the brief was **not attached** to this session; the
  scheduling UI spec is derived from the written description. Provide it and I will diff the spec.

## 4. Suggestions beyond the brief (recommended)

1. **Coverage-first scheduling model** — staffing requirement *intervals* are first-class
   (`ShiftRequirement`), so "5 agents at 8–4" is valid and gaps are computed per 15-min slot.
2. **Effective-dated assignments** — role, team, manager, policy and calendar assignments all carry
   `valid_from/valid_to`. Past schedules/balances remain reproducible after a reorg.
3. **Append-only ledgers** — leave balances and audit logs are insert-only tables enforced by DB
   triggers/privileges; "balance" is a derived view.
4. **Policy simulator** — before publishing a rule change (staffing, leave, rest), show which
   existing schedules/requests it would affect.
5. **Follow-the-sun handoff view** — global calendar band showing which region is "on" now.
6. **Data-class tagging** on every API field (`public | team | manager | hr | medical`) so global
   calendars/reports/AI integrations cannot leak restricted fields by construction.
7. **Break-glass access** for Super Admin: time-boxed, requires justification, alerts security, audited.
8. **Calendar feed tokens** (ICS) are per-user, revocable, and expose shifts only (no leave reasons).
9. **Idempotency keys** on every mutating endpoint that a retry could duplicate (clock-in, approvals).
10. **Offline-tolerant clock-in** on the PWA: queue the event with its *client timestamp* and flag it as
    "late-synced"; server stores both client and server times (never silently rewritten).
11. **Fairness ledger** — a per-employee rolling count of nights/weekends/holidays powering both the
    scheduling assistant and the fairness report.
12. **Pluggable AI gateway** (Grok first) with a data-class allow-list, PII redaction, per-call audit,
    and a kill switch. See `docs/07-grok-integration.md`.

## 5. Explicit non-goals (v1)

Payroll calculation, screenshots/keystroke/location monitoring, automated employment decisions
(everything AI/rules-generated is a *proposal* needing human publish), a custom password database.
