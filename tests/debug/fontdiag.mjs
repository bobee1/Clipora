// Debug script (not a check): which font text clips are drawn in, and how the text measures.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await page.waitForTimeout(400);
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-content .btn.primary:has-text("Add text")');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
await page.waitForTimeout(1500);
const r = await page.evaluate(async () => {
  const c = window.__clipora.editor.get().project.clips[0];
  const fonts = [];
  document.fonts.forEach((f) => fonts.push(`${f.family} ${f.weight} ${f.style} ${f.status}`));
  const g = document.createElement('canvas').getContext('2d');
  const w = (font) => { g.font = font; return g.measureText('ON THE BEAT Hamburg').width.toFixed(1); };
  const fam = c.text.font || c.text.family;
  return { text: JSON.stringify(c.text).slice(0, 300), fonts: fonts.slice(0, 30), widths: { clip: w(`700 100px "${fam}"`), sans: w('700 100px sans-serif'), serif: w('700 100px serif'), inter: w('700 100px Inter') }, ua: navigator.userAgent };
});
console.log('font: ' + JSON.stringify(r, null, 1));
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips[0];
  c.start = 0; c.duration = 5;
  c.text = { ...c.text, content: 'ON THE BEAT', size: 140, color: '#ffffff', background: undefined, strokeWidth: 0, shadow: undefined };
  e.set({ project: p, selection: [] });
});
await page.waitForTimeout(800);
const GW = 192, GH = 108, grid = [];
for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) grid.push([(x + 0.5) / GW, (y + 0.5) / GH]);
const px = await page.evaluate(([g]) => window.__clipora.stillPixels(1.45, g, 768, 432), [grid]);
const lit = px.filter((p) => p[0] + p[1] + p[2] > 240);
const max = lit.reduce((m, p) => Math.max(m, p[0], p[1], p[2]), 0);
const hist = {};
for (const p of lit) { const k = Math.floor(p[1] / 16) * 16; hist[k] = (hist[k] || 0) + 1; }
console.log('still: ' + JSON.stringify({ lit: lit.length, max, hist, sample: lit.slice(0, 8) }));
const prev = await page.evaluate(() => { const c = document.querySelector('.player-frame canvas'); const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data; let m = 0, n = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] + d[i + 1] + d[i + 2] > 240) { n++; m = Math.max(m, d[i], d[i + 1], d[i + 2]); } } return { w: c.width, h: c.height, n, m }; });
console.log('preview: ' + JSON.stringify(prev));
await browser.close();
