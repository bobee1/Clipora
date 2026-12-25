// Step 97 check: crash safety. A fault shows a recovery screen (not a blank page) after saving the project, with
// Reload, Back to projects and Copy error details; browsers missing a part Clipora needs get a banner; small windows
// get a notice with Continue anyway.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];
const watch = (page) => {
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  // (Firefox writes the test's own fault as a bare "Error", without its words)
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|Test fault|The above error occurred|Clipora fault|^Error$/.test(m.text()) && errs.push('console: ' + m.text()));
};

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new globalThis.URL(URL).origin });
const page = await ctx.newPage();
watch(page);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const screen = page.locator('[data-testid="crash-screen"]');

await page.goto(URL);
ok((await page.locator('[data-testid="browser-notice"]').count()) === 0, 'Chromium has everything, so no browser banner shows');
ok((await page.locator('[data-testid="small-screen"]').count()) === 0, 'a 1440 by 900 window gets no small-screen notice');
const build = await page.evaluate(() => window.__clipora.build);
ok(/^[0-9a-f]{7,} \d{4}-\d{2}-\d{2}$/.test(build), `the build is stamped with its commit and date (${build})`);
await page.click('text=Open a sample project');
await idle();
await wait(800);

// ---- a fault in the editor, right after a change autosave hasn't written yet ----
const id = await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = e.get().project;
  e.set({ project: { ...p, name: 'Kept through a fault' } });
  window.__clipora.crash();
  return p.id;
});
await screen.waitFor({ timeout: 5000 });
ok(await screen.isVisible(), 'a fault shows the recovery screen instead of a blank page');
ok((await page.locator('#crash-title').textContent()) === 'Something went wrong in Clipora', 'it says something went wrong');
await page.waitForFunction(() => /saved at/.test(document.querySelector('[data-testid="crash-saved"]')?.textContent || ''), null, { timeout: 10000 });
ok(/Your project was saved at \d/.test(await page.locator('[data-testid="crash-saved"]').textContent()), 'it saves the project first and says when');
ok(/Test fault/.test(await page.locator('.crash-error').textContent()), 'it shows the fault');
ok((await page.locator('.crash-build').textContent()) === `Build ${build}`, 'it shows the build');
for (const b of ['Reload Clipora', 'Back to projects', 'Copy error details']) ok(await page.getByRole('button', { name: b }).isEnabled(), `it offers ${b}`);
ok((await page.locator('.editor, .timeline').count()) === 0, 'the broken editor is not left on screen behind it');

await page.getByRole('button', { name: 'Copy error details' }).click();
await wait(300);
const copied = await page.evaluate(() => navigator.clipboard.readText());
ok(copied.startsWith(`Clipora ${build}`) && /Error: Error: Test fault/.test(copied) && /Screen: editor/.test(copied) && /Browser: /.test(copied), 'Copy error details copies the build, screen, browser and fault');
ok(!/Kept through a fault/.test(copied), 'the copied details hold nothing of the project');
ok((await page.getByRole('button', { name: 'Copied' }).count()) === 1, 'the button says Copied');

// ---- Back to projects ----
await page.getByRole('button', { name: 'Back to projects' }).click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'home', null, { timeout: 10000 });
await wait(600);
ok((await screen.count()) === 0, 'Back to projects closes the recovery screen');
ok((await page.locator('text=Kept through a fault').count()) >= 1, 'the projects list shows the change made just before the fault');

// ---- Reload ----
await page.locator('text=Kept through a fault').first().click();
await idle();
await wait(800);
ok(await page.evaluate((id) => window.__clipora.editor.get().project.id === id, id), 'the project opens again');
await page.evaluate(() => window.__clipora.crash());
await screen.waitFor({ timeout: 5000 });
await page.waitForFunction(() => /saved at/.test(document.querySelector('[data-testid="crash-saved"]')?.textContent || ''), null, { timeout: 10000 });
await Promise.all([page.waitForNavigation(), page.getByRole('button', { name: 'Reload Clipora' }).click()]);
await wait(1500);
ok((await screen.count()) === 0 && (await page.locator('text=Kept through a fault').count()) >= 1, 'Reload Clipora starts afresh with the project kept');

// ---- a fault on the projects screen ----
await page.evaluate(() => window.__clipora.crash());
await screen.waitFor({ timeout: 5000 });
await page.waitForFunction(() => !/Saving/.test(document.querySelector('[data-testid="crash-saved"]')?.textContent || ''), null, { timeout: 10000 });
await page.getByRole('button', { name: 'Back to projects' }).click();
await wait(500);
ok((await screen.count()) === 0 && (await page.locator('text=Kept through a fault').count()) >= 1, 'a fault on the projects screen recovers too');
await ctx.close();

// ---- a browser without video encoding ----
const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await c2.addInitScript(() => { delete window.VideoEncoder; });
const p2 = await c2.newPage();
watch(p2);
await p2.goto(URL);
await p2.waitForTimeout(800);
const notice = p2.locator('[data-testid="browser-notice"]');
ok((await notice.count()) === 1 && /can edit but can't make video files/.test(await notice.textContent()), 'without video encoding the projects screen says export needs Chrome or Edge');
await notice.getByRole('button', { name: 'Close' }).click();
ok((await notice.count()) === 0, 'Close hides the banner');
await p2.reload();
await p2.waitForTimeout(800);
ok((await notice.count()) === 0, 'and it stays closed after a reload');
await c2.close();

// ---- a browser without WebGL2 ----
const c3 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await c3.addInitScript(() => {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind === 'webgl2' ? null : real.call(this, kind, ...a); };
});
const p3 = await c3.newPage();
await p3.goto(URL);
await p3.waitForTimeout(800);
ok(/colour and effects engine/.test((await p3.locator('[data-testid="browser-notice"]').textContent().catch(() => '')) || ''), 'without WebGL2 the banner says the effects engine can\'t run');
await c3.close();

// ---- a small window ----
// Since step 128 windows under 900 by 560 get the phone layout; only windows under 320 by 300 are too small.
const c4 = await browser.newContext({ viewport: { width: 300, height: 600 } });
const p4 = await c4.newPage();
watch(p4);
await p4.goto(URL);
await p4.waitForTimeout(800);
const small = p4.locator('[data-testid="small-screen"]');
ok((await small.count()) === 1 && /at least 320 by 300 pixels/.test(await small.textContent()), 'a 300 by 600 window says Clipora needs a bigger screen');
await small.getByRole('button', { name: 'Continue anyway' }).click();
ok((await small.count()) === 0, 'Continue anyway lets them in');
await p4.reload();
await p4.waitForTimeout(800);
ok((await small.count()) === 0, 'and it isn\'t asked again on this visit');
await p4.setViewportSize({ width: 1200, height: 800 });
await c4.close();
const c5 = await browser.newContext({ viewport: { width: 1024, height: 700 } });
const p5 = await c5.newPage();
await p5.goto(URL);
await p5.waitForTimeout(800);
ok((await p5.locator('[data-testid="small-screen"]').count()) === 0, 'a 1024 by 700 window is big enough');
await c5.close();
const c6 = await browser.newContext({ viewport: { width: 800, height: 600 } });
const p6 = await c6.newPage();
await p6.goto(URL);
await p6.waitForTimeout(800);
ok((await p6.locator('[data-testid="small-screen"]').count()) === 0, 'an 800 by 600 window gets the phone layout, not the notice');
await c6.close();

ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
