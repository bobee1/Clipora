// Step 128 check: the phone layout. Windows under 900 by 560 get the preview over the timeline, a row of tools
// along the bottom and tool panels that slide up; a phone on its side puts the preview beside the timeline. Touch:
// a tap picks a clip, a picked clip moves under the finger, a swipe pans the timeline, two fingers pinch it, the
// ruler takes a finger to move the playhead. Settings > Screen picks the layout by hand.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];

async function phone(vp) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.waitForSelector('text=Create a new video');
  return { ctx, page };
}
async function sample(page) {
  await page.locator('text=Open a sample project').tap();
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
  await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
  await page.waitForTimeout(1200);
}
const P = (page) => page.evaluate(() => window.__clipora.editor.get().project);
const sel = (page) => page.evaluate(() => window.__clipora.editor.get().selection);
const box = (page, s) => page.locator(s).first().boundingBox();
/** Fingers through the browser's own touch input, so taps, pans and pinches go through the real gesture code. */
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  return {
    async drag(from, to, steps = 12, hold = 0) {
      await send('touchStart', [from]);
      if (hold) await page.waitForTimeout(hold);
      for (let i = 1; i <= steps; i++) {
        await send('touchMove', [[from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]]);
        await page.waitForTimeout(16);
      }
      await send('touchEnd', []);
      await page.waitForTimeout(300);
    },
    async pinch(c, d0, d1, steps = 10) {
      await send('touchStart', [[c[0] - d0 / 2, c[1]], [c[0] + d0 / 2, c[1]]]);
      for (let i = 1; i <= steps; i++) {
        const d = d0 + ((d1 - d0) * i) / steps;
        await send('touchMove', [[c[0] - d / 2, c[1]], [c[0] + d / 2, c[1]]]);
        await page.waitForTimeout(16);
      }
      await send('touchEnd', []);
      await page.waitForTimeout(300);
    },
  };
}

// ---- a phone held upright ----
{
  const { ctx, page } = await phone({ width: 390, height: 844 });
  ok((await page.locator('[data-testid="small-screen"]').count()) === 0, 'a 390 by 844 phone gets no "bigger screen" notice');
  const homeW = await page.evaluate(() => document.querySelector('.home').scrollWidth);
  ok(homeW <= 390, `the home screen fits the phone's width (${homeW} px)`);
  await sample(page);
  ok((await page.getAttribute('.editor', 'data-layout')) === 'phone', 'the editor opens in the phone layout');
  ok((await page.locator('.asset-panel').count()) === 0 && (await page.locator('.inspector').count()) === 0, 'the media and properties panels stay closed until a tool opens them');
  const ex = await box(page, '.topbar .btn.primary');
  ok(ex && ex.x >= 0 && ex.x + ex.width <= 390, 'Export is on screen in the top bar');
  const wide = await page.evaluate(() => Math.max(document.querySelector('.editor').scrollWidth, document.documentElement.scrollWidth));
  ok(wide <= 390, `nothing sticks out past the screen's edge (${wide} px)`);
  const pl = await box(page, '.player-frame');
  const tl = await box(page, '.timeline');
  const tools = await box(page, '.phone-tools');
  ok(pl && tl && tools && pl.y + pl.height <= tl.y && tl.y + tl.height <= tools.y + 1, 'the preview sits over the timeline, with the tools along the bottom');
  ok(pl.width >= 340, `the preview uses the phone's width (${Math.round(pl.width)} px)`);
  ok(tools.y + tools.height <= 844 + 1, 'the tool row is on screen');
  const labels = await page.locator('.phone-tool span').allTextContents();
  ok(['Edit', 'Media', 'Audio', 'Text', 'Stickers', 'Effects', 'Transitions', 'Filters', 'Adjust', 'Layout', 'Brand'].every((l) => labels.includes(l)), 'the tool row has Edit and every asset tab: ' + labels.join(', '));
  ok(/Tap play/.test((await page.locator('.toast').textContent().catch(() => '')) || ''), 'the sample project\'s note says to tap play, not press Space');
  const toast = await box(page, '.toast');
  ok(!toast || toast.y + toast.height <= tools.y, 'notes show above the tool row');
  await page.screenshot({ path: out + 'phone-1-editor.png' });

  // the tool panels
  await page.locator('.phone-tool', { hasText: 'Text' }).tap();
  await page.waitForSelector('[data-testid="phone-sheet"]');
  await page.waitForTimeout(400);
  const sh = await box(page, '[data-testid="phone-sheet"]');
  ok(sh && sh.y > pl.y && sh.y + sh.height <= tools.y + 1, 'Text opens a panel that slides up over the timeline, above the tool row');
  ok((await page.locator('.phone-sheet-head b').textContent()) === 'Text', 'the panel is named Text');
  ok((await page.locator('.phone-sheet .asset-tabs').isVisible()) === false, 'the panel has no second row of asset tabs');
  const n0 = (await P(page)).clips.length;
  await page.locator('.phone-sheet .asset-content button', { hasText: 'Add text' }).first().tap();
  await page.waitForTimeout(400);
  ok((await P(page)).clips.length === n0 + 1, 'Add text in the panel adds a text clip');
  await page.screenshot({ path: out + 'phone-2-text.png' });
  await page.locator('.phone-tool', { hasText: 'Text' }).tap();
  await page.waitForTimeout(200);
  ok((await page.locator('[data-testid="phone-sheet"]').count()) === 0, 'tapping Text again closes the panel');
  await page.locator('.phone-tool', { hasText: 'Effects' }).tap();
  await page.waitForTimeout(300);
  ok((await page.locator('.phone-sheet-head b').textContent()) === 'Effects', 'Effects opens its own panel');
  await page.getByRole('button', { name: 'Close Effects' }).tap();
  await page.waitForTimeout(200);
  ok((await page.locator('[data-testid="phone-sheet"]').count()) === 0, 'the panel\'s close button closes it');

  // tap to pick, drag a picked clip to move it
  await page.evaluate(() => { window.__clipora.editor.set({ selection: [], zoom: 60 }); document.querySelector('.tl-scroll').scrollLeft = 0; });
  await page.waitForTimeout(400);
  const f = await fingers(page);
  const p0 = await P(page);
  const music = p0.clips.find((c) => c.kind === 'text' && c.start > 0);
  const mb = await page.locator(`[data-clip="${music.id}"]`).boundingBox();
  const mx = mb.x + mb.width / 2;
  await f.drag([mx, mb.y + mb.height / 2], [mx, mb.y + mb.height / 2], 1);
  ok((await sel(page)).join() === music.id, 'a tap on a clip picks it');
  ok(await page.locator('.phone-tool.hot', { hasText: 'Edit' }).count() === 1, 'Edit lights up once a clip is picked');
  const pt = await page.locator(`[data-clip="${music.id}"]`).evaluate((el) => getComputedStyle(el).touchAction);
  ok(pt === 'none', `the picked clip takes the finger (touch-action ${pt})`);
  await f.drag([mx, mb.y + mb.height / 2], [mx + 80, mb.y + mb.height / 2], 14);
  const moved = (await P(page)).clips.find((c) => c.id === music.id).start;
  ok(moved > music.start + 0.3, `dragging the picked clip moves it later (${music.start.toFixed(2)} s to ${moved.toFixed(2)} s)`);
  await page.evaluate(() => window.__clipora.undo?.() ?? document.querySelector('[aria-label^="Undo"]')?.click());
  await page.waitForTimeout(300);

  // a swipe on a clip that isn't picked pans the timeline and leaves it where it is
  await page.evaluate(() => window.__clipora.editor.set({ selection: [], zoom: 120 }));
  await page.waitForTimeout(400);
  const sc0 = await page.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
  const main = (await P(page)).clips.find((c) => c.kind === 'audio');
  const vb = await page.locator(`[data-clip="${main.id}"]`).boundingBox();
  const y = vb.y + vb.height / 2;
  await f.drag([300, y], [80, y], 16);
  await page.waitForTimeout(400);
  const sc1 = await page.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
  ok(sc1 > sc0 + 60, `a swipe pans the timeline (${Math.round(sc0)} to ${Math.round(sc1)} px)`);
  const p1 = await P(page);
  ok(p1.clips.every((c) => p0.clips.find((d) => d.id === c.id)?.start === c.start || c.kind === 'text'), 'and moves no clip');
  ok((await sel(page)).length === 0, 'and picks no clip');

  // pinch to zoom
  const z0 = await page.evaluate(() => window.__clipora.editor.get().zoom);
  const sb = await box(page, '.tl-scroll');
  await f.pinch([sb.x + sb.width / 2, sb.y + sb.height / 2], 80, 220);
  const z1 = await page.evaluate(() => window.__clipora.editor.get().zoom);
  ok(z1 > z0 * 1.8, `two fingers spread zoom the timeline in (${Math.round(z0)} to ${Math.round(z1)} px a second)`);
  await f.pinch([sb.x + sb.width / 2, sb.y + sb.height / 2], 220, 80);
  const z2 = await page.evaluate(() => window.__clipora.editor.get().zoom);
  ok(z2 < z1 / 1.8, `and pinched together zoom it out (${Math.round(z2)})`);
  const scale = await page.evaluate(() => window.visualViewport.scale);
  ok(Math.abs(scale - 1) < 0.01, 'the pinch zooms the timeline, not the page');

  // a finger on the ruler moves the playhead; a tap on empty timeline clears the pick
  await page.evaluate(() => { document.querySelector('.tl-scroll').scrollLeft = 0; window.__clipora.editor.set({ zoom: 20 }); });
  await page.waitForTimeout(400);
  const rb = await box(page, '.ruler');
  await f.drag([rb.x + 40, rb.y + 12], [rb.x + 200, rb.y + 12], 10);
  const ph = await page.evaluate(() => window.__clipora.getPlayhead());
  ok(ph > 3, `dragging along the ruler moves the playhead (${ph.toFixed(2)} s)`);
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), music.id);
  await page.waitForTimeout(200);
  const tb = await box(page, '.tl-scroll');
  await f.drag([tb.x + tb.width - 20, tb.y + tb.height - 12], [tb.x + tb.width - 20, tb.y + tb.height - 12], 1);
  ok((await sel(page)).length === 0, 'a tap on empty timeline clears the pick');

  // Edit opens the picked clip's properties
  await page.evaluate(() => { window.__clipora.editor.set({ zoom: 60 }); document.querySelector('.tl-scroll').scrollLeft = 0; });
  await page.waitForTimeout(400);
  const mb3 = await page.locator(`[data-clip="${music.id}"]`).boundingBox();
  await f.drag([mb3.x + mb3.width / 2, mb3.y + mb3.height / 2], [mb3.x + mb3.width / 2, mb3.y + mb3.height / 2], 1);
  await page.locator('.phone-tool', { hasText: 'Edit' }).tap();
  await page.waitForSelector('.phone-sheet .inspector');
  ok((await page.locator('.phone-sheet .insp-tab').allTextContents()).some((t) => /Text/.test(t)), 'Edit shows the picked clip\'s own property tabs: ' + (await page.locator('.phone-sheet .insp-tab').allTextContents()).join(', '));
  await page.screenshot({ path: out + 'phone-3-edit.png' });
  await page.getByRole('button', { name: 'Close Edit' }).tap();

  // play, and export
  await page.locator('.play-btn').tap();
  await page.waitForTimeout(1200);
  ok(await page.evaluate(() => window.__clipora.editor.get().playing), 'the play button plays');
  await page.locator('.play-btn').tap();
  await page.locator('.topbar .btn.primary').tap();
  await page.waitForSelector('.modal');
  const mb2 = await box(page, '.modal');
  ok(mb2 && mb2.x >= 0 && mb2.x + mb2.width <= 391, `the export window fits the phone (${Math.round(mb2.width)} px wide)`);
  await page.screenshot({ path: out + 'phone-4-export.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  if (await page.locator('.modal').count()) await page.locator('.modal [aria-label="Close"]').first().tap();

  // Settings > Screen
  await page.locator('[aria-label="Settings"]').tap();
  const seg = page.getByRole('radiogroup', { name: 'Layout' });
  ok((await seg.getByRole('radio').allTextContents()).join() === 'Automatic,Computer,Phone', 'Settings > Screen offers Automatic, Computer and Phone');
  ok((await seg.getByRole('radio', { name: 'Automatic' }).getAttribute('aria-checked')) === 'true', 'Automatic is picked to start');
  await seg.getByRole('radio', { name: 'Computer' }).tap();
  await page.waitForTimeout(300);
  ok((await page.getAttribute('.editor', 'data-layout')) === 'computer', 'Computer puts the side-by-side layout on the phone');
  const small = page.locator('[data-testid="small-screen"]');
  ok((await small.count()) === 1 && /picked the computer layout/.test(await small.textContent()), 'and says it needs a bigger window, pointing back to Settings');
  await page.evaluate(() => localStorage.getItem('clipora.layout')).then((v) => ok(v === 'computer', 'the choice is kept in this browser'));
  await page.evaluate(() => localStorage.removeItem('clipora.layout'));
  await page.reload();
  await page.waitForSelector('text=Create a new video');
  ok((await small.count()) === 0, 'back on Automatic, the notice is gone');
  await ctx.close();
}

// ---- a phone on its side ----
{
  const { ctx, page } = await phone({ width: 844, height: 390 });
  await sample(page);
  ok((await page.getAttribute('.editor', 'data-layout')) === 'phone-wide', 'a phone on its side gets the wide phone layout');
  const pl = await box(page, '.player-frame');
  const tl = await box(page, '.timeline');
  ok(pl && tl && pl.x + pl.width <= tl.x && Math.abs(pl.y - tl.y) < 80, 'the preview sits beside the timeline');
  const wide = await page.evaluate(() => document.querySelector('.editor').scrollWidth);
  ok(wide <= 844, `nothing sticks out past the edge (${wide} px)`);
  await page.locator('.phone-tool', { hasText: 'Audio' }).tap();
  await page.waitForSelector('[data-testid="phone-sheet"]');
  const sh = await box(page, '[data-testid="phone-sheet"]');
  ok(sh.x > pl.x + pl.width / 2 && sh.y < 120, 'its panels open down the right side, leaving the preview in view');
  await page.screenshot({ path: out + 'phone-5-wide.png' });
  await ctx.close();
}

// ---- a computer window ----
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.goto(URL);
  await page.waitForSelector('text=Create a new video');
  await page.click('text=Open a sample project');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
  await page.waitForTimeout(800);
  ok((await page.getAttribute('.editor', 'data-layout')) === 'computer', 'a 1440 by 900 window keeps the computer layout');
  ok((await page.locator('.phone-tools').count()) === 0 && (await page.locator('.asset-panel').count()) === 1 && (await page.locator('.inspector').count()) === 1, 'with media and properties side by side and no tool row');
  ok(/Press Space/.test((await page.locator('.toast').textContent().catch(() => '')) || ''), 'its sample note still says to press Space');
  await page.click('[aria-label="Settings"]');
  await page.getByRole('radiogroup', { name: 'Layout' }).getByRole('radio', { name: 'Phone' }).click();
  await page.waitForTimeout(300);
  ok((await page.getAttribute('.editor', 'data-layout')) === 'phone', 'Settings > Screen > Phone gives a computer the phone layout');
  await page.getByRole('radiogroup', { name: 'Layout' }).getByRole('radio', { name: 'Automatic' }).click();
  await page.waitForTimeout(300);
  ok((await page.getAttribute('.editor', 'data-layout')) === 'computer', 'and Automatic brings the computer layout back');
  // a window made narrower switches over by itself
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 700, height: 800 });
  await page.waitForTimeout(400);
  ok((await page.getAttribute('.editor', 'data-layout')) === 'phone', 'a window made narrower than 900 switches to the phone layout');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);
  ok((await page.getAttribute('.editor', 'data-layout')) === 'computer', 'and back when it is widened again');
  ok((await page.evaluate(() => window.__clipora.editor.get().project.clips.length)) >= 5, 'the project is unchanged by the switch');
  await ctx.close();
}

ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
