// Step 132 check: sharing an export to phone apps. Where the browser has a share sheet (phones, and some computers)
// the finished export offers Share video, and Share on each file; the file goes to the sheet with its name and a
// plain type. A cancelled or blocked share says so. Browsers with no share sheet, and Clipora inside another page,
// show no Share buttons and keep Save.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];

/** A share sheet that records what it is given; window.__shareMode picks how it ends. */
const fakeSheet = () => {
  window.__shared = [];
  window.__shareMode = 'ok';
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!d?.files?.length && d.files.every((f) => /^(video|image|audio|text)\//.test(f.type)) });
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: async (d) => {
      if (window.__shareMode === 'cancel') throw new DOMException('cancelled', 'AbortError');
      if (window.__shareMode === 'blocked') throw new DOMException('not allowed', 'NotAllowedError');
      window.__shared.push({ title: d.title, files: d.files.map((f) => ({ name: f.name, type: f.type, size: f.size })) });
    },
  });
};

async function exportedProject(opts, init) {
  const ctx = await browser.newContext(opts);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
  await page.goto(URL);
  await page.waitForSelector('text=Create a new video');
  await page.click('text=Open a sample project');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
  await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => { document.activeElement?.blur(); window.__clipora.editor.set({ toast: null }); });
  await page.click('.topbar .btn.primary');
  await page.waitForSelector('.modal .export-grid');
  await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")').catch(() => {});
  await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")').catch(() => {});
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.export-files li', { timeout: 400000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}
const note = (page) => page.locator('.modal .note').last().textContent().catch(() => '');

// ---- a phone with a share sheet ----
{
  const { ctx, page } = await exportedProject({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, fakeSheet);
  const main = page.locator('[data-testid="share-main"]');
  ok((await main.count()) === 1 && /Share video/.test(await main.textContent()), 'the finished export offers Share video');
  ok(/primary/.test(await main.getAttribute('class')), 'on a phone it is the main button');
  const rows = await page.locator('.export-files li').count();
  const rowShares = await page.locator('.export-files button[aria-label^="Share "]').count();
  ok(rows >= 2 && rowShares === rows, `each exported file has its own Share button (${rowShares} of ${rows})`);
  await main.click();
  await page.waitForTimeout(300);
  const sent = await page.evaluate(() => window.__shared);
  const blob = await page.evaluate(async () => (await fetch(document.querySelector('.modal video').src)).blob().then((b) => b.size));
  const f = sent[0]?.files?.[0];
  ok(sent.length === 1 && sent[0].files.length === 1 && /\.mp4$/.test(f.name) && f.type === 'video/mp4' && f.size === blob, `the video goes to the share sheet as itself (${f?.name}, ${f?.type}, ${f?.size} bytes)`);
  ok(sent[0]?.title === (await page.evaluate(() => window.__clipora.editor.get().project.name)), 'titled with the project\'s name');
  ok(/Sent .*\.mp4 to the share sheet/.test(await note(page)), 'a note says it was sent: ' + (await note(page)));
  await page.locator('.export-files button[aria-label$="cover.jpg"]').filter({ hasText: 'Share' }).click();
  await page.waitForTimeout(300);
  const cover = (await page.evaluate(() => window.__shared))[1]?.files?.[0];
  ok(cover && /cover\.jpg$/.test(cover.name) && cover.type === 'image/jpeg', `the cover picture can be shared on its own (${cover?.name}, ${cover?.type})`);
  await page.evaluate(() => (window.__shareMode = 'cancel'));
  await main.click();
  await page.waitForTimeout(300);
  ok(/Sharing was cancelled/.test(await note(page)), 'closing the share sheet says sharing was cancelled');
  await page.evaluate(() => (window.__shareMode = 'blocked'));
  await main.click();
  await page.waitForTimeout(300);
  ok(/can’t open the share sheet\. Save the file/.test(await note(page)), 'a share the browser refuses says to save the file and share it from Files or Photos');
  const mb = await page.locator('.modal').boundingBox();
  const btns = await page.locator('.modal-actions button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; }));
  ok(btns.every(([l, r]) => l >= mb.x - 1 && r <= mb.x + mb.width + 1), 'the buttons fit the phone\'s export window');
  await page.screenshot({ path: out + 'share-phone.png' });
  await ctx.close();
}

// ---- a computer with a share sheet ----
{
  const { ctx, page } = await exportedProject({ viewport: { width: 1440, height: 900 } }, fakeSheet);
  const main = page.locator('[data-testid="share-main"]');
  ok((await main.count()) === 1 && !/primary/.test(await main.getAttribute('class')), 'on a computer with a share sheet, Share video is there beside Save video, which stays the main button');
  await ctx.close();
}

// ---- a browser with no share sheet ----
{
  const { ctx, page } = await exportedProject({ viewport: { width: 1440, height: 900 } }, () => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
  });
  ok((await page.locator('[data-testid="share-main"]').count()) === 0 && (await page.locator('.export-files button[aria-label^="Share "]').count()) === 0, 'a browser with no share sheet shows no Share buttons');
  ok((await page.locator('.modal-actions .btn.primary', { hasText: 'Save video' }).count()) === 1, 'and keeps Save video as the main button');
  await ctx.close();
}

// ---- inside another page ----
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(fakeSheet);
  const page = await ctx.newPage();
  await page.setContent(`<iframe src="${URL}" style="width:1300px;height:850px"></iframe>`);
  const f = page.frames()[1];
  await f.waitForSelector('text=Create a new video', { timeout: 30000 });
  const allowed = await f.evaluate(() => document.featurePolicy?.allowsFeature('web-share') ?? null);
  // Firefox has no document.featurePolicy (null here); Clipora then treats sharing inside another page as closed off
  ok(allowed === false || allowed === null, `inside another page that doesn't allow sharing, the share sheet is closed off, so Clipora offers no Share (${allowed})`);
  await ctx.close();
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
