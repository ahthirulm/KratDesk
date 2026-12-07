// Bundles API + static files into ONE _worker.js (dist-embed/_worker.js) for API-only deploys.
import { build } from 'esbuild';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { stageAssets } from './build-assets.mjs';
await stageAssets('.stage');
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const map = {};
(function walk(d, base = '') { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p, base + '/' + f); else if (f !== '_headers') { const bin = extname(f) === '.png'; map[base + '/' + f] = { type: T[extname(f)] || 'application/octet-stream', ...(bin ? { b64: readFileSync(p).toString('base64') } : { body: readFileSync(p, 'utf8') }) }; }; } })('.stage');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
map['/version.json'] = { type: 'application/json', body: JSON.stringify({ v: Date.now(), version: pkg.version, built: new Date().toISOString() }) };   // lets open apps notice a new deployment
writeFileSync('server/assets.gen.js', 'export default ' + JSON.stringify(map) + ';');
rmSync('dist-embed', { recursive: true, force: true }); mkdirSync('dist-embed');
await build({ entryPoints: ['server/worker.embed.js'], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', minify: true, outfile: 'dist-embed/_worker.js', legalComments: 'none' });
console.log('dist-embed/_worker.js', Object.keys(map).length, 'assets');
