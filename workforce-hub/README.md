# DTiQ Workforce Hub

Standalone, static workforce-management app (React + TypeScript + Vite + Tailwind). Data is stored in the browser
(IndexedDB); nothing connects to DTiQ systems. See `docs/02-product-plan.md` for architecture, limits and roadmap.

```bash
npm install
npm run dev        # local development (http://localhost:5173)
npm test           # unit + service tests
npm run build      # static output in dist/
BUCKET=my-bucket npm run deploy:s3   # upload to S3 (needs AWS CLI credentials)
```

First visit shows a one-time setup screen that creates the Super Administrator. Serve over HTTPS (CloudFront) in production.

## Version 0.2.0

Official DTiQ logo and brand palette, animated UI, leave requests routed to the right approver (manager → team lead →
department manager → HR/admin, optional HR second stage), approvals queue, in-app notifications, readable audit log and
login history, scoped reports with CSV export. See `docs/02-product-plan.md` sections 10–11.

## Version 0.3.0

Teams-style weekly **Schedule** grid (open shifts, templates, drag to move, copy week, publish, conflict detection),
**clock in/out/break**, and a manager **Live board** showing who is online, on shift, late, on break, on leave or off shift.

## Version 0.4.0

**Task tracker:** assign and track work with configurable priorities and statuses, colleague requests with accept/decline,
private tasks, change requests, and a manager workload view with inline and bulk re-prioritising. See `docs/02-product-plan.md` §13.

## Self-hosting (AWS VPS)

`npm run build:selfhost` builds the server-backed web app (`VITE_BACKEND=remote`) and bundles the Node/PostgreSQL server.
Docker Compose + Caddy (automatic HTTPS), backups to S3 and the full runbook are in `deploy/aws/` and
[`docs/03-aws-vps-deployment.md`](docs/03-aws-vps-deployment.md). Integration tests need a real database:

```bash
TEST_DATABASE_URL=postgres://user@localhost:5432/scratch npm run test:integration   # WARNING: drops the public schema of that database
```
