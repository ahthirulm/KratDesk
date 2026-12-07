// Builds spendwise-upload.zip for Cloudflare Pages "Upload assets" (no Git, no CLI needed).
import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { stageAssets } from './build-assets.mjs';
rmSync('dist', { recursive: true, force: true }); mkdirSync('dist');
await stageAssets('.stage'); cpSync('.stage', 'dist', { recursive: true });
await build({ entryPoints: ['server/worker.js'], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', minify: true, outfile: 'dist/_worker.js', legalComments: 'none' });
writeFileSync('dist/version.json', JSON.stringify({ v: Date.now(), version: JSON.parse(readFileSync('package.json', 'utf8')).version, built: new Date().toISOString() }));
writeFileSync('schema.sql', readdirSync('migrations').sort().map((f) => readFileSync('migrations/' + f, 'utf8').replace(/^PRAGMA.*\n/m, '')).join('\n'));
rmSync('spendwise-upload.zip', { force: true });
execFileSync('python3', ['-c', "import zipfile,os;z=zipfile.ZipFile('spendwise-upload.zip','w',zipfile.ZIP_DEFLATED)\nfor r,_,fs in os.walk('dist'):\n [z.write(os.path.join(r,f),os.path.relpath(os.path.join(r,f),'dist')) for f in fs]"]);
console.log('built spendwise-upload.zip');
