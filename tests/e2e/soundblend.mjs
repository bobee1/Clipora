// Step 89 check: sound across transitions. Two videos made with ffmpeg, one sounding 440 Hz and one 880 Hz, sit end to
// end on the main track with spare footage on both sides of the cut at 4 s. Without a transition the sound cuts hard;
// with a 1-second Mix the 440 Hz runs on past the cut and the 880 Hz starts before it, cross-fading at equal power,
// in the project mix that the export uses. With no spare sound the two dip out and in on their own sides of the cut,
// with only a little they cross-fade over what there is, and the transition settings say which. Removing the
// transition brings the hard cut back.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soundblend-'));
const make = (name, color, freq) => {
  const f = path.join(dir, name);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=320x180:r=30:d=6`, '-f', 'lavfi', '-i', `sine=frequency=${freq}:sample_rate=48000:duration=6`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f]);
  return fs.readFileSync(f);
};
const files = [
  { name: 'low.mp4', mimeType: 'video/mp4', buffer: make('low.mp4', 'red', 440) },
  { name: 'high.mp4', mimeType: 'video/mp4', buffer: make('high.mp4', 'blue', 880) },
];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
/** Sets the two clips' place in their files: a is 4 s long from aIn, b 5 s long from bIn, cut at 4 s. */
const place = (aIn, bIn) => page.evaluate(([aIn, bIn]) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const a = p.clips.find((c) => c.name === 'low');
  const b = p.clips.find((c) => c.name === 'high');
  Object.assign(a, { start: 0, duration: 4, inPoint: aIn });
  Object.assign(b, { start: 4, duration: 5, inPoint: bIn });
  p.clips.sort((x, y) => x.start - y.start);
  e.set({ project: p });
}, [aIn, bIn]);
/** Levels of 440 Hz and 880 Hz in the project mix over [from, to]. */
const levels = (from, to) => page.evaluate(async ([from, to]) => {
  const buf = await window.__clipora.mix(3, 5.5);
  const sr = buf.sampleRate, d = buf.getChannelData(0);
  const g = (f) => {
    const a = d.subarray(Math.round((from - 3) * sr), Math.round((to - 3) * sr));
    const w = (2 * Math.PI * f) / sr, k = 2 * Math.cos(w);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < a.length; i++) { const s0 = a[i] + k * s1 - s2; s2 = s1; s1 = s0; }
    return (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2))) / a.length;
  };
  return { lo: g(440), hi: g(880) };
}, [from, to]);
const note = () => page.locator('[data-testid=tr-sound]').innerText().catch(() => '');

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Media")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(files);
for (const n of ['low', 'high']) await page.locator(`button[aria-label="Add ${n} to the timeline"]`).waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(500);
for (const n of ['low', 'high']) {
  await page.locator(`button[aria-label="Add ${n} to the timeline"]`).evaluate((b) => b.click());
  await wait(500);
}
await page.evaluate(() => window.__clipora.seek(20));
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.filter((c) => c.kind === 'video').length === 2, null, { timeout: 5000 });
await place(1, 1);
await wait(300);
const vids = (await P()).clips.filter((c) => c.kind === 'video').sort((x, y) => x.start - y.start);
const [A, B] = vids;
ok(A.name === 'low' && B.name === 'high' && B.start === 4, 'the 440 Hz video runs to 4 s, then the 880 Hz one, each with spare footage');

// 1. A hard cut without a transition.
const L = (await levels(3.2, 3.6)).lo;
const H = (await levels(4.4, 4.8)).hi;
let x = await levels(4.1, 4.3);
let y = await levels(3.7, 3.9);
ok(L > 0.02 && H > 0.02 && x.lo < L * 0.05 && y.hi < H * 0.05, `without a transition each sound stops at the cut (${L.toFixed(3)}, ${H.toFixed(3)}; after ${x.lo.toFixed(4)}, before ${y.hi.toFixed(4)})`);

// 2. A 1-second Mix on the cut.
await page.click(`.cut-mark[data-cut="${A.id}"]`);
await page.click('.asset-tab:has-text("Transitions")').catch(() => {});
await page.click('.tr-tile[data-transition="mix"]');
await wait(300);
await page.evaluate(() => window.__clipora.seek(0));
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips.find((c) => c.id === id).transition = { id: 'mix', duration: 1 };
  e.set({ project: p });
}, A.id);
await wait(400);
x = await levels(4.15, 4.3);
y = await levels(3.7, 3.85);
ok(x.lo > L * 0.25 && x.lo < L * 0.8, `the 440 Hz sound runs on past the cut, fading (${(x.lo / L).toFixed(2)} of full)`);
ok(y.hi > H * 0.25 && y.hi < H * 0.8, `the 880 Hz sound starts before the cut, rising (${(y.hi / H).toFixed(2)} of full)`);
const mid = await levels(3.95, 4.05);
const power = (mid.lo / L) ** 2 + (mid.hi / H) ** 2;
ok(Math.abs(mid.lo / L - Math.SQRT1_2) < 0.08 && Math.abs(mid.hi / H - Math.SQRT1_2) < 0.08 && Math.abs(power - 1) < 0.1, `at the cut both are at 71%, so the loudness holds (${(mid.lo / L).toFixed(2)}, ${(mid.hi / H).toFixed(2)}, power ${power.toFixed(2)})`);
const edge = await levels(3.3, 3.45);
const out = await levels(4.55, 4.7);
ok(edge.lo > L * 0.95 && edge.hi < H * 0.05 && out.lo < L * 0.05 && out.hi > H * 0.95, 'outside the transition each plays alone at full level');
ok((await note()).includes('cross-fades over 1.0 s'), `the transition settings say so (${await note()})`);

// 3. No spare sound: a dip on each side.
await place(2, 0);
await wait(400);
const d1 = await levels(3.7, 3.8);
const d2 = await levels(4.05, 4.2);
const d3 = await levels(4.2, 4.3);
ok(d1.lo > L * 0.35 && d1.lo < L * 0.65 && d1.hi < H * 0.05, `with no spare sound the 440 Hz fades out before the cut (${(d1.lo / L).toFixed(2)})`);
ok(d2.lo < L * 0.05 && d3.hi > H * 0.35 && d3.hi < H * 0.65, `and the 880 Hz fades in after it (${(d3.hi / H).toFixed(2)})`);
ok((await note()).includes('fades out and back in'), `the settings say it dips (${await note()})`);

// 4. A little spare sound: a short cross-fade.
await place(1.8, 0);
await wait(400);
ok((await note()).includes('cross-fades over 0.2 s'), `with 0.2 s to spare it cross-fades over that (${await note()})`);
const s1 = await levels(4.05, 4.15);
ok(s1.lo > L * 0.2 && s1.hi > H * 0.2, 'both sound just after the cut');

// 5. A clip played at another speed keeps to its own length.
await place(1, 1);
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips.find((c) => c.id === id);
  c.speed = 2;
  e.set({ project: p });
}, A.id);
await wait(400);
const sp = await levels(4.15, 4.3);
ok(sp.lo < L * 0.05, 'a sped-up clip with its pitch kept does not run on past the cut');

// 6. Removing the transition.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips.find((c) => c.id === id);
  c.speed = 1;
  e.set({ project: p });
}, A.id);
await page.click('.tr-section button:has-text("Remove")');
await wait(400);
x = await levels(4.1, 4.3);
y = await levels(3.7, 3.9);
ok(x.lo < L * 0.05 && y.hi < H * 0.05, 'removing the transition brings the hard cut back');

// 7. The preview plays through the transition without trouble.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips.find((c) => c.id === id).transition = { id: 'mix', duration: 1 };
  e.set({ project: p });
}, A.id);
await page.evaluate(() => window.__clipora.seek(3.6));
await wait(200);
const m0 = await page.evaluate(() => window.__clipora.meters?.());
await page.keyboard.press('Space');
await wait(900);
await page.keyboard.press('Space');
ok(errs.length === 0 && m0 !== undefined, 'the preview plays across it with no errors');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
fs.rmSync(dir, { recursive: true, force: true });
