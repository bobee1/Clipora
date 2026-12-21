// Step 111 check: the newest features used together on one clip, as someone would. Velocity, beat zoom and flash, a
// teleprompter script and an English dub (with stand-ins for the AI models) on one video; exported as MOV with an
// MP3 of the sound; saved as a project file and opened in a fresh browser exactly as it was.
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
const VIDEO = path.join(here, 'fixtures', 'framecode.mp4');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
  return { ctx, page };
}
const P = (page) => page.evaluate(() => window.__clipora.editor.get().project);
const idle = (page) => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const wait = (page, ms) => page.waitForTimeout(ms);
const TIMES = [0.3, 1.0, 1.05, 2.2, 3.5, 4.6];
const PTS = [[0.5, 0.5], [0.2, 0.3], [0.8, 0.7], [0.1, 0.5]];
const stills = async (page) => { const r = []; for (const t of TIMES) r.push(await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts), [t, PTS])); return r; };
const srcAt = (page, id) => page.evaluate(([id, ts]) => ts.map((t) => window.__clipora.debug.sourceTime(id, t)), [id, [0.5, 1.0, 2.5, 4.9]]);
const diff = (a, b) => Math.max(...a.flat(2).map((v, i) => Math.abs(v - b.flat(2)[i])));

// ---------- make it ----------
const A = await fresh();
let page = A.page;
await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(page, 600);
await page.waitForSelector('.import-box .btn.primary');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(VIDEO);
const add = page.locator('button[aria-label="Add framecode to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle(page);
await page.hover('.media-card:has-text("framecode")');
await add.click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
await wait(page, 600);
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips[0].duration = 5;
  e.set({ project: p, selection: [p.clips[0].id] });
});
await wait(page, 300);
const id = (await P(page)).clips[0].id;

// Velocity, then beat zoom and flash on the same clip.
await page.click('.insp-tab:has-text("Speed")');
await page.click('.speed-modes button:has-text("Velocity")');
await page.click('[aria-label="Velocity: Slow on the beat"]');
await wait(page, 300);
await page.click('.insp-tab:has-text("Animation")');
await page.waitForSelector('[data-testid="beat-hits"]');
await page.locator('input[aria-label="Beat flash"]').evaluate((el) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '100');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('[data-testid="beat-hits-apply"]');
await wait(page, 300);
let c = (await P(page)).clips.find((x) => x.id === id);
ok(c.speedCurve?.id === 'velocity' && c.beatHits?.zoom === 60 && c.beatHits.flash === 100 && c.beatHits.hits.length === 9, 'one clip carries a velocity edit and beat zoom and flash together');
ok(Math.abs(c.duration - 5) < 1e-9, 'it keeps its 5 s length');

// A teleprompter script.
await page.click('.asset-tab:has-text("Media")');
await page.click('.asset-nav button:has-text("Record")');
await page.fill('textarea[aria-label="Teleprompter text"]', 'Welcome back.\nToday we cut on the beat and dub it into English.');
await wait(page, 1200);

// An English dub, with stand-ins for the models.
await page.evaluate(() => {
  const d = window.__clipora.dubber;
  d.listen = async () => [['Hola', 0.6], ['amigos', 0.9], ['vamos', 2.8], ['a', 3.1], ['bailar', 3.3]].map(([w, t]) => ({ w, t0: t, t1: t + 0.25 }));
  d.translate = async (m, texts) => texts.map((t) => (t.startsWith('Hola') ? 'Hello friends' : "Let's dance"));
  d.speak = async (text) => { const rate = 24000, n = Math.round(rate * 0.35 * text.split(' ').length), a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = 0.4 * Math.sin((2 * Math.PI * 550 * i) / rate); return { audio: a, rate }; };
});
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id);
await wait(page, 300);
await page.click('.insp-tab:has-text("Audio")');
await page.waitForSelector('[data-testid="dub"]');
await page.selectOption('select[aria-label="Language spoken in the clip"]', 'es');
await page.click('[data-testid="dub-go"]');
await page.waitForFunction(() => window.__clipora.dubJob.get().phase === 'idle', null, { timeout: 60000 });
await wait(page, 300);
let p = await P(page);
const lines = p.clips.filter((x) => x.dubOf === id);
ok(lines.length === 2 && p.prompt?.startsWith('Welcome back') && p.clips.filter((x) => x.caption).length === 2, `the project has the script, two dub lines and two English captions (${lines.length} lines)`);
const end = Math.max(...p.clips.map((x) => x.start + x.duration));
ok(end <= 5 + 1e-6, `everything ends with the clip (${end.toFixed(2)} s)`);
const before = { stills: await stills(page), src: await srcAt(page, id) };
ok(diff(before.stills[2], before.stills[1]) > 20, 'on the beat at 1 s the frame flashes and zooms');

// ---------- export as MOV with an MP3 ----------
await page.evaluate(() => document.activeElement?.blur());
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(page, 1500);
const seg = (label, text) => `.modal .seg[aria-label="${label}"] button:text-is("${text}")`;
const partSeg = (part, label, text) => `.modal .export-part:has(.h4-title:text-is("${part}")) .seg[aria-label="${label}"] button:text-is("${text}")`;
await page.click(seg('Codec', 'H.264'));
await page.click(seg('Format', 'MOV'));
await page.click(seg('Resolution', '480p'));
const soundSw = '.modal button[role="switch"][aria-label="Export sound"]';
if ((await page.getAttribute(soundSw, 'aria-checked')) !== 'true') await page.click(soundSw);
await page.click(partSeg('Sound', 'Format', 'MP3'));
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
await wait(page, 500);
const names = await page.$$eval('.export-files li .export-file-name', (ls) => ls.map((l) => l.textContent));
ok(names.some((n) => n.endsWith('.mov')) && names.some((n) => n.endsWith('.mp3')), `the export makes a MOV and an MP3 (${names.join(', ')})`);
const back = await page.evaluate(async () => {
  const v = document.querySelector('.modal video.export-preview, .modal video');
  const b = await (await fetch(v.src)).blob();
  return window.__clipora.debug.readMedia(b, 1.0);
}).catch((e) => ({ error: String(e) }));
ok(!back.error && back.frames === 150 && back.w === 854, `the MOV holds all 150 frames at 854 wide (${back.frames}, ${back.w})`);
ok(back.mean > 180, `its frame at 1 s is the white flash on the beat (mean ${back.mean?.toFixed(0)})`);
await page.click('.modal button[aria-label="Close"]');

// ---------- save, open in a fresh browser ----------
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button[aria-label="Save project file"]')]);
const file = out + 'together.clipora';
await dl.saveAs(file);
ok(fs.statSync(file).size > 100000, `the project file is saved (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
await A.ctx.close();

const B = await fresh();
page = B.page;
await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 20000 });
const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.side-card:has-text("Open a project file")')]);
await fc2.setFiles(file);
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 60000 });
await idle(page);
await wait(page, 2000);
p = await P(page);
c = p.clips.find((x) => x.kind === 'video');
ok(!!c && c.velocity?.style === 'hit' && c.beatHits?.flash === 100 && c.dub?.lang === 'es' && p.prompt?.startsWith('Welcome back'), 'it opens with the velocity edit, the beat hits, the dub and the script');
ok(p.clips.filter((x) => x.dubOf === c.id).length === 2 && p.clips.filter((x) => x.caption).length === 2, 'and with the dub lines and their captions');
const after = { stills: await stills(page), src: await srcAt(page, c.id) };
ok(after.src.every((s, i) => Math.abs(s - before.src[i]) < 1e-6), 'the clip shows the same part of its video at every moment');
ok(diff(after.stills, before.stills) <= 3, `every sampled frame looks the same (largest difference ${diff(after.stills, before.stills)})`);
const lvl = await page.evaluate(async (ids) => { const b = await window.__clipora.mix(0.6, 1.2, ids); const d = b.getChannelData(0); let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); }, p.clips.filter((x) => x.dubOf === c.id).map((x) => x.id));
ok(lvl > 0.1, `the English line is heard after opening (level ${lvl.toFixed(2)})`);

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
