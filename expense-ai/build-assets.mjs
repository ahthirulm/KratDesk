// Stages public/ into a fast production folder: JS bundled + code-split + minified (hashed chunks), CSS minified.
import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';
export async function stageAssets(out) {
  rmSync(out, { recursive: true, force: true });
  cpSync('public', out, { recursive: true }); rmSync(out + '/js', { recursive: true, force: true });
  await build({ entryPoints: { main: 'public/js/main.js' }, bundle: true, splitting: true, format: 'esm', minify: true, target: 'es2022', outdir: out + '/js', entryNames: '[name]', chunkNames: 'c-[hash]', legalComments: 'none' });
  await build({ entryPoints: ['public/styles.css'], minify: true, outfile: out + '/styles.css', allowOverwrite: true, legalComments: 'none' });
}
