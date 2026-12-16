// Polish pass checks: tab rows that scroll, the rotate knob's place, text style tiles, clip names, steady sound.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1024, height: 700 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const setNum = async (label, v) => {
  const box = page.locator(`input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(150);
};
const inside = (a, b, slack = 1) => a.x >= b.x - slack && a.y >= b.y - slack && a.x + a.width <= b.x + b.width + slack && a.y + a.height <= b.y + b.height + slack;
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

await page.goto(URL);
await page.waitForSelector('text=Create a new video');
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 120000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 120000 });
await page.waitForTimeout(800);

// ---- the asset tab row at 1024 px
const strip = page.locator('.tabstrip:has(.asset-tabs)');
ok(await strip.evaluate(e => e.classList.contains('more-r')), 'a narrow window marks that more asset tabs are to the right');
ok(await page.locator('.tabstrip:has(.asset-tabs) .ts-arrow.r').isVisible(), 'and shows a right arrow');
ok(!(await strip.evaluate(e => e.classList.contains('more-l'))), 'with no left arrow at the start');
await page.click('.tabstrip:has(.asset-tabs) .ts-arrow.r');
await page.waitForTimeout(600);
const sl = await page.locator('.asset-tabs').evaluate(e => e.scrollLeft);
ok(sl > 10, `the right arrow scrolls the row (${sl} px)`);
ok(await strip.evaluate(e => e.classList.contains('more-l')), 'then a left arrow shows');
await page.click('.tabstrip:has(.asset-tabs) .ts-arrow.l');
await page.waitForTimeout(600);
ok((await page.locator('.asset-tabs').evaluate(e => e.scrollLeft)) < 2, 'the left arrow scrolls back');
// keyboard: focus the open tab, End goes to the last tab and brings it into view
await page.locator('.asset-tab.on').focus();
await page.keyboard.press('End');
await page.waitForTimeout(200);
ok((await page.evaluate(() => window.__clipora.editor.get().assetTab)) === 'layout', 'End opens the last asset tab');
const lastBox = await page.locator('.asset-tab.on').boundingBox();
const rowBox = await page.locator('.asset-tabs').boundingBox();
ok(inside(lastBox, rowBox), 'and scrolls it fully into view');
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(100);
ok((await page.evaluate(() => window.__clipora.editor.get().assetTab)) === 'media', 'ArrowRight wraps round to the first tab');
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(100);
ok((await page.evaluate(() => window.__clipora.editor.get().assetTab)) === 'layout', 'ArrowLeft goes back');
// mouse wheel
await page.keyboard.press('Home');
await page.waitForTimeout(150);
await page.locator('.asset-tabs').hover();
await page.mouse.wheel(0, 120);
await page.waitForTimeout(200);
ok((await page.locator('.asset-tabs').evaluate(e => e.scrollLeft)) > 10, 'the mouse wheel scrolls the tab row');
await page.screenshot({ path: out + 'polish-tabs-1024.png' });

// ---- the property tabs of a video clip
const p = await P();
const vid = p.clips.find(c => c.kind === 'video');
await page.click(`[data-clip="${vid.id}"]`, { position: { x: 40, y: 30 } });
await page.waitForTimeout(300);
const istrip = page.locator('.tabstrip:has(.insp-tabs)');
ok(await istrip.evaluate(e => e.classList.contains('more-r')), 'the property tabs of a video show that more are to the right');
await page.locator('.insp-tab.on').focus();
await page.keyboard.press('End');
await page.waitForTimeout(250);
const lastI = await page.locator('.insp-tab.on').innerText();
ok(lastI === 'Speed', `End opens the last property tab (${lastI})`);
ok(inside(await page.locator('.insp-tab.on').boundingBox(), await page.locator('.insp-tabs').boundingBox()), 'and it is fully in view');
const arrowL = await page.locator('.tabstrip:has(.insp-tabs) .ts-arrow.l').boundingBox();
ok(arrowL && !overlaps(arrowL, await page.locator('.insp-tab.on').boundingBox()), 'clear of the left arrow');
await page.keyboard.press('Home');
await page.waitForTimeout(200);
await page.locator('.insp-tab', { hasText: 'Cutout' }).evaluate(e => e.click());
await page.waitForTimeout(250);
ok(inside(await page.locator('.insp-tab.on').boundingBox(), await page.locator('.insp-tabs').boundingBox()), 'a tab opened from elsewhere scrolls into view too');

// ---- the rotate knob
await page.setViewportSize({ width: 1280, height: 720 });
await page.locator('.insp-tab', { hasText: 'Video' }).click();
await page.waitForTimeout(300);
const spot = () => page.locator('.cv-rotate').getAttribute('data-spot');
const knobClear = async () => {
  const k = await page.locator('.cv-rotate').boundingBox();
  const bar = await page.locator('.player-bar').boundingBox();
  return !overlaps(k, bar);
};
ok((await spot()) === 'inside', `a clip that fills the frame keeps the rotate knob inside its box (${await spot()})`);
ok(await knobClear(), 'so it stays off the player controls');
await setNum('Scale', 50);
ok((await spot()) === 'below', `a smaller clip has the knob below it (${await spot()})`);
await setNum('Position Y', 250);
ok((await spot()) === 'above', `a clip near the bottom has the knob above it (${await spot()})`);
ok(await knobClear(), 'clear of the player controls');
await page.screenshot({ path: out + 'polish-rotate.png' });
// the knob still turns the clip from its new place
const kb = await page.locator('.cv-rotate').boundingBox();
const bb = await page.locator('.cv-box').boundingBox();
await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2);
await page.mouse.down();
await page.mouse.move(bb.x + bb.width + 60, bb.y + bb.height / 2, { steps: 8 });
await page.mouse.up();
const rot = (await P()).clips.find(c => c.id === vid.id).transform.rotation.value;
ok(Math.abs(rot) > 20, `dragging the knob above the box turns the clip (${Math.round(rot)}°)`);
await page.keyboard.press('Control+z');
await page.keyboard.press('Control+z');
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);

// ---- the selected clip's name clears its trim handles
const lab = await page.locator(`[data-clip="${vid.id}"] .clip-label span`).first().boundingBox();
const hl = await page.locator(`[data-clip="${vid.id}"] .handle.l`).boundingBox();
ok(lab.x >= hl.x + hl.width, `the selected clip's name starts after its left handle (${Math.round(lab.x)} vs ${Math.round(hl.x + hl.width)})`);

// ---- text style tiles fit their words
await page.click('.asset-tab:has-text("Text")');
await page.waitForTimeout(800);
const fits = await page.locator('.text-preset').evaluateAll(tiles => tiles.map(t => { const a = t.getBoundingClientRect(), s = t.firstElementChild.getBoundingClientRect(); return { name: t.title.split(':')[0], ok: s.left >= a.left - 0.5 && s.right <= a.right + 0.5 }; }));
const bad = fits.filter(f => !f.ok).map(f => f.name);
ok(fits.length >= 6 && bad.length === 0, `every text style fits its tile (${fits.length} tiles${bad.length ? ', cut: ' + bad.join(', ') : ''})`);
await page.screenshot({ path: out + 'polish-text-tiles.png' });

// ---- steady music is not one long pause
await page.click(`[data-clip="${vid.id}"]`, { position: { x: 40, y: 30 } });
await page.locator('.insp-tab', { hasText: 'Audio' }).click();
await page.waitForTimeout(600);
const hint = await page.locator('[data-testid=silence-hint]').innerText();
ok(/No pauses/.test(hint), `the sample's steady sound has no pauses (${hint.slice(0, 60)})`);
ok((await page.locator(`[data-clip="${vid.id}"] .pause-mark`).count()) === 0, 'and none are marked on the clip');

// ---- second look (P4): Escape closes the Export window; the home screen's shapes stay on one row
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await page.click('button:has-text("Export")');
await page.waitForSelector('.export-modal');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
ok((await page.locator('.export-modal').count()) === 0, 'Escape closes the Export window');
await page.click('button[aria-label="Back to projects"]');
await page.waitForSelector('.ratio-pick');
for (const [w, h] of [[1024, 700], [1280, 800], [1920, 1080]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(250);
  const tops = await page.locator('.ratio-pick').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
  ok(tops.length === 5 && new Set(tops).size === 1, `at ${w} px the five shapes sit in one row (${tops.join(', ')})`);
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
