// Step 98 check: faster first load. The projects screen comes up with only the core download; the editor screen,
// the video file reader and the file writers come later (the editor while the projects screen is idle).
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const loaded = [];
page.on('response', async (r) => {
  const u = r.url();
  if (!/\.js(\?|$)/.test(u)) return;
  // Noted at once, so a check made while the body is still arriving sees it; the size is filled in after.
  const entry = { name: u.split('/').pop(), bytes: 0, at: Date.now() };
  loaded.push(entry);
  entry.done = r.body().then((b) => (entry.bytes = b.length), () => 0);
});
const has = (re) => loaded.some((l) => re.test(l.name));
const sum = () => loaded.reduce((n, l) => n + l.bytes, 0);

// Block the idle preload for the first look, by measuring the moment the projects screen shows.
const t0 = Date.now();
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('text=Open a sample project');
const homeMs = Date.now() - t0;
// The editor screen may already be on its way (it is fetched as soon as the browser is idle), so it doesn't count
// toward what the projects screen needs; index.html must not ask for it up front.
const atHomeList = loaded.slice();
await Promise.all(atHomeList.map((l) => l.done));
const atHome = atHomeList.map((l) => l.name);
const homeBytes = atHomeList.filter((l) => !/^Editor-/.test(l.name)).reduce((n, l) => n + l.bytes, 0);
const html = await page.evaluate(async (u) => (await fetch(u, { cache: 'no-store' })).text(), URL);
ok(!/Editor-[^"]+\.js/.test(html) && !/mediabunny-/.test(html), 'the page itself asks only for the core scripts, not the editor or the video reader');
console.log(`projects screen after ${homeMs} ms with ${atHome.length} scripts, ${(homeBytes / 1048576).toFixed(2)} MB: ${atHome.join(', ')}`);
ok(!atHome.some((n) => /^mediabunny-/.test(n)), 'the video file reader is not part of the first download');
ok(!atHome.some((n) => /^(mp4|webm)-muxer-/.test(n)), 'the file writers are not part of the first download');
ok(homeBytes < 1.1 * 1048576, `the projects screen needs ${(homeBytes / 1048576).toFixed(2)} MB of scripts (was 1.87 MB in one file)`);
ok(atHome.some((n) => /^react-/.test(n)), 'React comes in a file of its own, kept by browsers across updates');

await page.waitForFunction(() => performance.getEntriesByType('resource').some((e) => /\/Editor-[^/]+\.js$/.test(e.name)), null, { timeout: 8000 }).catch(() => {});
ok(has(/^Editor-/), 'the editor screen is fetched while the projects screen sits idle');
ok(!has(/^mediabunny-/), 'the video reader still waits until a video is needed');

const t1 = Date.now();
await page.click('text=Open a sample project');
await page.waitForSelector('.timeline', { timeout: 60000 });
const openMs = Date.now() - t1;
ok((await page.locator('[data-testid="opening-editor"]').count()) === 0, `the editor opens (${openMs} ms) and its loading note is gone`);
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(1500);
const p = await page.evaluate(() => window.__clipora.editor.get().project);
ok(p.clips.length > 0, `the sample project is on the timeline (${p.clips.length} clips)`);
const vids = await page.evaluate(() => window.__clipora.editor.get().project.clips.filter((c) => c.kind === 'video').length);
if (vids) {
  await page.evaluate(() => window.__clipora.seek(1.2));
  await page.waitForTimeout(800);
  ok(has(/^mediabunny-/), 'the video reader loads once a video is shown');
}

// Export still works with the writers loaded on demand.
const exp = await page.evaluate(() => window.__clipora.exportFirstFrames().then((r) => ({ r }), (e) => ({ e: String(e) })));
ok(!!exp.r, 'an export runs with the file writers loaded on demand' + (exp.e ? ': ' + exp.e : ''));
ok(has(/^mp4-muxer-/), 'the MP4 writer loads for the export');

ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
