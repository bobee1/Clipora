// Writes apps/web/public/legal/licences.html from NOTICE.md, so the app shows the same notices the repo carries.
// Run `npm run licences` after changing NOTICE.md.
import { readFileSync, writeFileSync } from 'node:fs';

const md = readFileSync(new URL('../NOTICE.md', import.meta.url), 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/https:\/\/[^\s),]+[^\s),.;]/g, (u) => `<a href="${u}">${u}</a>`);
const out = [];
let list = false;
let pre = null; // lines of a fenced block, kept as they are (licence texts)
for (const line of md.split('\n')) {
  const close = () => list && (out.push('</ul>'), (list = false));
  if (line.startsWith('```')) {
    if (pre) { out.push(`<pre class="licence">${esc(pre.join('\n'))}</pre>`); pre = null; }
    else { close(); pre = []; }
    continue;
  }
  if (pre) { pre.push(line); continue; }
  if (/^# /.test(line)) continue;
  if (/^## /.test(line)) { close(); out.push(`<h2>${inline(line.slice(3))}</h2>`); }
  else if (/^- /.test(line)) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(line.slice(2))}</li>`); }
  else if (line.trim() === '') close();
  else { close(); out.push(`<p>${inline(line)}</p>`); }
}
if (list) out.push('</ul>');
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Licences · Clipora</title>
<link rel="icon" href="../icon.svg" type="image/svg+xml" />
<link rel="stylesheet" href="legal.css" />
</head>
<body>
<main>
<header><a href="../">Clipora</a></header>
<nav><a href="terms.html">Terms of use</a><a href="privacy.html">Privacy</a><a href="licences.html">Licences</a></nav>
<h1>Licences</h1>
<p class="updated">The open-source parts and AI models Clipora uses, with their notices. Made from Clipora's NOTICE.md.</p>
${out.join('\n')}
</main>
</body>
</html>
`;
writeFileSync(new URL('../apps/web/public/legal/licences.html', import.meta.url), html);
console.log('licences.html written');
