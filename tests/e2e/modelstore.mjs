// Step 133 check: AI models on your own storage. Settings > AI models takes a storage address (turning down ones the
// browser can't use), keeps it, checks which tools' models are there, shows the CORS policy to paste, and the AI
// tools then load their models from that storage; a model that isn't there still loads from Hugging Face. The
// storage is stood in for by https://models.test/, served from a folder in Hugging Face's layout. Model downloads are
// stopped once their address is seen, so no large file is fetched. With MODELS_DIR=<folder made by
// scripts/fetch-models.mjs --only depth,erase>, the stand-in serves the real files and 3D zoom runs on them.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];
const STORE = 'https://models.test/clipora/';
const DEPTH = 'onnx-community/depth-anything-v2-small';
const ERASE = 'andraniksargsyan/migan/migan_pipeline_v2.onnx';
const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Length, ETag' };

// What the stand-in storage holds, and whether it lets this site read it.
const held = { [`${DEPTH}/config.json`]: JSON.stringify({ model_type: 'depth_anything', stand_in: true }), [ERASE]: 'stand-in model bytes' };
const store = { cors: true, hide: new Set() };
const DIR = process.env.MODELS_DIR;
const onDisk = (rel) => DIR && !rel.includes('..') && fs.existsSync(path.join(DIR, rel)) && fs.statSync(path.join(DIR, rel)).isFile() ? path.join(DIR, rel) : null;
const seen = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.route('https://models.test/**', async (route) => {
  const u = new globalThis.URL(route.request().url());
  seen.push({ url: u.href, method: route.request().method() });
  if (!store.cors) return route.abort('accessdenied'); // the browser refuses to let the page read it, as with no CORS policy
  const rel = decodeURIComponent(u.pathname.replace(/^\/clipora\//, ''));
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-methods': 'GET, HEAD', 'access-control-allow-headers': '*' } });
  if (held[rel] !== undefined && !store.hide.has(rel) && !onDisk(rel)) return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': rel.endsWith('.json') ? 'application/json' : 'application/octet-stream' }, body: held[rel] });
  const file = !store.hide.has(rel) && onDisk(rel);
  if (file) return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': rel.endsWith('.json') ? 'application/json' : 'application/octet-stream' }, body: fs.readFileSync(file) });
  // anything else, like the model's other files, is noted and not sent: the run stops there
  return route.fulfill({ status: 404, headers: CORS, body: 'Not found' });
});
const hub = [];
await ctx.route('https://huggingface.co/**', (route) => { hub.push(route.request().url()); return route.fulfill({ status: 404, body: 'stopped by the check' }); });
const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|CORS|models\.test|huggingface|depth|remove/i.test(m.text()) && errs.push('console: ' + m.text()));
const wait = (ms) => page.waitForTimeout(ms);
const S = page.locator('section[aria-label="AI models"]');
const openSettings = async () => {
  await page.click('[aria-label="Settings"]');
  await S.waitFor({ timeout: 10000 });
  await S.scrollIntoViewIfNeeded();
};
const closeSettings = () => page.keyboard.press('Escape');

const newProject = async () => {
  await page.waitForSelector('text=Create a new video');
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
};
await page.goto(URL);
await newProject();

// 1. Settings > AI models: by default the models come from Hugging Face.
await openSettings();
ok(/Models load from Hugging Face/.test(await S.locator('[data-testid=models-from]').textContent()), 'Settings > AI models says the models load from Hugging Face');
const input = S.getByLabel('Your storage address');
const use = S.getByRole('button', { name: 'Use this storage' });
ok(await use.isDisabled(), 'Use this storage waits for an address');

// 2. Addresses the browser couldn't use are turned down, with the reason.
for (const [bad, why] of [['pub-12ab.r2.dev', /isn’t a web address/], ['http://models.example.com/', /start with https/]]) {
  await input.fill(bad);
  await use.click();
  ok(why.test((await S.locator('[role=alert]').textContent().catch(() => '')) || ''), `"${bad}" is turned down with the reason`);
}
ok((await page.evaluate(() => localStorage.getItem('clipora.modelsUrl'))) === null, 'and nothing is kept');

// 3. A good address is kept, and Clipora checks which models are there.
await input.fill('  https://models.test/clipora  ');
await use.click();
await S.locator('[data-testid=models-check]').waitFor({ timeout: 30000 });
ok((await page.evaluate(() => localStorage.getItem('clipora.modelsUrl'))) === STORE, 'the address is kept in this browser, ending in a slash');
ok((await input.inputValue()) === STORE, 'the box shows the cleaned-up address');
ok(new RegExp(`Models load from your storage at ${STORE.replace(/[./]/g, '\\$&')}`).test(await S.locator('[data-testid=models-from]').textContent()), 'and says the models now load from your storage');
const rows = async () => S.locator('[data-testid=models-check] li').evaluateAll((ls) => ls.map((l) => [l.children[0].textContent, l.children[1].textContent]));
let list = await rows();
const row = (name) => list.find((r) => r[0] === name)?.[1] ?? '';
ok(list.length === 11, `the check lists every AI tool (${list.length})`);
ok(row('3D zoom for photos') === 'In your storage' && row('AI remove') === 'In your storage', '3D zoom and AI remove are in the storage');
ok(/Not there yet/.test(row('Auto captions, lyrics and transcript')) && /Not there yet/.test(row('Smart cutout')), 'the others say they load from Hugging Face until added');
ok(/^0 of \d+ in your storage$/.test(row('Translating captions, one model per language pair')), `the translation pairs are counted (${row('Translating captions, one model per language pair')})`);
ok(/^2 of 11 models are in your storage/.test(await S.locator('[data-testid=models-check] b').textContent()), 'the summary says 2 of 11 are there');
ok(seen.some((s) => s.url === `${STORE}${ERASE}` && s.method === 'HEAD'), 'large model files are checked without downloading them');
ok(hub.length === 0, 'the check asks Hugging Face nothing');

// 4. The CORS policy to paste names this site.
await S.getByRole('button', { name: /Show the storage’s CORS policy/ }).click();
const pol = JSON.parse(await S.locator('[data-testid=models-cors]').textContent());
ok(pol[0].AllowedOrigins[0] === new globalThis.URL(URL).origin && pol[0].AllowedMethods.join() === 'GET,HEAD', `the CORS policy allows this site to read (${pol[0].AllowedOrigins[0]})`);

// 5. Storage that won't let this site read it is reported as such.
store.cors = false;
await S.getByRole('button', { name: 'Check what’s there' }).click();
await page.waitForFunction(() => /can’t read your storage/.test(document.querySelector('[data-testid=models-check] b')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
list = await rows();
ok(list.every((r) => /Can’t be read/.test(r[1])), 'a storage without CORS shows every tool as unreadable, and says to check public access and CORS');
store.cors = true;
await closeSettings();

// 6. The AI tools load from the storage: 3D zoom's depth model comes from it, not from Hugging Face.
await page.reload();
await page.waitForFunction(() => window.__clipora?.app.get().screen, null, { timeout: 20000 });
if ((await page.evaluate(() => window.__clipora.app.get().screen)) !== 'editor') await newProject();
const pic = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, 320, 180); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
await page.click('.asset-tab:has-text("Media")').catch(() => {});
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'grey.png', mimeType: 'image/png', buffer: pic });
const add = page.locator('button[aria-label="Add grey to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(400);
await add.evaluate((b) => b.click());
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.some((c) => c.kind === 'image'), null, { timeout: 30000 });
const mediaId = await page.evaluate(() => window.__clipora.editor.get().project.clips.find((c) => c.kind === 'image').mediaId);
seen.length = 0;
hub.length = 0;
const t0 = Date.now();
const depth = await page.evaluate((id) => window.__clipora.zoom3d.ensure(id).catch(() => null), mediaId);
await wait(500);
if (DIR) ok(!!depth && depth.w > 10, `the real depth model runs from the storage (${JSON.stringify(depth)}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
const depthFiles = seen.filter((s) => s.url.startsWith(`${STORE}${DEPTH}/`) && !s.url.endsWith('/config.json'));
ok(seen.some((s) => s.url === `${STORE}${DEPTH}/config.json`), 'the depth worker looks for its model in the storage');
ok(depthFiles.length > 0, `and asks the storage for the model's files (${depthFiles.map((s) => s.url.slice(STORE.length + DEPTH.length + 1)).join(', ')})`);
ok(!hub.some((u) => u.includes(DEPTH)), 'and not Hugging Face');

// 7. A model that isn't in the storage still comes from Hugging Face.
store.hide.add(ERASE);
seen.length = 0;
hub.length = 0;
const r = await page.evaluate(async () => {
  const ui = window.__clipora.erase;
  return ui && typeof ui.model?.load === 'function' ? await ui.model.load().then(() => 'loaded', (e) => String(e?.message ?? e)) : 'no-load';
});
if (r === 'no-load') {
  // no debug hook to load the model alone: brush once on the photo with AI remove
  const clipId = await page.evaluate(() => window.__clipora.editor.get().project.clips.find((c) => c.kind === 'image').id);
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'remove' }), clipId);
  const BR = page.locator('[data-testid=erase-brush]');
  await BR.waitFor({ timeout: 10000 });
  const b = await BR.boundingBox();
  await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5, { steps: 8 });
  await page.mouse.up();
}
await page.waitForFunction(() => true);
for (let i = 0; i < 40 && !hub.some((u) => u.includes('migan')); i++) await wait(500);
ok(seen.some((s) => s.url === `${STORE}${ERASE}`), 'AI remove asks the storage for its model first');
ok(hub.some((u) => u.includes('andraniksargsyan/migan')), 'and, as it isn’t there, gets it from Hugging Face');
await page.screenshot({ path: path.join(out, 'modelstore.png') });

// 8. Stop using it: back to Hugging Face.
await openSettings();
await S.getByRole('button', { name: 'Stop using it' }).click();
ok((await page.evaluate(() => localStorage.getItem('clipora.modelsUrl'))) === null && /Models load from Hugging Face/.test(await S.locator('[data-testid=models-from]').textContent()), 'Stop using it goes back to Hugging Face');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
