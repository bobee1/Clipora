// Step 90 check: vibrance, whites, blacks, brilliance and clarity in Adjust. A test photo has a dark grey, a middle
// grey, a light grey, a dull brown, a strong red and a soft step between two greys. The export shows Whites moving
// only the light grey, Blacks only the dark one, Brilliance lifting the middle while holding the light grey back,
// Vibrance strengthening the dull brown far more than the red, and Clarity deepening the step between the two greys.
// The sliders sit in their groups, take keyframes, show in the preview, and are kept after a reload.
import zlib from 'zlib';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

function png(w, h, fn) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(fn(x, y), y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const W = 1280, H = 720;
const photo = png(W, H, (x, y) => {
  const u = x / W, v = y / H;
  if (u < 0.2) return [20, 20, 20];
  if (u < 0.4) return [77, 77, 77];
  if (u < 0.6) return [217, 217, 217];
  if (u < 0.8) return [128, 115, 102];
  if (v < 0.5) return [230, 51, 26];
  return u < 0.9 ? [102, 102, 102] : [153, 153, 153];
});
const PTS = { dark: [0.1, 0.25], mid: [0.3, 0.25], light: [0.5, 0.25], dull: [0.7, 0.25], vivid: [0.9, 0.25], stepL: [0.9 - 4 / 639, 0.75], stepR: [0.9 + 4 / 639, 0.75], farL: [0.84, 0.75], farR: [0.96, 0.75] };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(200);
};
const sample = async (t = 1) => {
  const names = Object.keys(PTS);
  const px = await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 640, 360), [t, names.map((n) => PTS[n])]);
  return Object.fromEntries(names.map((n, i) => [n, px[i]]));
};
const spread = (c) => Math.max(...c) - Math.min(...c);
const near = (a, b, d = 4) => Math.abs(a - b) <= d;

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Media")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'tones.png', mimeType: 'image/png', buffer: photo });
const add = page.locator('button[aria-label="Add tones to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await add.evaluate((b) => b.click());
await wait(600);
const pic = (await P()).clips.find((c) => c.kind === 'image');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'adjust' }), pic.id);
await wait(500);
const base = await sample();
ok(near(base.dark[0], 20) && near(base.light[0], 217) && near(base.vivid[0], 230), `the photo's tones come through untouched (${base.dark[0]}, ${base.mid[0]}, ${base.light[0]})`);

// 1. The sliders, in their groups.
const labels = await page.locator('.insp-body input[aria-label$=" value"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').replace(' value', '')));
for (const n of ['Whites', 'Blacks', 'Brilliance', 'Vibrance', 'Clarity']) ok(labels.includes(n), `Adjust has ${n}`);
ok(labels.indexOf('Whites') > labels.indexOf('Shadows') && labels.indexOf('Vibrance') === labels.indexOf('Saturation') + 1 && labels.indexOf('Clarity') < labels.indexOf('Sharpen'), 'each sits in its group: light, colour and effects');

// 2. Whites.
await setNum('Whites', 100);
let s = await sample();
ok(s.light[0] > 240 && near(s.dark[0], base.dark[0], 2) && near(s.mid[0], base.mid[0], 3), `Whites +100 brightens the light grey (${base.light[0]} to ${s.light[0]}) and leaves the dark ones`);
await setNum('Whites', -100);
s = await sample();
ok(s.light[0] < 195 && near(s.dark[0], base.dark[0], 2), `Whites -100 pulls the light grey down (${s.light[0]})`);
await setNum('Whites', 0);

// 3. Blacks.
await setNum('Blacks', 100);
s = await sample();
ok(s.dark[0] > 40 && near(s.light[0], base.light[0], 2), `Blacks +100 lifts the dark grey (${base.dark[0]} to ${s.dark[0]}) and leaves the light one`);
await setNum('Blacks', -100);
s = await sample();
ok(s.dark[0] < 8, `Blacks -100 deepens it (${s.dark[0]})`);
await setNum('Blacks', 0);

// 4. Brilliance.
await setNum('Brilliance', 100);
s = await sample();
ok(s.mid[0] > base.mid[0] + 12 && s.light[0] < base.light[0] - 6, `Brilliance lifts the middle grey (${base.mid[0]} to ${s.mid[0]}) and holds the light grey back (${s.light[0]})`);
await setNum('Brilliance', 0);

// 5. Vibrance.
await setNum('Vibrance', 100);
s = await sample();
const gDull = spread(s.dull) / spread(base.dull), gVivid = spread(s.vivid) / spread(base.vivid);
ok(gDull > 1.6 && gVivid < 1.15, `Vibrance strengthens the dull brown (x${gDull.toFixed(2)}) far more than the red (x${gVivid.toFixed(2)})`);
await setNum('Vibrance', -100);
s = await sample();
ok(spread(s.dull) < spread(base.dull) * 0.4, `Vibrance -100 mutes the brown (${spread(s.dull)})`);
await setNum('Vibrance', 0);

// 6. Clarity.
const step0 = base.stepR[0] - base.stepL[0];
await setNum('Clarity', 100);
s = await sample();
const step1 = s.stepR[0] - s.stepL[0];
ok(step1 > step0 + 12, `Clarity deepens the step between the greys (${step0} to ${step1})`);
ok(near(s.farL[0], base.farL[0], 3) && near(s.farR[0], base.farR[0], 3) && near(s.mid[0], base.mid[0], 3), 'while flat areas away from edges keep their tone');
await setNum('Clarity', -100);
s = await sample();
ok(s.stepR[0] - s.stepL[0] < step0 - 8, `Clarity -100 softens it (${s.stepR[0] - s.stepL[0]})`);
await setNum('Clarity', 0);

// 7. Keyframes and the preview.
await page.evaluate(() => window.__clipora.seek(0.5));
await wait(300);
await page.click('.insp-body button[aria-label="Add a whites keyframe here"]');
await wait(200);
await page.evaluate(() => window.__clipora.seek(2.5));
await wait(300);
await setNum('Whites', 100);
const kf = (await P()).clips.find((c) => c.id === pic.id).adjust?.whites;
ok(kf?.keys?.length === 2, 'Whites takes keyframes');
const early = (await sample(0.5)).light[0], late = (await sample(2.5)).light[0];
ok(near(early, base.light[0], 3) && late > 240, `and the export follows them (${early} at 0.5 s, ${late} at 2.5 s)`);
const pv = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(Math.round(cv.width * 0.5), Math.round(cv.height * 0.25), 1, 1).data;
  return d[0];
});
ok(pv > 238, `the preview shows it too (${pv})`);

// 8. Reload.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.locator('.project-card').first().click();
await page.waitForFunction((pid) => window.__clipora.editor.get().project.id === pid, pid, { timeout: 20000 });
await idle();
await wait(800);
ok((await P()).clips.find((c) => c.id === pic.id).adjust?.whites?.keys?.length === 2 && (await sample(2.5)).light[0] > 240, 'the settings are kept after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
