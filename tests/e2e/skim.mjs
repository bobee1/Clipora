// Step 67 check: the preview axis. Pointing at the timeline shows that frame in the preview without moving the playhead.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const head = () => page.evaluate(() => window.__clipora.editor.get().playhead ?? null);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(700); };
const grab = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const o = [];
  for (let y = 3; y < cv.height - 3; y += 6) for (let x = 3; x < cv.width - 3; x += 6) { const i = (y * cv.width + x) * 4; o.push([d[i], d[i + 1], d[i + 2]]); }
  return o;
});
const diff = (a, b) => a.reduce((s, p, i) => s + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / (a.length * 3);
const mainId = (p) => p.tracks.find((t) => t.kind === 'main').id;
const mains = (p) => p.clips.filter((c) => c.trackId === mainId(p)).sort((a, b) => a.start - b.start);
const btn = page.locator('button[aria-label="Preview axis"]');
const line = page.locator('[data-testid="skim-line"]');
const playheadT = () => page.evaluate(() => {
  const el = document.querySelector('.playhead');
  const m = /translateX\(([-\d.]+)px\)/.exec(el.style.transform);
  return (m ? +m[1] : 0) / window.__clipora.editor.get().zoom;
});
// The screen x of a time on the timeline, and a y on the ruler.
const xy = (t) => page.evaluate((t) => {
  const sc = document.querySelector('.tl-scroll');
  const r = sc.getBoundingClientRect();
  return { x: r.left + t * window.__clipora.editor.get().zoom - sc.scrollLeft, y: r.top + 10 };
}, t);
const hover = async (t) => { const p = await xy(t); await page.mouse.move(p.x, p.y, { steps: 4 }); await wait(700); };
const away = async () => { await page.mouse.move(700, 120, { steps: 3 }); await wait(700); };
const lineShown = () => line.evaluate((el) => el.style.display !== 'none');
const lineT = () => line.evaluate((el) => {
  const m = /translateX\(([-\d.]+)px\)/.exec(el.style.transform);
  return (m ? +m[1] : 0) / window.__clipora.editor.get().zoom;
});

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
ok((await btn.count()) === 1, 'the timeline toolbar has a Preview axis button');
ok((await btn.getAttribute('aria-pressed')) === 'false', 'the preview axis starts off');
const p = await P();
const [m1, , m3] = mains(p);
await page.click('button[aria-label="Fit the whole video"]');
await wait(500);
await seek(m1.start + 0.4);
const atHead = await grab();
const tSkim = m3.start + 1;
await seek(tSkim);
const atSkim = await grab();
await seek(m1.start + 0.4);
ok(diff(atHead, atSkim) > 8, `the two test frames differ (${diff(atHead, atSkim).toFixed(1)})`);

// Off: pointing at the timeline changes nothing.
await hover(tSkim);
ok(!(await lineShown()), 'with it off, no pointer line shows');
ok(diff(await grab(), atHead) < 3, 'with it off, the preview keeps the playhead frame');
await away();

await btn.click();
await wait(300);
ok((await btn.getAttribute('aria-pressed')) === 'true', 'the button turns it on');
ok((await page.evaluate(() => localStorage.getItem('clipora.previewAxis'))) === '1', 'the setting is kept in this browser');

await hover(tSkim);
ok(await lineShown(), 'a line follows the pointer on the timeline');
const lt = await lineT();
ok(Math.abs(lt - tSkim) < 0.15, `the line sits under the pointer (${lt.toFixed(2)} s, wanted ${tSkim.toFixed(2)} s)`);
const shown = await grab();
ok(diff(shown, atSkim) < 4, `the preview shows the frame under the pointer (${diff(shown, atSkim).toFixed(1)} from it, ${diff(shown, atHead).toFixed(1)} from the playhead's)`);
ok(Math.abs((await playheadT()) - (m1.start + 0.4)) < 0.05, 'the playhead stays where it was');
const fps = p.fps;
ok(Math.abs(lt * fps - Math.round(lt * fps)) < 0.01, 'the pointer time lands on a whole frame');

// Moving along the timeline follows the pointer, also over the clips themselves.
const mid = await page.evaluate(() => {
  const el = document.querySelector('.track-row.main');
  const r = el.getBoundingClientRect();
  return r.top + r.height / 2;
});
const pm = await xy(m1.start + 0.4);
await page.mouse.move(pm.x, mid, { steps: 4 });
await wait(700);
ok(diff(await grab(), atHead) < 4, 'pointing at the first clip on its track shows its frame');

// Leaving the timeline goes back to the playhead's frame.
await hover(tSkim);
await away();
ok(!(await lineShown()), 'the line goes when the pointer leaves the timeline');
ok(diff(await grab(), atHead) < 3, "the preview goes back to the playhead's frame");

// Past the end there is nothing to show, so the preview keeps the playhead's frame.
const dEnd = p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
const pe = await xy(dEnd + 0.6);
const vis = await page.evaluate(() => document.querySelector('.tl-scroll').getBoundingClientRect().right);
if (pe.x < vis - 4) {
  await page.mouse.move(pe.x, pe.y, { steps: 4 });
  await wait(700);
  ok(!(await lineShown()), 'past the end of the video the line does not show');
  ok(diff(await grab(), atHead) < 3, "past the end the preview keeps the playhead's frame");
  await away();
} else ok(true, 'past the end is off screen at this zoom');

// A click on the ruler moves the playhead there, as always, and the preview shows it.
await hover(tSkim);
const pc = await xy(tSkim);
await page.mouse.down();
await page.mouse.up();
await wait(700);
ok(Math.abs((await playheadT()) - tSkim) < 0.1, `a click on the ruler still moves the playhead (${(await playheadT()).toFixed(2)} s)`);
await away();
ok(diff(await grab(), atSkim) < 4, 'after the click the preview shows the new playhead frame');

// Playing ignores the pointer.
await seek(m1.start + 0.4);
await hover(tSkim);
await page.evaluate(() => window.__clipora.app && document.querySelector('button[aria-label="Play"]').click());
await wait(900);
const playing = await page.evaluate(() => window.__clipora.editor.get().playing);
const ph = await playheadT();
ok(playing && ph > m1.start + 0.6 && ph < m3.start, `playing goes on from the playhead, not the pointer (${ph.toFixed(2)} s)`);
ok(!(await lineShown()), 'the line hides when playing starts');
await page.evaluate(() => document.querySelector('button[aria-label="Pause"]').click());
await wait(400);
await away();

// The setting comes back after a reload, and S turns it off.
await page.reload();
await page.waitForFunction(() => !!window.__clipora, null, { timeout: 60000 });
await wait(800);
await page.locator('.project-card, .ratio-pick').first().waitFor({ timeout: 30000 }).catch(() => {});
const card = page.locator('.project-card').first();
if (await card.count()) await card.click(); else await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length > 0 && !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
ok((await btn.getAttribute('aria-pressed')) === 'true', 'it is still on after a reload');
await blur();
await page.keyboard.press('s');
await wait(300);
ok((await btn.getAttribute('aria-pressed')) === 'false', 'S turns it off');
await page.keyboard.press('s');
await wait(300);
ok((await btn.getAttribute('aria-pressed')) === 'true', 'S turns it back on');
const sheet = await page.evaluate(() => {
  document.querySelector('button[aria-label="Keyboard shortcuts"]')?.click();
  return true;
});
await wait(400);
const listed = await page.locator('text=Preview axis on or off').count();
ok(listed > 0 || !sheet, 'the shortcut sheet lists it');
await page.keyboard.press('Escape');
await page.screenshot({ path: out + 'skim.png' });
ok(errs.length === 0, 'no errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
