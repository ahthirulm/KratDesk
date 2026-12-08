#!/usr/bin/env bash
# Usage: BUCKET=my-bucket [DISTRIBUTION_ID=E123...] [AWS_PROFILE=...] npm run deploy:s3
# Deploys the compiled static site only. Never run against production without explicit approval.
set -euo pipefail
: "${BUCKET:?Set BUCKET to the target S3 bucket name}"
npm run build
# Hashed assets: cache for a year. index.html: always revalidate.
aws s3 sync dist/ "s3://$BUCKET/" --delete --exclude index.html --cache-control "public,max-age=31536000,immutable"
aws s3 cp dist/index.html "s3://$BUCKET/index.html" --cache-control "no-cache" --content-type "text/html; charset=utf-8"
if [ -n "${DISTRIBUTION_ID:-}" ]; then aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths "/index.html" >/dev/null; fi
echo "Deployed to s3://$BUCKET"
