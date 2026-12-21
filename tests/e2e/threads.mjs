// Step 105 check: faster AI tools. Served with the headers in _headers (cross-origin isolation), the page can use
// threads, and the AI engine runs on several cores: the depth model and the AI remove model each start helper
// threads, finish, and give the same results as on one core, faster. Served without the headers, the same tools
// run on one core as before. Usage: node tests/e2e/threads.mjs ISOLATED_URL [PLAIN_URL]
// (the live site serves the headers; tests/pagesim.mjs serves them with ISO=credentialless).
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const ISO = process.argv[2] || 'http://localhost:8869/';
const PLAIN = process.argv[3] || '';
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const person = fs.readFileSync(new URL('./fixtures/person.png', import.meta.url));

async function measure(url) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errs = [];
  const workers = new Map();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
  page.on('worker', (w) => { const k = w.url().split('/').pop().replace(/-[A-Za-z0-9_]+\.js$/, ''); workers.set(k, (workers.get(k) ?? 0) + 1); });
  await page.goto(url);
  const iso = await page.evaluate(() => self.crossOriginIsolated);
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await page.waitForTimeout(400);
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name: 'person.png', mimeType: 'image/png', buffer: person });
  const add = page.locator('button[aria-label="Add person to the timeline"]');
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await page.waitForTimeout(800);
  await add.evaluate((b) => b.click());
  await page.waitForTimeout(800);
  const id = await page.evaluate(() => window.__clipora.editor.get().project.clips.find((x) => x.kind === 'image').mediaId);
  const r = await page.evaluate(async (id) => {
    const z = window.__clipora.zoom3d;
    await z.ensure(id);
    const runs = [];
    let first = null;
    for (let i = 0; i < 3; i++) {
      await z.forget(id);
      const t = performance.now();
      await z.ensure(id);
      runs.push(performance.now() - t);
      const m = z.get(id);
      if (!first) first = Array.from(m.data.subarray(0, 4096));
    }
    const W = 900, H = 600;
    const cv = new OffscreenCanvas(W, H);
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#345'); gr.addColorStop(1, '#a86'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) { g.fillStyle = `hsl(${i * 37},60%,50%)`; g.fillRect((i * 97) % W, (i * 53) % H, 40, 30); }
    const rgba = g.getImageData(0, 0, W, H).data;
    const mask = new Uint8Array(W * H);
    for (let y = 220; y < 380; y++) for (let x = 370; x < 530; x++) mask[y * W + x] = 255;
    const m = window.__clipora.erase.model;
    await m.run({ w: W, h: H, rgba: new Uint8ClampedArray(rgba), mask });
    const er = [];
    let fill = null;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      const out = await m.run({ w: W, h: H, rgba: new Uint8ClampedArray(rgba), mask });
      er.push(performance.now() - t);
      if (!fill) { let s = 0; for (let y = 220; y < 380; y += 4) for (let x = 370; x < 530; x += 4) s += out[4 * (y * W + x)] + out[4 * (y * W + x) + 1]; fill = s; }
    }
    return { depth: runs, depthSample: first, erase: er, fill };
  }, id);
  await browser.close();
  const med = (a) => [...a].sort((x, y) => x - y)[1];
  return { iso, depth: med(r.depth), erase: med(r.erase), depthSample: r.depthSample, fill: r.fill, workers: Object.fromEntries(workers), errs };
}

const a = await measure(ISO);
ok(a.iso === true, 'with the headers the page is cross-origin isolated, so it can use threads');
ok((a.workers.depthWorker ?? 0) >= 2 && (a.workers.eraseWorker ?? 0) >= 2, `the depth and AI remove engines start helper threads (${JSON.stringify(a.workers)})`);
ok(a.depth > 0 && a.erase > 0, `both tools finish on several cores (depth ${(a.depth / 1000).toFixed(2)} s, AI remove ${(a.erase / 1000).toFixed(2)} s)`);
ok(a.errs.length === 0, 'no page errors with threads' + (a.errs.length ? ': ' + a.errs.slice(0, 3).join(' | ') : ''));
if (PLAIN) {
  const b = await measure(PLAIN);
  ok(b.iso === false && (b.workers.depthWorker ?? 0) === 1 && (b.workers.eraseWorker ?? 0) === 1, 'without the headers the tools run as before, one thread each');
  const same = a.depthSample.every((v, i) => Math.abs(v - b.depthSample[i]) <= 2);
  ok(same, 'the depth found is the same on several cores as on one');
  ok(Math.abs(a.fill - b.fill) / Math.max(1, b.fill) < 0.01, `AI remove fills the same on several cores as on one (${a.fill} and ${b.fill})`);
  ok(a.depth < b.depth * 0.8 && a.erase < b.erase * 0.8, `and faster: depth ${(b.depth / 1000).toFixed(2)} s to ${(a.depth / 1000).toFixed(2)} s, AI remove ${(b.erase / 1000).toFixed(2)} s to ${(a.erase / 1000).toFixed(2)} s`);
  ok(b.errs.length === 0, 'no page errors on one core');
}
