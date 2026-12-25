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
const px = await page.evaluate(() => window.__clipora.stillPixels(1, [[0.5, 0.5]], 384, 216));
console.log('still: ' + JSON.stringify(px));
await browser.close();
