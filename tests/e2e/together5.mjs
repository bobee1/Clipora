// Step 137 check: the features of steps 130 to 136 used together, on a phone. The installed app's "new 16:9"
// shortcut opens a project; captions are made, then the project goes 9:16 from the Canvas shapes and the captions are
// fitted (step 131); the AI models come from the person's own storage, stood in for by models.test with the real 3D
// zoom files (MODELS_DIR, step 133); the export is shared to the phone's apps through a stood-in share sheet (step
// 132); and Settings shows the App, AI models and Offline parts fitting the phone's screen.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const DIR = process.env.MODELS_DIR;
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];
const STORE = 'https://models.test/clipora/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.addInitScript((store) => {
  localStorage.setItem('clipora.modelsUrl', store);
  window.__shared = [];
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!d?.files?.length });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__shared.push(d.files.map((f) => ({ name: f.name, type: f.type, size: f.size }))); } });
}, STORE);
const seen = [];
const hub = [];
await ctx.route('https://models.test/**', async (route) => {
  const u = new globalThis.URL(route.request().url());
  seen.push(u.href);
  const rel = decodeURIComponent(u.pathname.replace(/^\/clipora\//, ''));
  const file = DIR && !rel.includes('..') ? path.join(DIR, rel) : null;
  const headers = { 'access-control-allow-origin': '*', 'content-type': rel.endsWith('.json') ? 'application/json' : 'application/octet-stream' };
  if (file && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ status: 200, headers, body: fs.readFileSync(file) });
  return route.fulfill({ status: 404, headers, body: 'Not found' });
});
await ctx.route('https://huggingface.co/**', (route) => { hub.push(route.request().url()); return route.continue(); });
const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|models\.test/.test(m.text()) && errs.push('console: ' + m.text()));
const wait = (ms) => page.waitForTimeout(ms);
const P = () => page.evaluate(() => window.__clipora.editor.get().project);

// 1. The installed app's "new 16:9" shortcut, on a phone.
await page.goto(URL + '?new=16:9');
await page.waitForFunction(() => window.__clipora?.app.get().screen === 'editor', null, { timeout: 60000 });
let p = await P();
ok(p.ratio === '16:9', `the shortcut opens a new 16:9 project (${p.ratio})`);
ok(!new globalThis.URL(page.url()).search, 'and the address loses ?new=, so a reload does not make another');
await page.locator('.editor').first().waitFor({ timeout: 30000 });
ok((await page.locator('.editor.phone').count()) === 1, 'the editor uses the phone layout');

// 2. Captions made in 16:9, then the project goes 9:16 and they are fitted.
await page.evaluate(() => {
  const words = [];
  'Welcome back everyone to another really long video about the beach'.split(' ').forEach((w, i) => words.push({ w, t0: 0.2 + i * 0.3, t1: 0.45 + i * 0.3 }));
  window.__clipora.captionsFromWords(words, true);
});
await wait(400);
const caps0 = (await P()).clips.filter((c) => c.caption);
ok(caps0.length >= 1, `captions are made (${caps0.map((c) => c.text.content).join(' | ')})`);
await page.evaluate(() => window.__clipora.editor.set({ selection: [], transitionSel: null }));
let grid = page.locator('.ratio-grid button', { hasText: '9:16' }).first();
if (!(await grid.isVisible().catch(() => false))) {
  await page.locator('.phone-tools button', { hasText: 'Edit' }).first().click().catch(() => {});
  await wait(400);
  grid = page.locator('.ratio-grid button', { hasText: '9:16' }).first();
}
await grid.click();
await wait(600);
p = await P();
const caps = p.clips.filter((c) => c.caption);
ok(p.ratio === '9:16', 'the Canvas shapes, reached on the phone, turn it 9:16');
ok(caps.some((c) => c.text.content.includes('\n')) || caps.every((c) => (c.transform.scale?.value ?? 1) < 1), `the long caption is fitted to the tall frame (${caps.map((c) => JSON.stringify(c.text.content)).join(', ')})`);
const boxes = await Promise.all(caps.map((c) => page.evaluate((id) => window.__clipora.debug.textBox(id), c.id)));
ok(boxes.every((b) => b && Math.abs(b.cx) + b.w / 2 <= 540 + 1 && (b.cy + b.h / 2) / 1920 + 0.5 <= 0.8 + 1e-3), 'every caption sits inside the frame, above the bottom fifth');
await page.keyboard.press('Escape').catch(() => {});

// 3. A photo's 3D zoom gets its depth model from the person's own storage.
const pic = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 640, 0); gr.addColorStop(0, '#234'); gr.addColorStop(1, '#bca'); g.fillStyle = gr; g.fillRect(0, 0, 640, 360); g.fillStyle = '#e33'; g.beginPath(); g.arc(320, 180, 80, 0, 7); g.fill(); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
const mediaId = await page.evaluate(async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const f = new File([bytes], 'ball.png', { type: 'image/png' });
  return window.__clipora.importFiles ? (await window.__clipora.importFiles([f]))?.[0] ?? null : null;
}, pic.toString('base64'));
let mid = mediaId;
if (!mid) {
  await page.locator('.phone-tools button', { hasText: 'Media' }).first().click().catch(() => {});
  await wait(400);
  const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15000 }), page.locator('.import-box .btn.primary').first().click()]).catch(() => []);
  if (fc) await fc.setFiles({ name: 'ball.png', mimeType: 'image/png', buffer: pic });
  await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 60000 });
  await wait(800);
  await page.locator('button[aria-label="Add ball to the timeline"]').evaluate((x) => x.click()).catch(() => {});
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.some((c) => c.kind === 'image'), null, { timeout: 30000 }).catch(() => {});
  mid = await page.evaluate(() => window.__clipora.editor.get().project.clips.find((c) => c.kind === 'image')?.mediaId ?? null);
}
if (mid) {
  const t0 = Date.now();
  const r = await page.evaluate((id) => window.__clipora.zoom3d.ensure(id).catch((e) => String(e)), mid);
  if (DIR) ok(!!r && r.w > 10, `3D zoom's depth model ran from the person's storage (${JSON.stringify(r)}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  // with the model files at hand (DIR) the storage has them all; without, it says it hasn't and Hugging Face is next
  ok(seen.some((u) => u.includes('depth-anything-v2-small/config.json')) && (!DIR || !hub.some((u) => u.includes('depth-anything'))), `its files were asked of the storage${DIR ? ' and not of Hugging Face' : ' first'} (${seen.filter((u) => u.includes('depth')).length} from the storage, ${hub.filter((u) => u.includes('depth-anything')).length} from Hugging Face)`);
} else ok(false, 'the photo was imported for 3D zoom');

// 4. Export and share to the phone's apps.
await page.evaluate(() => { document.activeElement?.blur(); window.__clipora.editor.set({ toast: null, selection: [] }); });
await page.locator('.topbar .btn.primary').first().click();
await page.waitForSelector('.modal .export-grid', { timeout: 20000 });
await wait(800);
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")').catch(() => {});
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
const main = page.locator('[data-testid="share-main"]');
ok((await main.count()) === 1 && /primary/.test((await main.getAttribute('class')) ?? ''), 'the finished export offers Share video as the main button');
await main.click();
await wait(800);
const shared = await page.evaluate(() => window.__shared);
ok(shared.length === 1 && /^video\//.test(shared[0][0].type) && shared[0][0].size > 10000, `the tall video goes to the share sheet (${JSON.stringify(shared[0]?.[0])})`);
const fits = await page.evaluate(() => { const m = document.querySelector('.modal'); const r = m.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; });
ok(fits, 'the export window fits the phone');
await page.keyboard.press('Escape').catch(() => {});
await page.locator('.modal button:has-text("Close"), .modal [aria-label="Close"]').first().click().catch(() => {});
await wait(400);

// 5. Settings on the phone: App, AI models and Offline.
await page.locator('[aria-label="Settings"]').first().click();
await page.locator('section[aria-label="AI models"]').waitFor({ timeout: 10000 });
const m = await page.locator('[data-testid=models-from]').textContent();
ok(m.includes(STORE), 'Settings > AI models says the models load from the person\'s storage');
const wide = await page.evaluate(() => [...document.querySelectorAll('section[aria-label="AI models"], section[aria-label="App"], section[aria-label="Offline"]')].map((s) => s.scrollWidth <= s.clientWidth + 1));
ok(wide.length === 3 && wide.every(Boolean), 'its App, AI models and Offline parts fit the phone without sideways scrolling');
await page.screenshot({ path: path.join(out, 'together5.png') });

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
