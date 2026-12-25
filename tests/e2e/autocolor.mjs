// Step 38 check: auto adjust evens out a dull, tinted clip, and colour match brings one clip to another's look.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const seek = async (t) => {
  await page.evaluate((t) => window.__clipora.seek(t), t);
  await wait(250);
  await page.waitForFunction(() => !window.__clipora.player.pending, null, { timeout: 5000 }).catch(() => {});
  await wait(150);
};
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const select = async (id, tab = 'video') => {
  await page.evaluate(({ id, tab }) => window.__clipora.editor.set({ selection: [id], inspectorTab: tab }), { id, tab });
  await wait(250);
};
const importFile = async (name, mimeType, buffer) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name, mimeType, buffer });
  const stem = name.replace(/\.[^.]+$/, '');
  const add = page.locator(`button[aria-label="Add ${stem} to the timeline"]`);
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await wait(500);
  return add;
};
const newProject = async (first) => {
  if (!first) {
    await page.click('button[aria-label="Back to projects"]');
    await page.waitForSelector('.ratio-pick', { timeout: 20000 });
  }
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length === 0, null, { timeout: 20000 });
  await wait(400);
};
const exportBytes = async () => {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
  const b64 = await page.evaluate(async () => {
    const v = document.querySelector('.modal video');
    const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  await page.click('.modal button[aria-label="Close"]');
  return Buffer.from(b64, 'base64');
};
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
/** A picture made in the page: a background with shapes, then a coloured wash over it, as PNG bytes. */
const makePic = async (seed, bg, wash, alpha) => Buffer.from((await page.evaluate(({ seed, bg, wash, alpha }) => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d');
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = bg; g.fillRect(0, 0, 1280, 720);
  for (let i = 0; i < 220; i++) {
    g.fillStyle = `hsl(${Math.floor(rnd() * 360)},${30 + rnd() * 50}%,${15 + rnd() * 70}%)`;
    g.beginPath(); g.arc(rnd() * 1280, rnd() * 720, 10 + rnd() * 60, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = alpha; g.fillStyle = wash; g.fillRect(0, 0, 1280, 720);
  return c.toDataURL('image/png');
}, { seed, bg, wash, alpha })).split(',')[1], 'base64');
/** The preview's channel means and the spread between its darkest and lightest 1%. */
const stats = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const hs = [new Array(256).fill(0), new Array(256).fill(0), new Array(256).fill(0)];
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) hs[c][d[i + c]]++;
  const q = (h, f) => { const tot = h.reduce((a, b) => a + b, 0); let acc = 0; for (let i = 0; i < 256; i++) { acc += h[i]; if (acc >= f * tot) return i; } return 255; };
  const mean = (h) => { let t = 0, s = 0; h.forEach((n, i) => { t += n; s += n * i; }); return s / t; };
  return { mean: hs.map(mean), lo: hs.map((h) => q(h, 0.01)), hi: hs.map((h) => q(h, 0.99)) };
});
const castOf = (s) => Math.max(...s.mean) - Math.min(...s.mean);
const spanOf = (s) => Math.min(...s.hi.map((h, i) => h - s.lo[i]));
const fmt = (s) => s.mean.map((v) => v.toFixed(0)).join('/');

await page.goto(URL);
await newProject(true);
await (await importFile('dull.png', 'image/png', await makePic(5, '#2a3350', 'rgb(30,45,120)', 0.45))).evaluate((b) => b.click());
await (await importFile('warm.png', 'image/png', await makePic(9, '#d89050', 'rgb(250,170,80)', 0.3))).evaluate((b) => b.click());
await wait(400);
let p = await P();
const [dull, warm] = p.clips.filter((c) => c.kind === 'image');
await seek(dull.start + 1);
const before = await stats();
await select(dull.id, 'adjust');
ok(await page.locator('[data-testid=auto-color]').count() === 1, 'the Adjust tab has Auto adjust and Colour match');
ok(await page.locator('select[aria-label="Clip to match"] option').count() === 1, 'the other picture is offered to match');
await page.click('[data-testid=auto-adjust]');
await page.waitForFunction((id) => !!window.__clipora.editor.get().project.clips.find((c) => c.id === id).curves, dull.id, { timeout: 20000 });
await seek(dull.start + 1.01);
const after = await stats();
console.log('before', fmt(before), 'cast', castOf(before).toFixed(0), 'span', spanOf(before), '| after', fmt(after), 'cast', castOf(after).toFixed(0), 'span', spanOf(after));
// (Chromium leaves 19 of 40, Firefox 21: their picture decoding and drawing differ a little)
ok(castOf(after) < castOf(before) * 0.6, `auto adjust takes out most of the blue cast (${castOf(before).toFixed(0)} to ${castOf(after).toFixed(0)})`);
ok(spanOf(after) > spanOf(before) * 1.25, `and widens the range from dark to light (${spanOf(before)} to ${spanOf(after)})`);
ok((await toast()).includes('Auto adjust'), `it says what it did ("${await toast()}")`);
let c = await clip(dull.id);
ok(c.curves.red && c.curves.green && c.curves.blue && !c.curves.master, 'it sets the red, green and blue curves');
// Undo and redo.
await page.keyboard.press('Control+z');
await wait(300);
ok(!(await clip(dull.id)).curves, 'undo takes the auto adjust off');
await page.keyboard.press('Control+Shift+z');
await wait(300);
ok(!!(await clip(dull.id)).curves, 'redo puts it back');
// Strength 0 changes nothing.
await page.locator('[data-testid=auto-color] input[type=range]').fill('0');
await page.click('[data-testid=auto-adjust]');
await wait(1500);
c = await clip(dull.id);
const flat = ['red', 'green', 'blue'].every((k) => c.curves[k].every(([x, y]) => Math.abs(x - y) < 1e-3));
ok(flat, 'at strength 0 the curves are straight lines');
await page.locator('[data-testid=auto-color] input[type=range]').fill('1');

// Colour match: the dull picture takes on the warm one's look.
await seek(warm.start + 1);
const warmStats = await stats();
await select(dull.id, 'adjust');
await page.click('[data-testid=match-colour]');
await page.waitForFunction(() => (document.querySelector('.toast')?.textContent ?? '').includes('matched'), null, { timeout: 20000 });
await seek(dull.start + 1.02);
const matched = await stats();
console.log('warm', fmt(warmStats), '| matched', fmt(matched));
const diff = Math.max(...matched.mean.map((v, i) => Math.abs(v - warmStats.mean[i])));
ok(diff < 10, `colour match brings each channel's average within 10 of the other picture (largest gap ${diff.toFixed(1)})`);
ok(Math.abs(spanOf(matched) - spanOf(warmStats)) < 30, `and a similar range (${spanOf(matched)} against ${spanOf(warmStats)})`);
// The picture to match keeps its own colours.
ok(!(await clip(warm.id)).curves, 'the other picture is left as it is');
await page.screenshot({ path: out + 'ac1.png' });

// A video clip: auto adjust reads its frames.
const film = await (async () => {
  const pp = structuredClone(await P());
  pp.clips = pp.clips.filter((x) => x.id === dull.id).map((x) => ({ ...x, start: 0, duration: 1, curves: undefined }));
  await page.evaluate((pp) => window.__clipora.editor.set({ project: pp, selection: [] }), pp);
  return exportBytes();
})();
ok(film.length > 5000, 'a short test video of the dull picture was made');
await newProject(false);
await (await importFile('dullfilm.mp4', 'video/mp4', film)).evaluate((b) => b.click());
await wait(500);
p = await P();
const vid = p.clips.find((x) => x.kind === 'video');
await seek(0.5);
const vb = await stats();
await select(vid.id, 'adjust');
await page.click('[data-testid=auto-adjust]');
await page.waitForFunction((id) => !!window.__clipora.editor.get().project.clips.find((c) => c.id === id).curves, vid.id, { timeout: 30000 });
await seek(0.51);
const va = await stats();
ok(castOf(va) < castOf(vb) * 0.5, `auto adjust works on a video clip too (cast ${castOf(vb).toFixed(0)} to ${castOf(va).toFixed(0)})`);
ok(await page.locator('[data-testid=match-colour]').count() === 0, 'with no other clip, Colour match says what it needs');

ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
