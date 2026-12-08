#!/usr/bin/env bash
# Restore a backup into the running database. DESTRUCTIVE: replaces all current data.
# Usage: deploy/aws/restore.sh /path/to/workforce-....sql.gz
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f "${1:-}" ] || { echo "usage: $0 backup.sql.gz"; exit 1; }
read -r -p "This REPLACES all data in the database. Type RESTORE to continue: " a; [ "$a" = RESTORE ] || exit 1
C="docker compose -f deploy/aws/docker-compose.yml --env-file deploy/aws/.env"
$C stop api
$C exec -T db psql -U workforce -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS workforce WITH (FORCE)" -c "CREATE DATABASE workforce OWNER workforce"
gunzip -c "$1" | $C exec -T db psql -U workforce -d workforce -v ON_ERROR_STOP=1 -q
$C start api && echo "restored"
