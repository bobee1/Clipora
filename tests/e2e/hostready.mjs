// Step 95: the built editor fits Cloudflare Pages and Workers (no file over 25 MiB, at most 20,000 files), the split
// AI engine file joins back into the real WebAssembly file, and the AI engine still starts from the parts.
// Usage: DIST_DIR=apps/web/dist node tests/e2e/hostready.mjs http://localhost:PORT/
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const BASE = process.argv[2] || 'http://localhost:8865/';
const DIST = process.env.DIST_DIR || 'apps/web/dist';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
walk(DIST);
const biggest = files.map((p) => [p, statSync(p).size]).sort((a, b) => b[1] - a[1])[0];
ok(biggest[1] <= 25 * 1024 * 1024, `no file over 25 MiB (largest ${(biggest[1] / 1048576).toFixed(1)} MiB: ${biggest[0].split('/').pop()})`);
ok(files.length <= 20000, `${files.length} files, under the 20,000 limit`);
const headers = files.find((p) => p.endsWith('/_headers'));
ok(!!headers && /\/assets\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/.test(readFileSync(headers, 'utf8')), 'the _headers file caches assets for a year');
ok(!!headers && /\/index\.html\n\s+Cache-Control: no-cache/.test(readFileSync(headers, 'utf8')), 'the _headers file keeps index.html fresh');
ok(!!headers && /\/\*\n\s+Cross-Origin-Opener-Policy: same-origin\n\s+Cross-Origin-Embedder-Policy: credentialless/.test(readFileSync(headers, 'utf8')), 'the _headers file lets the AI tools use every core (cross-origin isolation)');

ok(!!headers && /\/sw\.js\n\s+Cache-Control: no-cache/.test(readFileSync(headers, 'utf8')), 'the _headers file keeps the service worker fresh (step 122)');
const sw = files.find((p) => p.endsWith('/sw.js'));
const plan = sw ? JSON.parse(/const PLAN = (\{.*?\});\n/s.exec(readFileSync(sw, 'utf8'))?.[1] ?? 'null') : null;
const rel = new Set(files.map((p) => p.slice(DIST.replace(/\/$/, '').length + 1)));
const listed = plan ? [...plan.app, ...plan.tools] : [];
ok(!!plan && listed.length > 50 && listed.every((f) => rel.has(f.p)) && listed.every((f) => statSync(join(DIST, f.p)).size === f.s), `the service worker lists ${listed.length} files, each in the build at its size`);
ok(!!plan && plan.app.some((f) => f.p === 'index.html') && !listed.some((f) => f.p === '_headers' || f.p === 'sw.js'), 'it keeps the page and leaves out the server settings and itself');

const parts = files.filter((p) => /ort-wasm-simd-threaded\.asyncify-[^/]+\.part\d+\.wasm$/.test(p)).sort();
ok(parts.length >= 2, `the AI engine file is in ${parts.length} parts`);
const whole = files.find((p) => /ort-wasm-simd-threaded\.asyncify-[^/.]+\.wasm$/.test(p));
ok(!whole, 'the unsplit AI engine file is not in the build');
const scripts = files.filter((p) => p.endsWith('.js'));
const marked = scripts.filter((p) => /asyncify-[A-Za-z0-9_-]+\.wasm~\d+/.test(readFileSync(p, 'utf8')));
ok(marked.length >= 5, `${marked.length} AI workers name the split file with its part count`);

// Join the parts as served over HTTP, as the workers do, and check it is the real engine.
const name = parts[0].split('/').pop().replace(/\.part0\.wasm$/, '');
const got = [];
for (let i = 0; i < parts.length; i++) {
  const r = await fetch(new URL(`assets/${name}.part${i}.wasm`, BASE));
  ok(r.ok, `part ${i + 1} is served (${r.status}, ${r.headers.get('content-type')})`);
  got.push(new Uint8Array(await r.arrayBuffer()));
}
const joined = Buffer.concat(got);
ok(WebAssembly.validate(joined), `the joined ${(joined.length / 1048576).toFixed(1)} MiB file is valid WebAssembly`);
const req = createRequire(import.meta.url);
let orig = null;
try { orig = readFileSync(req.resolve('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm', { paths: ['apps/web', 'node_modules/@huggingface/transformers'] })); } catch {}
ok(orig && Buffer.compare(orig, joined) === 0, 'the joined file matches ONNX Runtime\'s own file byte for byte');

console.log(fails ? `${fails} FAILED` : 'all passed');
