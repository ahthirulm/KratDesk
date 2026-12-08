#!/usr/bin/env bash
# Logical backup of the database. Keeps 14 local copies; uploads to S3 when BACKUP_S3_URI is set.
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . deploy/aws/.env; set +a
DIR="${BACKUP_DIR:-/var/backups/workforce-hub}"; mkdir -p "$DIR"; chmod 700 "$DIR"
F="$DIR/workforce-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
docker compose -f deploy/aws/docker-compose.yml --env-file deploy/aws/.env exec -T db pg_dump -U workforce --no-owner workforce | gzip > "$F"
gzip -t "$F"; echo "wrote $F ($(du -h "$F" | cut -f1))"
if [ -n "${BACKUP_S3_URI:-}" ]; then aws s3 cp "$F" "${BACKUP_S3_URI%/}/$(basename "$F")" --sse AES256 --only-show-errors && echo "uploaded to $BACKUP_S3_URI"; fi
ls -1t "$DIR"/workforce-*.sql.gz | tail -n +15 | xargs -r rm --
