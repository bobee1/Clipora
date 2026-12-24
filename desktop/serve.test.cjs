// Checks of the desktop app's file server (node --test serve.test.cjs): it answers only app://clipora/ addresses,
// only with files inside the editor's folder, with the website's headers and the right types.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fileFor, respond } = require('./serve.cjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clipora-serve-'));
fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>Clipora</title>');
fs.mkdirSync(path.join(root, 'assets'));
fs.writeFileSync(path.join(root, 'assets', 'a.wasm'), Buffer.from([0, 97, 115, 109]));
fs.mkdirSync(path.join(root, 'legal'));
fs.writeFileSync(path.join(root, 'legal', 'terms.html'), 'terms');
fs.writeFileSync(path.join(os.tmpdir(), 'clipora-secret.txt'), 'secret');

test('maps addresses to files inside the folder', () => {
  assert.equal(fileFor(root, 'app://clipora/'), path.join(root, 'index.html'));
  assert.equal(fileFor(root, 'app://clipora/assets/a.wasm?x=1#y'), path.join(root, 'assets', 'a.wasm'));
  assert.equal(fileFor(root, 'app://clipora/legal/terms'), path.join(root, 'legal', 'terms.html'));
});

test('refuses other hosts, schemes and paths that leave the folder', () => {
  assert.equal(fileFor(root, 'app://other/index.html'), null);
  assert.equal(fileFor(root, 'https://clipora/index.html'), null);
  // the address parser folds %2e%2e away, so this one stays inside the folder
  assert.equal(fileFor(root, 'app://clipora/%2e%2e/clipora-secret.txt'), path.join(root, 'clipora-secret.txt'));
  assert.equal(fileFor(root, 'app://clipora/..%2fclipora-secret.txt'), null);
  assert.equal(fileFor(root, 'app://clipora/assets/%00a.wasm'), null);
  assert.equal(fileFor(root, 'app://clipora/%E0%A4%A'), null);
});

test('answers with the files, their types and the website headers', async () => {
  const r = await respond(root, new Request('app://clipora/'));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(r.headers.get('cross-origin-embedder-policy'), 'credentialless');
  assert.match(await r.text(), /Clipora/);
  const w = await respond(root, new Request('app://clipora/assets/a.wasm'));
  assert.equal(w.headers.get('content-type'), 'application/wasm');
  assert.equal((await w.arrayBuffer()).byteLength, 4);
  const h = await respond(root, new Request('app://clipora/assets/a.wasm', { method: 'HEAD' }));
  assert.equal(h.status, 200);
  assert.equal(h.headers.get('content-length'), '4');
});

test('says not found for missing files and folders', async () => {
  assert.equal((await respond(root, new Request('app://clipora/nope.js'))).status, 404);
  assert.equal((await respond(root, new Request('app://clipora/assets'))).status, 404);
  assert.equal((await respond(root, new Request('app://clipora/%2e%2e/clipora-secret.txt'))).status, 404);
});
