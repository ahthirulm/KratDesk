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
