// Bundles the cron Worker (daily reminders, budget alerts, monthly digest) to dist-cron/worker.js.
import { build } from 'esbuild';
await build({ entryPoints: ['cron/worker.js'], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', minify: true, outfile: 'dist-cron/worker.js', legalComments: 'none', external: ['cloudflare:email'] });
console.log('built dist-cron/worker.js');
