// Debug script (not a check): Clipora inside another page's frame, with what the frame says.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => console.log('console ' + m.type() + ': ' + m.text().slice(0, 300)));
page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
page.on('requestfailed', (r) => console.log('failed: ' + r.url().slice(0, 120) + ' ' + r.failure()?.errorText));
page.on('response', (r) => r.status() >= 400 && console.log('http ' + r.status() + ' ' + r.url().slice(0, 120)));
await page.setContent(`<iframe src="${URL}" style="width:1300px;height:850px"></iframe>`);
await page.waitForTimeout(12000);
const f = page.frames()[1];
console.log('frames ' + page.frames().length + ' url ' + f?.url());
console.log('body: ' + JSON.stringify(await f?.evaluate(() => [document.readyState, document.body?.innerText?.slice(0, 200), !!window.__clipora, typeof SharedArrayBuffer, crossOriginIsolated]).catch((e) => String(e))));
await browser.close();
