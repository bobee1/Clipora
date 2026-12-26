// Step 144 check: Clipora starts where the browser denies the page its localStorage and sessionStorage, as Chrome 159 does inside
// another site's page ("Access is denied for this document"): it opens, a project starts, and nothing throws.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(() => {
  for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, { get() { throw new DOMException(`Failed to read the '${name}' property from 'Window': Access is denied for this document.`, 'SecurityError'); }, configurable: true });
});
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(URL);
ok(await page.waitForSelector('text=Create a new video', { timeout: 30000 }).then(() => true, () => false), 'with its storage denied, Clipora still opens');
await page.locator('.ratio-pick').first().click();
ok(await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 }).then(() => true, () => false), 'and a new project opens in the editor');
ok(await page.evaluate(() => { localStorage.setItem('clipora.test', '1'); sessionStorage.setItem('clipora.test', '2'); return localStorage.getItem('clipora.test') === '1' && sessionStorage.getItem('clipora.test') === '2'; }), 'settings are kept for the visit');
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
