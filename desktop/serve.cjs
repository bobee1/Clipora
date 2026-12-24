// Answers the desktop window's requests for app://clipora/... from the editor's files in ./app, with the same
// headers the website sends (cross-origin isolation, so the AI tools can use every processor core). Kept apart from
// main.cjs so it can be checked without Electron.
const fs = require('node:fs');
const path = require('node:path');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.cube': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.tflite': 'application/octet-stream',
  '.binarypb': 'application/octet-stream',
  '.data': 'application/octet-stream',
  '.onnx': 'application/octet-stream',
};

const HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

/** The file under root that an app://clipora/ address names, or null when it names none (or tries to leave root). */
function fileFor(root, url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'app:' || u.host !== 'clipora') return null;
  let rel;
  try {
    rel = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  if (rel === '/' || rel === '') rel = '/index.html';
  const full = path.resolve(root, '.' + rel);
  const base = path.resolve(root);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  // the website's host answers /legal/terms with legal/terms.html
  if (!path.extname(full) && fs.existsSync(full + '.html')) return full + '.html';
  return full;
}

/** A fetch Response for the request, for protocol.handle. */
async function respond(root, request) {
  const file = fileFor(root, request.url);
  const head = request.method === 'HEAD';
  if (!file) return new Response('Not found', { status: 404, headers: HEADERS });
  let stat;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    return new Response('Not found', { status: 404, headers: { ...HEADERS, 'Content-Type': 'text/plain' } });
  }
  if (!stat.isFile()) return new Response('Not found', { status: 404, headers: HEADERS });
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { ...HEADERS, 'Content-Type': type, 'Content-Length': String(stat.size), 'Cache-Control': 'no-cache' };
  if (head) return new Response(null, { status: 200, headers });
  return new Response(await fs.promises.readFile(file), { status: 200, headers });
}

module.exports = { fileFor, respond, TYPES, HEADERS };
