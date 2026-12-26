// Debug: in the browser under test, does a preview's sound clock move? Prints the music preview's state and
// position, and fresh AudioContexts' state and time, every quarter second.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
const URL = process.argv[2] || process.env.URL || 'http://localhost:8869/';
const b = await chromium.launch();
const page = await (await b.newContext()).newPage();
page.on('console', (m) => console.log('console: ' + m.text()));
await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.click('.asset-tab:has-text("Audio")');
await page.click('.asset-nav button:has-text("Music")');
await page.waitForTimeout(800);
await page.locator('[data-music="night-bus"] button[aria-label="Play Night Bus"]').click().catch((e) => console.log('no play: ' + e.message));
for (let i = 0; i < 10; i++) {
  console.log('music ' + JSON.stringify(await page.evaluate(() => ({ s: window.__clipora.musicState(), bar: document.querySelector('[data-music="night-bus"] .music-progress')?.getAttribute('aria-valuenow'), toast: document.querySelector('.toast')?.textContent }))));
  await page.waitForTimeout(250);
}
for (const opts of [{}, { sampleRate: 48000 }, { sampleRate: 44100 }]) {
  await page.evaluate((o) => { document.body.addEventListener('click', () => { const c = new AudioContext(o); const s = c.createOscillator(); s.connect(c.destination); s.start(); window.__diag = c; }, { once: true }); }, opts);
  await page.mouse.click(5, 5);
  for (let i = 0; i < 5; i++) {
    console.log(JSON.stringify(opts) + ' ' + JSON.stringify(await page.evaluate(() => ({ state: window.__diag?.state, t: window.__diag?.currentTime, rate: window.__diag?.sampleRate, base: window.__diag?.baseLatency }))));
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => window.__diag?.close());
}
await b.close();
