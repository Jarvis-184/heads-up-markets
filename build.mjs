import { build } from 'esbuild'; import fs from 'node:fs';
const api = process.env.API_BASE || '';
fs.mkdirSync('dist', { recursive: true });
await build({ entryPoints: ['src/app.js'], bundle: true, outfile: 'dist/app.js', format: 'iife', target: 'es2020', minify: true, define: { __API__: JSON.stringify(api) } });
if (fs.existsSync('public')) fs.cpSync('public', 'dist', { recursive: true });
fs.writeFileSync('dist/index.html', '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Heads Up Markets</title></head><body style="background:#000;color:#6f6;font-family:monospace"><p>Heads Up Markets runs on your Even G2 glasses. Open it from the Even Realities app.</p><script src="app.js"></script></body></html>');
console.log('built, API_BASE=' + JSON.stringify(api));
