// Step 115 check: text on the beat. Titles and captions pop, bounce, shake or change colour on each beat, drawn the
// same way the export draws frames, and found again in an exported video.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const C = async (id) => (await P()).clips.find((c) => c.id === id);
const slide = async (label, value) => {
  await page.locator(`input[aria-label="${label}"]`).evaluate((el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await wait(250);
};
const GW = 96, GH = 54;
const GRID = [];
for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) GRID.push([(x + 0.5) / GW, (y + 0.5) / GH]);
/** The lit part of the frame (the text on black): how much there is, where its middle is, and its mean colour. */
const look = (px) => {
  let n = 0, sy = 0, x0 = 1, x1 = 0;
  const lit = [];
  px.forEach((p, i) => { if (p[0] + p[1] + p[2] > 240) { n++; sy += Math.floor(i / GW) / GH; lit.push(p); const x = (i % GW) / GW; x0 = Math.min(x0, x); x1 = Math.max(x1, x); } });
  // the colour is the mean of the brighter half of the lit points: the middle of the letters, not their soft edges,
  // whose share differs from browser to browser
  lit.sort((a, b) => b[0] + b[1] + b[2] - (a[0] + a[1] + a[2]));
  const core = lit.slice(0, Math.max(1, Math.ceil(lit.length / 2)));
  const rgb = [0, 1, 2].map((k) => (n ? core.reduce((s, p) => s + p[k], 0) / core.length : 0));
  return { n, y: n ? sy / n : 0, rgb, w: n ? x1 - x0 : 0 };
};
const still = async (t) => look(await page.evaluate(([t, g, w, h]) => window.__clipora.stillPixels(t, g, w * 4, h * 4), [t, GRID, GW, GH]));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const near = (a, h, tol = 60) => { const b = hex(h); return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < tol; };
const fmt = (c) => c.map((v) => v.toFixed(0)).join(',');

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-content .btn.primary:has-text("Add text")');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
// Big white words over black, five seconds long.
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips[0];
  c.start = 0; c.duration = 5;
  c.text = { ...c.text, content: 'ON THE BEAT', size: 140, color: '#ffffff', background: undefined, strokeWidth: 0, shadow: undefined };
  e.set({ project: p, selection: [c.id], inspectorTab: 'anim' });
});
await wait(500);
const id = (await P()).clips[0].id;
await page.waitForSelector('[data-testid="beat-hits"]');
const panel = await page.textContent('[data-testid="beat-hits"]');
ok(/pops, bounces, shakes or changes colour/.test(panel), 'a text clip’s Animation tab has On the beat, worded for text');
ok((await page.locator('input[aria-label="Beat bounce"]').count()) === 1 && (await page.locator('[aria-label="Colour on each beat"] button').count()) === 5, 'it has Pop, Bounce, Shake and five colour choices (Off and four sets)');
ok((await page.locator('input[aria-label="Beat flash"]').count()) === 0 && (await page.locator('input[aria-label="Beat glitch"]').count()) === 0, 'and no flash or glitch, which are for pictures');
const plain = await still(1.45);
ok(plain.n > 100 && near(plain.rgb, '#ffffff', 40), `the words are drawn in white (${plain.n} points, ${fmt(plain.rgb)})`);

// ---- pop ----
await page.click('[data-testid="beat-hits-apply"]');
await wait(300);
let c = await C(id);
ok(c.beatHits?.zoom === 60 && c.beatHits.hits.length === 9, `Apply puts a pop on each of the 9 beats at a steady 120 (${c.beatHits?.hits.join(', ')})`);
const pop = await still(1.05);
// bigger: more of the frame lit, or (where the browser's softer letter edges blur the count) a wider line of words
ok((pop.n > plain.n * 1.15 || pop.w > plain.w * 1.08) && (await still(1.45)).n === plain.n, `on the beat the words pop bigger (${plain.n} to ${pop.n} points, ${plain.w.toFixed(2)} to ${pop.w.toFixed(2)} wide) and settle between beats`);

// ---- bounce alone ----
await slide('Beat bounce', 100);
await slide('Beat zoom', 0);
c = await C(id);
ok(c.beatHits.bounce === 100 && c.beatHits.zoom === 0, 'Bounce alone can be used');
const up = await still(1.16);
ok(plain.y - up.y > 0.04 && Math.abs((await still(1.0)).y - plain.y) < 0.01 && Math.abs((await still(1.4)).y - plain.y) < 0.01, `the words jump up on the beat and land again (middle ${(plain.y * 100).toFixed(1)}% to ${(up.y * 100).toFixed(1)}% down at the top of the jump)`);

// ---- colour ----
await page.click('[aria-label="Colour on each beat"] button[data-colors="bright"]');
await wait(200);
await slide('Beat bounce', 0);
await wait(300);
c = await C(id);
ok(c.beatHits?.colors?.length === 4 && c.beatHits.zoom === 0 && c.beatHits.bounce === 0, 'a colour set alone can be used');
const before = await still(0.3), b1 = await still(0.7), b2 = await still(1.2), b3 = await still(1.7), b5 = await still(2.7);
ok(near(before.rgb, '#ffffff', 40), `before the first beat the words keep their own white (${fmt(before.rgb)})`);
ok(near(b1.rgb, c.beatHits.colors[0]) && near(b2.rgb, c.beatHits.colors[1]) && near(b3.rgb, c.beatHits.colors[2]), `on each beat they take the next colour and keep it until the next (${fmt(b1.rgb)}, ${fmt(b2.rgb)}, ${fmt(b3.rgb)})`);
ok(near(b5.rgb, c.beatHits.colors[0]), `after the last colour it starts again (${fmt(b5.rgb)} at 2.7 s)`);
ok((await page.locator('[aria-label="Colour on each beat"] button[data-colors="bright"]').getAttribute('aria-pressed')) === 'true', 'the set shows as picked');
await page.evaluate(() => window.__clipora.seek(1.2));
await wait(500);
await page.screenshot({ path: out + 'tb1-colour.png' });

// ---- every 2nd beat ----
await page.click('[aria-label="Which beats to hit"] button:has-text("Every 2nd")');
await wait(300);
ok(near((await still(1.2)).rgb, c.beatHits.colors[0]) && near((await still(1.7)).rgb, c.beatHits.colors[1]), 'with Every 2nd the colour changes every other beat');
await page.click('[aria-label="Which beats to hit"] button:has-text("Every beat")');
await wait(300);

// ---- apply to all text ----
await page.evaluate(() => window.__clipora.seek(0));
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-content .btn.primary:has-text("Add text")');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 2, null, { timeout: 10000 });
const second = (await P()).clips.find((x) => x.id !== id);
ok(!second.beatHits, 'a new text clip starts without hits');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'anim' }), id);
await page.waitForSelector('[data-testid="beat-hits-all-text"]');
await page.click('[data-testid="beat-hits-all-text"]');
await wait(400);
const s2 = await C(second.id);
ok(s2.beatHits?.colors?.join() === c.beatHits.colors.join() && s2.beatHits.hits.length > 0, `Apply to all text puts the same colour changes on the other text (${s2.beatHits?.hits.length} hits)`);
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips = p.clips.filter((x) => x.id !== id);
  e.set({ project: p, selection: [] });
}, second.id);
await wait(300);

// ---- undo, remove ----
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'anim' }), id);
await page.waitForSelector('[data-testid="beat-hits-remove"]');
await page.click('[data-testid="beat-hits-remove"]');
await wait(300);
ok(!(await C(id)).beatHits && near((await still(1.2)).rgb, '#ffffff', 40), 'Remove takes the hits off and the words are white again');
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(300);
ok((await C(id)).beatHits?.colors?.length === 4, 'undo brings them back');

// ---- export ----
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(1500);
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")');
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
await wait(500);
const fr = await page.evaluate(async () => {
  const v = document.querySelector('.modal video.export-preview, .modal video');
  const b = await (await fetch(v.src)).blob();
  const r = window.__clipora.debug.readMedia;
  return { a: await r(b, 0.7), b: await r(b, 1.2), w: await r(b, 0.3) };
}).catch((e) => ({ error: String(e) }));
await page.click('.modal button[aria-label="Close"]');
// the brighter half of the lit points, as in look(): the middle of the letters, not their soft edges
const litMean = (g) => { const l = g.filter((p) => p[0] + p[1] + p[2] > 240).sort((a, b) => b[0] + b[1] + b[2] - (a[0] + a[1] + a[2])); const h = l.slice(0, Math.max(1, Math.ceil(l.length / 2))); return [0, 1, 2].map((k) => h.reduce((s, p) => s + p[k], 0) / Math.max(1, h.length)); };
if (fr.error) ok(false, 'the export could be read back: ' + fr.error);
else {
  const cs = (await C(id)).beatHits.colors;
  ok(near(litMean(fr.w.grid), '#ffffff', 60) && near(litMean(fr.a.grid), cs[0], 80) && near(litMean(fr.b.grid), cs[1], 80), `the exported frames change colour on the beats as the preview does (${fmt(litMean(fr.w.grid))}, ${fmt(litMean(fr.a.grid))}, ${fmt(litMean(fr.b.grid))})`);
}

// ---- reload ----
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await wait(600);
}
ok((await C(id))?.beatHits?.colors?.length === 4, 'the hits are still there after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
