// Step 109 check: beat zoom and flash. A zoom punch, shake or white flash on each beat, from a steady tempo or the
// music, drawn the same way the export draws frames.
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
for (const x of [0.2, 0.35, 0.5, 0.65, 0.8]) for (const y of [0.2, 0.5, 0.8]) PTS.push([x, y]);
const still = (t) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts), [t, PTS]);
const diff = (a, b) => a.reduce((s, p, i) => s + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / (a.length * 3);
const mean = (a) => a.reduce((s, p) => s + p[0] + p[1] + p[2], 0) / (a.length * 3);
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
ok(true, 'a photo’s Animation tab has On the beat');
ok((await page.inputValue('input[aria-label="Beat zoom"]')) === '60' && (await page.inputValue('input[aria-label="Beat flash"]')) === '0', 'it starts with a zoom of 60 and no shake or flash');
ok((await page.inputValue('select[aria-label="Beats for the hits"]')) === 'tempo' && /^9 hits in this clip/.test(await info()), `with no music it uses a steady 120 beats a minute (${await info()})`);
const plain = await still(1.45);

// ---- zoom ----
await page.click('[data-testid="beat-hits-apply"]');
await wait(300);
let c = await C(id);
ok(c.beatHits?.zoom === 60 && c.beatHits.hits.length === 9 && c.beatHits.hits[0] === 0.5 && c.beatHits.hits[8] === 4.5, `Apply puts a hit on each beat (${c.beatHits?.hits.join(', ')})`);
const z0 = await still(0.3), zHit = await still(1.05), zAfter = await still(1.45);
ok(diff(z0, zAfter) < 1 && diff(zAfter, plain) < 1, `between beats the photo is as it was (${diff(z0, zAfter).toFixed(2)})`);
ok(diff(zHit, zAfter) > 12, `on the beat it zooms in (${diff(zHit, zAfter).toFixed(1)} apart)`);
await page.evaluate(() => window.__clipora.seek(1.05));
await wait(500);
await page.screenshot({ path: out + 'bh1-zoom.png' });

// ---- flash ----
await slide('Beat flash', 100);
c = await C(id);
ok(c.beatHits.flash === 100, 'Flash can be turned up and is applied at once');
const fHit = await still(1.0), fAfter = await still(1.35);
ok(mean(fHit) > 215, `on the beat the frame flashes white (mean ${mean(fHit).toFixed(0)})`);
ok(diff(fAfter, plain) < 3, `it clears before the next beat (${diff(fAfter, plain).toFixed(2)})`);

// ---- shake alone ----
await slide('Beat shake', 80);
await slide('Beat zoom', 0);
await slide('Beat flash', 0);
c = await C(id);
ok(c.beatHits.zoom === 0 && c.beatHits.flash === 0 && c.beatHits.shake === 80, 'Shake alone can be used');
const sHit = await still(1.07), sAfter = await still(1.45);
ok(diff(sHit, sAfter) > 6 && diff(sAfter, plain) < 1, `on the beat the frame shakes (${diff(sHit, sAfter).toFixed(1)} apart), and settles`);
await slide('Beat shake', 0);
c = await C(id);
ok(!c.beatHits, 'with everything at Off, the hits come off');
ok(await page.locator('[data-testid="beat-hits-apply"]').isDisabled(), 'and Apply waits until something is turned on');

// ---- which beats, tempo ----
await slide('Beat zoom', 60);
await page.click('[data-testid="beat-hits-apply"]');
await wait(200);
await page.click('[aria-label="Which beats to hit"] button:has-text("Every 2nd")');
await wait(300);
c = await C(id);
ok(c.beatHits.hits.join(',') === '0.5,1.5,2.5,3.5,4.5' && /^5 hits/.test(await info()), `Every 2nd hits half the beats (${c.beatHits.hits.join(', ')})`);
ok(diff(await still(1.05), plain) < 1 && diff(await still(1.55), plain) > 12, 'so 1 s passes without a zoom and 1.5 s zooms');
await page.fill('input[aria-label="Hits tempo in beats a minute"]', '60');
await wait(300);
c = await C(id);
ok(c.beatHits.bpm === 60 && c.beatHits.hits.join(',') === '1,3', `a tempo of 60 hits at 1 s and 3 s (${c.beatHits.hits.join(', ')})`);

// ---- remove, undo ----
await page.click('[data-testid="beat-hits-remove"]');
await wait(300);
ok(!(await C(id)).beatHits && diff(await still(1.05), plain) < 1, 'Remove takes the hits off');
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(300);
ok((await C(id)).beatHits?.bpm === 60, 'undo brings them back');

// ---- with the music ----
await page.click('.asset-tab:has-text("Audio")');
await page.click('.asset-nav button:has-text("Music")');
await page.evaluate(() => window.__clipora.seek(0));
await page.locator('[data-music="sunday-drive"] button[aria-label="Add Sunday Drive"]').click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 2, null, { timeout: 30000 });
await idle();
await wait(800);
const song = (await P()).clips.find((x) => x.kind === 'audio');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id);
await wait(300);
await page.click('.insp-tab:has-text("Animation")');
await page.waitForSelector('[data-testid="beat-hits"]');
await page.selectOption('select[aria-label="Beats for the hits"]', song.id);
await page.click('[aria-label="Which beats to hit"] button:has-text("Every beat")');
await wait(300);
c = await C(id);
const gaps = c.beatHits.hits.slice(1).map((h, i) => h - c.beatHits.hits[i]);
const g = gaps.reduce((a, b) => a + b, 0) / gaps.length;
ok(c.beatHits.source === song.id && c.beatHits.hits.length >= 8 && Math.abs(g - 60 / 112) < 0.02, `the hits follow the music at 112 beats a minute (${c.beatHits.hits.length} hits, ${g.toFixed(3)} s apart)`);
ok(/Apply again/.test(await page.textContent('[data-testid="beat-hits-apply"]')), 'Apply again is offered to line them up after a move');

// ---- velocity tab points here ----
await page.click('.insp-tab:has-text("Video")').catch(() => {});
// A photo has no Speed tab; the hits stay with the clip through a reload.
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await wait(600);
}
ok((await C(id))?.beatHits?.source === song.id, 'the hits are still there after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
