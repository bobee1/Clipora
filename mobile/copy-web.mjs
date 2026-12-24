// Copies the built editor (apps/web/dist, made by `npm run build` at the repo root) into mobile/www, which the
// Android app serves to its window (Capacitor copies www into the Android project). The models folder, if a deploy placed one, stays out: the AI tools download
// their models on first use, or from the storage set in Settings > AI models.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const from = path.resolve(process.env.CLIPORA_WEB_DIST || path.join(here, '../apps/web/dist'));
const to = path.join(here, 'www');
if (!fs.existsSync(path.join(from, 'index.html'))) {
  console.error(`No built editor at ${from}. Run "npm ci && npm run build" at the repo root first.`);
  process.exit(1);
}
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true, filter: (src) => path.relative(from, src).split(path.sep)[0] !== 'models' });
let n = 0;
let bytes = 0;
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else {
      n++;
      bytes += fs.statSync(p).size;
    }
  }
};
walk(to);
console.log(`Copied the editor: ${n} files, ${(bytes / 1048576).toFixed(1)} MB, into ${to}`);
