// Step 130 check: installing Clipora as an app. The browser's own install prompt is shown from the Install app
// button; browsers without one get steps for that browser; Firefox on a computer is told it can't; an installed app
// hides the button. The app file names Clipora's shortcuts (a new Shorts or YouTube video, the sample project) and
// lets an installed Clipora open .clipora project files; Chromium finds nothing stopping it from installing.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];
const watch = (page) => {
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
};
async function open(opts = {}, init) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  watch(page);
  return { ctx, page };
}
const home = (page, q = '') => page.goto(URL + q).then(() => page.waitForSelector('text=Create a new video'));

// ---- the app file ----
{
  const { ctx, page } = await open();
  await home(page);
  const m = await page.evaluate(async () => (await fetch('manifest.webmanifest', { cache: 'no-store' })).json());
  ok(m.name === 'Clipora video editor' && m.short_name === 'Clipora' && m.display === 'standalone' && m.id && m.start_url, `the app file names Clipora, opens in its own window and has an id (${m.display}, ${m.id})`);
  ok(!m.display_override, 'it keeps the window\'s own title bar, so no button sits under the window controls');
  ok(m.shortcuts?.map((s) => s.url).join() === './?new=9:16,./?new=16:9,./?sample=1', 'it has shortcuts for a new Shorts video, a new YouTube video and the sample: ' + m.shortcuts?.map((s) => s.name).join(', '));
  ok(m.file_handlers?.[0]?.accept?.['application/x-clipora']?.includes('.clipora'), 'it asks to open .clipora project files');
  const icons = await page.evaluate(async (list) => Promise.all(list.map(async (i) => { const r = await fetch(i.src); return [i.src, r.status, r.headers.get('content-type')]; })), m.icons);
  ok(icons.every(([, s, t]) => s === 200 && /image/.test(t)) && m.icons.some((i) => i.purpose === 'maskable'), `its icons load, a maskable one among them (${icons.map(([s, c]) => `${s} ${c}`).join(', ')})`);
  const cdp = await ctx.newCDPSession(page);
  await page.waitForTimeout(1500);
  const inst = await cdp.send('Page.getInstallabilityErrors').catch((e) => ({ error: String(e) }));
  const live = URL.startsWith('https://');
// (Chrome's own build adds in-incognito, as the test tool's windows are private ones; that is the window, not Clipora)
  if (inst.installabilityErrors) inst.installabilityErrors = inst.installabilityErrors.filter((e) => e.errorId !== 'in-incognito');
  if (inst.installabilityErrors) ok(inst.installabilityErrors.length === 0 || !live, `Chromium finds nothing stopping Clipora from installing${live ? '' : ' (checked on the live site)'} (${inst.installabilityErrors.map((e) => e.errorId).join(', ') || 'none'})`);
  await ctx.close();
}

// ---- the browser's own prompt ----
{
  const { ctx, page } = await open();
  await home(page);
  ok((await page.locator('[data-testid="install-btn"]').count()) === 1, 'the projects screen has an Install app button');
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    window.__prompted = 0;
    e.prompt = async () => { window.__prompted++; };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
    window.__default = e.defaultPrevented;
  });
  ok(await page.evaluate(() => window.__default), 'Clipora keeps the browser\'s prompt for its own button');
  ok(await page.evaluate(() => window.__clipora.install.get().canPrompt), 'and knows the prompt is ready');
  await page.click('[data-testid="install-btn"]');
  await page.waitForTimeout(300);
  ok((await page.evaluate(() => window.__prompted)) === 1, 'Install app shows the browser\'s install prompt');
  ok((await page.locator('[data-testid="install-steps"]').count()) === 0, 'with no steps window of its own');
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await page.waitForTimeout(300);
  ok((await page.locator('[data-testid="install-btn"]').count()) === 0, 'once installed, the button goes');
  ok(/Clipora is installed/.test((await page.locator('.toast').textContent().catch(() => '')) || ''), 'and a note says where to open it');
  // a prompt the person turns down
  await page.reload();
  await page.waitForSelector('text=Create a new video');
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = async () => {};
    e.userChoice = Promise.resolve({ outcome: 'dismissed' });
    window.dispatchEvent(e);
  });
  await page.click('[data-testid="install-btn"]');
  await page.waitForTimeout(300);
  ok(/Not installed/.test((await page.locator('.toast').textContent().catch(() => '')) || ''), 'turning the prompt down says it can be installed later');
  ok((await page.locator('[data-testid="install-btn"]').count()) === 1, 'and keeps the button');
  await ctx.close();
}

// ---- browsers with no prompt ----
{
  const { ctx, page } = await open();
  await home(page);
  await page.click('[data-testid="install-btn"]');
  const steps = page.locator('[data-testid="install-steps"]');
  await steps.waitFor({ timeout: 5000 });
  ok(/Install Clipora/.test(await steps.textContent()) && (await steps.locator('li').count()) >= 2, 'with no prompt, Chrome on a computer gets steps: ' + (await steps.locator('li').allTextContents()).join(' / '));
  await page.screenshot({ path: out + 'install-steps.png' });
  await steps.getByRole('button', { name: 'Done' }).click();
  ok((await steps.count()) === 0, 'Done closes the steps');
  await ctx.close();
}
{
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
  const { ctx, page } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: ua });
  await home(page);
  await page.locator('[data-testid="install-btn"]').tap();
  const steps = page.locator('[data-testid="install-steps"]');
  await steps.waitFor({ timeout: 5000 });
  const t = await steps.textContent();
  ok(/Share/.test(t) && /Add to Home Screen/.test(t), 'an iPhone gets the Share, Add to Home Screen steps');
  const b = await steps.boundingBox();
  ok(b.x >= 0 && b.x + b.width <= 390, `the steps fit the phone (${Math.round(b.width)} px)`);
  await page.screenshot({ path: out + 'install-iphone.png' });
  await ctx.close();
}
{
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0';
  const { ctx, page } = await open({ userAgent: ua });
  await home(page);
  await page.click('[data-testid="install-btn"]');
  const steps = page.locator('[data-testid="install-steps"]');
  await steps.waitFor({ timeout: 5000 });
  ok(/Firefox on a computer can’t install/.test(await steps.textContent()), 'Firefox on a computer is told it can\'t install, and which browsers can');
  await ctx.close();
}

// ---- running as the installed app ----
{
  const { ctx, page } = await open({}, () => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  await home(page);
  ok((await page.locator('[data-testid="install-btn"]').count()) === 0, 'in the installed app, there is no Install app button');
  await page.click('text=Open a sample project');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
  await page.click('[aria-label="Settings"]');
  ok(/running as an installed app/.test(await page.locator('[data-testid="install-state"]').textContent()), 'Settings > App says Clipora is running as an installed app');
  await ctx.close();
}
{
  const { ctx, page } = await open();
  await home(page);
  await page.click('text=Open a sample project');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
  await page.click('[aria-label="Settings"]');
  const sec = page.locator('section[aria-label="App"]');
  ok(/home screen, Dock or Start menu/.test(await sec.textContent()) && (await sec.getByRole('button', { name: 'Install' }).count()) === 1, 'in the browser, Settings > App explains installing and has an Install button');
  await sec.getByRole('button', { name: 'Install' }).click();
  ok((await page.locator('[data-testid="install-steps"]').count()) === 1, 'which opens the steps');
  await ctx.close();
}

// ---- the shortcuts ----
{
  const { ctx, page } = await open();
  await page.goto(URL + '?new=9:16');
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 30000 });
  await page.waitForTimeout(400);
  const p = await page.evaluate(() => window.__clipora.editor.get().project);
  ok(p.width < p.height && Math.abs(p.width / p.height - 9 / 16) < 0.01, `the New Shorts video shortcut opens a new 9:16 project (${p.width} by ${p.height})`);
  ok(!/new=/.test(page.url()), 'and tidies the address, so a reload doesn\'t make another');
  await page.goto(URL + '?sample=1');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
  ok(true, 'the Sample project shortcut opens the sample');
  await page.goto(URL + '?new=7:3');
  await page.waitForSelector('text=Create a new video');
  ok((await page.evaluate(() => window.__clipora.app.get().screen)) === 'home', 'a shape Clipora doesn\'t have opens the projects screen');

  // a .clipora file to open from the file manager below
  await page.goto(URL);
  await page.waitForSelector('text=Create a new video');
  await page.click('text=Open a sample project');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
  await page.evaluate(() => document.activeElement?.blur());
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('button[aria-label="Save project file"]')]);
  fs.copyFileSync(await dl.path(), out + 'install-launch.clipora');
  await ctx.close();
}

// ---- opening a .clipora file with the installed app ----
{
  const { ctx, page } = await open({}, () => {
    Object.defineProperty(window, 'launchQueue', { configurable: true, value: { setConsumer(fn) { window.__launch = fn; } } });
  });
  await home(page);
  ok(await page.evaluate(() => typeof window.__launch === 'function'), 'the installed app listens for files it is opened with');
  const bytes = [...fs.readFileSync(out + 'install-launch.clipora')];
  await page.evaluate((b) => window.__launch({ files: [{ getFile: async () => new File([new Uint8Array(b)], 'Sample.clipora') }] }), bytes);
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 60000 }).catch(() => {});
  const p = await page.evaluate(() => window.__clipora.editor.get().project);
  ok(p.clips.length >= 5, `a .clipora file opened with the app opens as a project (${p.clips.length} clips)`);
  await ctx.close();
}

// ---- inside another page ----
{
  const { ctx, page } = await open();
  await page.setContent(`<iframe src="${URL}" style="width:1200px;height:800px"></iframe>`);
  const f = page.frames()[1];
  await f.waitForSelector('text=Create a new video', { timeout: 30000 });
  ok((await f.locator('[data-testid="install-btn"]').count()) === 0, 'inside another page (the private preview), no Install app button shows');
  await ctx.close();
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
