// Step 112 check: glitch on the beat. Colours pulled apart and bands of rows pushed sideways on each beat, drawn the
// same way the export draws frames, and found again in an exported video.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'person.png');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const info = () => page.textContent('[data-testid="beat-hits-info"]');
const C = async (id) => (await P()).clips.find((c) => c.id === id);
const PTS = [];
for (let gy = 0; gy < 18; gy++) for (let gx = 0; gx < 32; gx++) PTS.push([(gx + 0.5) / 32, (gy + 0.5) / 18]);
const still = (t) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts), [t, PTS]);
const diff = (a, b) => a.reduce((s, p, i) => s + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / (a.length * 3);
/** The share of points that changed clearly. */
const changed = (a, b) => a.filter((p, i) => Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]) > 45).length / a.length;
/** The share of points where red and blue moved apart: one up and the other down, or by very different amounts. */
const fringe = (a, b) => a.filter((p, i) => Math.abs((p[0] - b[i][0]) - (p[2] - b[i][2])) > 40).length / a.length;
const same = (a, b) => a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1] && p[2] === b[i][2]);
const slide = async (label, value) => {
  const s = page.locator(`input[aria-label="${label}"]`);
  await s.evaluate((el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await wait(250);
};

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(FIX);
const add = page.locator('button[aria-label="Add person to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await page.hover('.media-card:has-text("person")');
await add.click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
await wait(600);
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips[0].duration = 5;
  e.set({ project: p, selection: [p.clips[0].id] });
});
await wait(300);
const id = (await P()).clips[0].id;
await page.click('.insp-tab:has-text("Animation")');
await page.waitForSelector('[data-testid="beat-hits"]');
ok((await page.inputValue('input[aria-label="Beat glitch"]')) === '0', 'On the beat has a Glitch slider, at Off to start');
ok(/glitch on each beat/.test(await page.textContent('[data-testid="beat-hits"] .kf-hint')), 'its note names the glitch');
const plain = await still(1.45);

// ---- glitch alone ----
await slide('Beat zoom', 0);
ok(await page.locator('[data-testid="beat-hits-apply"]').isDisabled(), 'with everything at Off, Apply waits');
await slide('Beat glitch', 100);
ok(!(await page.locator('[data-testid="beat-hits-apply"]').isDisabled()), 'Glitch alone is enough to apply');
await page.click('[data-testid="beat-hits-apply"]');
await wait(300);
let c = await C(id);
ok(c.beatHits?.glitch === 100 && c.beatHits.zoom === 0 && c.beatHits.hits.length === 9, `Apply puts a glitch on each of the 9 beats (${c.beatHits?.glitch}, ${c.beatHits?.hits.length})`);
const g1 = await still(1.02);
const g1b = await still(1.02);
const g2 = await still(1.07);
const fade = await still(1.31);
const between = await still(1.45);
ok(same(between, plain), 'between beats the photo is as it was');
ok(changed(g1, plain) > 0.04, `on the beat the picture glitches (${(changed(g1, plain) * 100).toFixed(1)}% of points changed)`);
ok(fringe(g1, plain) > 0.02, `the colours are pulled apart (${(fringe(g1, plain) * 100).toFixed(1)}% of points with red and blue apart)`);
ok(same(g1, g1b), 'the same moment draws the same glitch every time, so preview and export match');
ok(!same(g1, g2), 'the glitch jumps to a new pattern a few frames later');
ok(same(fade, plain), 'it is gone 0.3 s after the beat');
await page.evaluate(() => window.__clipora.seek(1.02));
await wait(500);
await page.screenshot({ path: out + 'bg1-glitch.png' });

// ---- strength ----
await slide('Beat glitch', 30);
c = await C(id);
ok(c.beatHits.glitch === 30, 'Glitch can be turned down and is applied at once');
const weak = await still(1.02);
ok(changed(weak, plain) < changed(g1, plain), `a weaker glitch changes less (${(changed(weak, plain) * 100).toFixed(1)}% against ${(changed(g1, plain) * 100).toFixed(1)}%)`);

// ---- with the zoom ----
await slide('Beat zoom', 60);
await slide('Beat glitch', 100);
c = await C(id);
ok(c.beatHits.zoom === 60 && c.beatHits.glitch === 100, 'Glitch works together with the zoom');
const both = await still(1.02);
ok(!same(both, g1) && changed(both, plain) > changed(g1, plain), 'and the glitched frame is zoomed too');
await slide('Beat zoom', 0);

// ---- every 2nd beat ----
await page.click('[aria-label="Which beats to hit"] button:has-text("Every 2nd")');
await wait(300);
ok(same(await still(1.02), plain) && changed(await still(1.52), plain) > 0.04, 'with Every 2nd, 1 s passes without a glitch and 1.5 s glitches');
await page.click('[aria-label="Which beats to hit"] button:has-text("Every beat")');
await wait(300);

// ---- undo ----
await slide('Beat glitch', 0);
c = await C(id);
ok(!c.beatHits, 'turning Glitch back to Off, with nothing else on, takes the hits off');
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(300);
ok((await C(id)).beatHits?.glitch === 100, 'undo brings the glitch back');

// ---- export ----
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(1500);
const seg = (label, text) => `.modal .seg[aria-label="${label}"] button:text-is("${text}")`;
await page.click(seg('Codec', 'H.264'));
await page.click(seg('Format', 'MP4'));
await page.click(seg('Resolution', '480p'));
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
await wait(500);
const frames = await page.evaluate(async () => {
  const v = document.querySelector('.modal video.export-preview, .modal video');
  const b = await (await fetch(v.src)).blob();
  const r = window.__clipora.debug.readMedia;
  return { hit: await r(b, 1.02), next: await r(b, 1.07), still: await r(b, 1.45), late: await r(b, 1.35), other: await r(b, 1.95) };
}).catch((e) => ({ error: String(e) }));
ok(!frames.error && frames.hit.frames === 150, `the export holds all 150 frames (${frames.hit?.frames ?? frames.error})`);
if (!frames.error) {
  const ch = (a, b) => a.filter((p, i) => Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]) > 45).length / a.length;
  ok(ch(frames.hit.grid, frames.still.grid) > 0.04, `its frame on the beat is glitched (${(ch(frames.hit.grid, frames.still.grid) * 100).toFixed(1)}% changed)`);
  ok(ch(frames.next.grid, frames.hit.grid) > 0.01, 'a few frames later the glitch has a new pattern');
  // The video encoder takes a few frames to settle after a big change, so a clean frame just after a glitch can
  // differ a little from one long after it.
  const noise = ch(frames.other.grid, frames.still.grid);
  ok(ch(frames.late.grid, frames.still.grid) < Math.max(0.03, noise * 2), `and by 0.35 s after the beat the picture is clean (${(ch(frames.late.grid, frames.still.grid) * 100).toFixed(1)}%, two clean frames differ by ${(noise * 100).toFixed(1)}%)`);
}
await page.click('.modal button[aria-label="Close"]');

// ---- reload ----
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await wait(600);
}
ok((await C(id))?.beatHits?.glitch === 100, 'the glitch is still there after a reload');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id);
await wait(300);
await page.click('.insp-tab:has-text("Animation")');
await page.waitForSelector('[data-testid="beat-hits"]');
ok((await page.inputValue('input[aria-label="Beat glitch"]')) === '100', 'and the slider shows it');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
