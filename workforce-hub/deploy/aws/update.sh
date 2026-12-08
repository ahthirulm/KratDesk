#!/usr/bin/env bash
# Build and (re)start the stack. Safe to re-run; takes a backup first when one is already configured.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f deploy/aws/.env ] || { echo "Create deploy/aws/.env first (see .env.example)"; exit 1; }
C="docker compose -f deploy/aws/docker-compose.yml --env-file deploy/aws/.env"
if $C ps --status running 2>/dev/null | grep -q db; then deploy/aws/backup.sh || echo "WARNING: pre-update backup failed"; fi
$C up -d --build
sleep 5; $C ps
curl -fsS "https://$(grep ^DOMAIN= deploy/aws/.env | cut -d= -f2 | cut -d' ' -f1)/api/health" && echo " healthy"
