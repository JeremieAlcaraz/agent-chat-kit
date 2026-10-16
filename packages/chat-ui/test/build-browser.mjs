import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const outdir = join(tmpdir(), 'sdk43-browser');
await mkdir(outdir, { recursive: true });
await build({ entryPoints: ['test/browser.tsx'], bundle: true, platform: 'browser', format: 'esm', jsx: 'automatic', outdir, entryNames: 'preview', define: { 'process.env.NODE_ENV': '"production"' } });
await writeFile(join(outdir, 'index.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat UI verification</title><link rel="stylesheet" href="./preview.css"><style>body{margin:0;background:#f1f5f9;color:#172033;font-family:system-ui,sans-serif}button{font:inherit;padding:.5rem .75rem;cursor:pointer}button:focus-visible{outline:3px solid #4338ca;outline-offset:3px}</style><body><div id="root"></div><script type="module" src="./preview.js"></script></body></html>');
console.log(`Built synthetic browser fixture: ${outdir}`);
