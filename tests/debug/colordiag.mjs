// Debug script (not a check): a 480p export of a moving colour ramp, printed whole (base64) to be read elsewhere,
// with its colour box and its middle pixel against the timeline's.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
for (const realtime of [false]) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  if (realtime) await ctx.addInitScript(() => { const c = VideoEncoder.prototype.configure; VideoEncoder.prototype.configure = function (cfg) { return c.call(this, { ...cfg, latencyMode: 'realtime' }); }; });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await page.waitForTimeout(400);
  // a left-to-right ramp, moved across the frame by keyframes: the middle's red climbs steadily with time
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 1280, 0); gr.addColorStop(0, 'rgb(0,40,200)'); gr.addColorStop(1, 'rgb(255,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, 1280, 720); return c.toDataURL('image/png').split(',')[1]; });
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name: 'ramp.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const add = page.locator('button[aria-label="Add ramp to the timeline"]');
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 60000 });
  await add.evaluate((b) => b.click());
  await page.waitForTimeout(600);
  await page.evaluate(() => { const e = window.__clipora.editor; const p = structuredClone(e.get().project); const c = p.clips[0]; c.duration = 3.5; c.transform.x = { value: 0, keys: [{ t: 0, v: 0.4, ease: 'linear' }, { t: 3.5, v: -0.4, ease: 'linear' }] }; e.set({ project: p, selection: [] }); });
  await page.waitForTimeout(500);
  const tl = await page.evaluate(async () => { const out = []; for (const t of [0.02, 0.05, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0]) { const p = await window.__clipora.stillPixels(t, [[0.5, 0.5], [0.5, 0.5]], 320, 180); out.push(p[0].join(',')); } return out; });
  console.log('matrix: ' + JSON.stringify(await page.evaluate(async () => [await window.__clipora.encoderMatrix('avc1.640028'), await window.__clipora.encoderMatrix('avc1.42e01f')])));
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("480p")');
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
  const r = await page.evaluate(async () => {
    const v = document.querySelector('.modal video');
    const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
    const s = (o, n) => String.fromCharCode(...buf.subarray(o, o + n));
    const u32 = (o) => (buf[o] << 24 | buf[o + 1] << 16 | buf[o + 2] << 8 | buf[o + 3]) >>> 0;
    const boxes = [];
    const walk = (o, end, depth) => {
      while (o + 8 <= end) {
        const size = u32(o), type = s(o + 4, 4);
        if (size < 8) break;
        let info = '';
        if (['ctts', 'stts', 'elst', 'cslg'].includes(type)) info = ' ' + Array.from(buf.subarray(o + 8, Math.min(o + size, o + 40))).map((x) => x.toString(16).padStart(2, '0')).join('');
        if (['trak', 'mdia', 'minf', 'stbl', 'edts', 'ctts', 'stts', 'elst', 'cslg', 'mdhd'].includes(type)) boxes.push(`${type}${info}`);
        if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts'].includes(type)) walk(o + 8, o + size, depth + 1);
        o += size;
      }
    };
    walk(0, buf.length, 0);
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d', { willReadFrequently: true });
    const frames = [];
    for (const t of [0.02, 0.05, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0]) {
      await new Promise((ok) => { v.addEventListener('seeked', ok, { once: true }); v.currentTime = t; });
      g.drawImage(v, 0, 0, 320, 180);
      const px = (x, y) => Array.from(g.getImageData(Math.floor(x * 320), Math.floor(y * 180), 1, 1).data.slice(0, 3)).join(',');
      frames.push(`${px(0.5, 0.5)}`);
    }
    let b64 = ''; for (let i = 0; i < buf.length; i += 0x8000) b64 += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const colr = (() => { for (let i = 0; i < buf.length - 20; i++) if (buf[i] === 0x63 && buf[i + 1] === 0x6f && buf[i + 2] === 0x6c && buf[i + 3] === 0x72) return Array.from(buf.subarray(i - 4, i + 15)).map((x) => x.toString(16).padStart(2, '0')).join(''); return null; })();
    return { boxes: boxes.slice(0, 14), frames, b64: btoa(b64), colr };
  });
  console.log(`colr ${r.colr} size ${r.b64.length}`);
  for (let i = 0; i < r.b64.length; i += 8000) console.log('b64: ' + r.b64.slice(i, i + 8000));
  console.log(`realtime ${realtime}: boxes ${r.boxes.join(' | ')}`);
  for (let i = 0; i < r.frames.length; i++) console.log(`  t${i}: timeline ${tl[i]}  export ${r.frames[i]}`);
  await ctx.close();
}
await browser.close();
