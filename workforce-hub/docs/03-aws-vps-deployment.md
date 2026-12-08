# 03 · Self-hosting on an AWS VPS

The self-hosted build runs the **same business logic** as the browser build, but on a Node server with PostgreSQL.
Permissions are therefore enforced on the server (the browser can no longer bypass them), data is shared by everyone,
and sessions are opaque HttpOnly cookies.

```
Internet ──443──> Caddy (auto HTTPS) ──> api (Node, :3000) ──> Postgres 16 (private network, no published port)
                                            └─ serves the built web app + /api/rpc
```

## 1. What to buy

| Option | Size | ≈ Cost | Notes |
|---|---|---|---|
| **Lightsail Linux** (simplest) | 2 GB RAM / 2 vCPU / 60 GB | ~$12/mo (static IP included) | Recommended start; up to a few hundred users |
| EC2 `t4g.small` + 30 GB gp3 + Elastic IP | 2 GB | ~$15–18/mo | More control; ARM, the Docker images are multi-arch |
| 1 GB plans | 1 GB | ~$5–7/mo | Works for a pilot; keep the 1 GB swap that bootstrap adds |

Region: pick the one closest to most staff (data residency is a legal decision; see requirements D9).
Prices are approximate and change; check the AWS pricing page.

## 2. Deploy

1. Create an Ubuntu 22.04/24.04 instance with a **static/Elastic IP**. Firewall (Lightsail networking or EC2 security group): allow **22 (your IP only), 80, 443**. Nothing else.
2. DNS: point an A record (e.g. `workforce.yourco.com`) at the IP. No domain yet? Use `<ip-with-dashes>.sslip.io`, e.g. `3-120-10-5.sslip.io`.
3. SSH in, then:
   ```bash
   sudo apt-get update && sudo apt-get install -y git
   sudo git clone https://github.com/ahthirulm/KratDesk /opt/KratDesk && cd /opt/KratDesk/workforce-hub
   sudo bash deploy/aws/bootstrap-ubuntu.sh
   ```
4. Configure secrets (never commit them):
   ```bash
   cd /opt/KratDesk/workforce-hub/deploy/aws && sudo cp .env.example .env && sudo chmod 600 .env
   # set DOMAIN, then generate and paste: DB_PASSWORD (openssl rand -hex 24), APP_SECRET (openssl rand -hex 32), SETUP_CODE (openssl rand -hex 8)
   ```
5. Start it:
   ```bash
   cd /opt/KratDesk/workforce-hub && sudo deploy/aws/update.sh
   ```
6. Open `https://<your domain>`, enter the **setup code**, create the first Super Administrator. Then **delete `SETUP_CODE`** from `.env` and re-run `update.sh` (setup is then impossible).

## 3. Security model (what is and isn't protected)

* Authorization runs **on the server** with the caller identified from the session cookie, never from request data.
  A deny-by-default function table (`server/rpc.ts`) rejects anything unclassified; a test fails if a new service function isn't classified.
* Cookies: `HttpOnly; Secure; SameSite=Strict`; only a SHA-256 hash of the token is stored; 12 h absolute + org idle timeout; logout destroys it server-side.
* CSRF: SameSite=Strict + required `X-WH` header + JSON content type + Origin check against `PUBLIC_ORIGIN`.
* Rate limits: 10 sign-in attempts/min/IP, 600 requests/min/IP; account lockout after 5 failures (15 min).
* The database has triggers that make the **audit log and leave ledger append-only**, even for a compromised app (the app cannot edit history; someone with DB superuser access still can drop triggers, which is why off-box backups matter).
* The Grok API key is stored AES-GCM encrypted with `APP_SECRET`; calls are made by the server. **Back up `.env` separately** (password manager): without `APP_SECRET` the key must be re-entered.
* Not built: SSO/MFA, email delivery (no password reset by email: an admin resets passwords), IP allow-listing. Put the host behind a VPN/allow-list in the firewall if you want to restrict access.
* Postgres has no published port; access it with `docker compose exec db psql -U workforce workforce`.

## 4. Backups and restore

* `deploy/aws/backup.sh` writes a verified gzip `pg_dump` to `/var/backups/workforce-hub` (keeps 14) and uploads to `BACKUP_S3_URI` with SSE if set.
* Schedule it: copy `deploy/aws/cron.example` to `/etc/cron.d/workforce-hub`.
* S3: create a private bucket, block public access, enable versioning and a 30–90 day lifecycle rule. Attach `deploy/aws/iam-backup-policy.json` (put-only, least privilege) to an instance role (preferred) or IAM user; replace `YOUR-BUCKET`.
* Restore: `sudo deploy/aws/restore.sh /var/backups/workforce-hub/<file>.sql.gz` (type RESTORE to confirm).
* **Run a restore drill** on a scratch instance before relying on it. Verified in development: dump → restore into an empty database preserved all rows and the append-only triggers.
* Also snapshot the instance (Lightsail/EBS) weekly for faster whole-machine recovery.

## 5. Operations

| Task | Command |
|---|---|
| Update to latest code | `cd /opt/KratDesk && sudo git pull && cd workforce-hub && sudo deploy/aws/update.sh` |
| Logs (JSON lines; no passwords/tokens logged) | `docker compose -f deploy/aws/docker-compose.yml logs -f api` |
| Health | `curl https://<domain>/api/health` → `{"ok":true}`; point an uptime monitor (e.g. UptimeRobot, Route 53 health check) at it |
| Rollback | `git checkout <previous commit>` then `update.sh` (schema migrations are additive); restore a backup only if data is damaged |
| Rotate `APP_SECRET` | Change it, restart, re-enter the Grok key in Settings |
| Disk | `df -h`; the database is small (documents), the main growth is the audit log |

Schema migrations run automatically at API start under a Postgres advisory lock.

## 6. Moving existing browser-only data

The browser build's data lives in each user's IndexedDB and has **no import path** to the server. Treat the server as a fresh start: recreate departments, teams and people. (A bulk-import tool is a sensible follow-up.)

## 7. Verification status

Tested for real in development: 10 integration tests against PostgreSQL 16 (auth, cookie sessions, authorization, append-only triggers,
concurrent audit sequencing, concurrent leave approval, rate limiting), an end-to-end browser run (setup code → sign-in → reload keeps session → audit → sign-out)
against the bundled server, and a dump/restore round trip.
**Not verified:** the Docker image build and Caddy certificate issuance (no Docker daemon or public DNS in the build environment). Run `update.sh` on the real server and check `/api/health` and the certificate before announcing it.
