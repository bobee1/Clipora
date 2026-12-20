// Step 56 check: animated pictures (GIF, WebP, APNG) play their frames on the timeline.
import { createRequire } from 'module';
import fs from 'fs';
import { execFileSync } from 'child_process';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const extra = (process.env.CHROMIUM_EXTRA || '').split('|').filter(Boolean);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...extra, '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const assets = () => page.evaluate(() => window.__clipora.media().map((m) => m.asset));
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(300); };
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(250); };
const select = (id) => page.evaluate((id) => window.__clipora.editor.set({ selection: [id], transitionSel: null }), id);
const deselect = () => page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const setNum = async (label, v) => { const box = page.locator(`input[aria-label="${label} value"]`); await box.fill(String(v)); await box.press('Enter'); await wait(250); };

// ---------- test pictures, made with Pillow ----------
const dir = out + 'anim-fixtures/';
fs.mkdirSync(dir, { recursive: true });
execFileSync('python3', ['-I', '-c', `
import sys
from PIL import Image
d = sys.argv[1]
def frames(cols): return [Image.new('RGB', (64, 64), c) for c in cols]
f = frames([(255,0,0),(0,255,0),(0,0,255),(255,255,0)])
f[0].save(d + 'dance.gif', save_all=True, append_images=f[1:], duration=[200,300,0,400], loop=0)
w = frames([(0,255,255),(255,0,255),(255,255,255)])
w[0].save(d + 'wave.webp', save_all=True, append_images=w[1:], duration=250, loop=0, lossless=True)
a = frames([(255,128,0),(0,128,255)])
a[0].save(d + 'blink.png', save_all=True, append_images=a[1:], duration=500, loop=0)
Image.new('RGB', (64, 64), (128,128,128)).save(d + 'still.gif')
`, dir]);
const COL = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], yellow: [255, 255, 0], cyan: [0, 255, 255], magenta: [255, 0, 255], white: [255, 255, 255], orange: [255, 128, 0], sky: [0, 128, 255], grey: [128, 128, 128] };
const nameOf = (px) => {
  let best = '?', bd = 1e9;
  for (const [n, c] of Object.entries(COL)) { const d = Math.abs(c[0] - px[0]) + Math.abs(c[1] - px[1]) + Math.abs(c[2] - px[2]); if (d < bd) { bd = d; best = n; } }
  return bd < 60 ? best : '?' + px.join(',');
};
const still = async (t) => nameOf((await page.evaluate((t) => window.__clipora.stillPixels(t, [[0.5, 0.5]]), t))[0]);
const preview = async (t) => {
  await deselect(); await seek(t);
  const px = await page.evaluate(() => { const cv = document.querySelector('.player-frame canvas'); return Array.from(cv.getContext('2d').getImageData(cv.width >> 1, cv.height >> 1, 1, 1).data.slice(0, 3)); });
  return nameOf(px);
};

await page.goto(URL);
await page.click('text=Open a sample project');
await idle();
await wait(800);
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(['dance.gif', 'wave.webp', 'blink.png', 'still.gif'].map((n) => dir + n));
await idle();
await wait(1500);
const as = await assets();
const gif = as.find((a) => a.name === 'dance'), webp = as.find((a) => a.name === 'wave'), apng = as.find((a) => a.name === 'blink'), st = as.find((a) => a.name === 'still');
ok(gif && gif.kind === 'image' && gif.anim?.frames === 4, `a GIF comes in as an animated picture with its 4 frames (${JSON.stringify(gif?.anim)})`);
ok(gif && Math.abs(gif.anim.duration - 1.0) < 1e-6, `one loop is 1.0 s: 0.2 + 0.3 + 0.1 (a 0 ms frame shows for 100 ms, as in browsers) + 0.4 (${gif?.anim?.duration})`);
ok(webp?.anim?.frames === 3 && Math.abs(webp.anim.duration - 0.75) < 1e-6, `an animated WebP: 3 frames, 0.75 s (${JSON.stringify(webp?.anim)})`);
ok(apng?.anim?.frames === 2 && Math.abs(apng.anim.duration - 1) < 1e-6, `an animated PNG: 2 frames, 1 s (${JSON.stringify(apng?.anim)})`);
ok(st && !st.anim, 'a one-frame GIF stays a still picture');
const badges = await page.locator('[data-testid=anim-badge]').allTextContents();
ok(badges.length === 3 && badges.some((b) => b.startsWith('GIF')) && badges.some((b) => b.startsWith('WebP')) && badges.some((b) => b.startsWith('APNG')), `the three moving ones are marked GIF, WebP and APNG in the media panel (${badges.join(' | ')})`);

// ---------- on the timeline ----------
const end = async () => { const p = await P(); return Math.max(...p.clips.map((c) => c.start + c.duration)); };
const addAt = async (name, at) => {
  const id = as.find((a) => a.name === name).id;
  await page.evaluate(([id, at]) => { window.__clipora.seek(at); }, [id, at]);
  await wait(200);
  await page.locator(`.media-card:has(.name:text-is("${name}"))`).hover();
  await page.locator(`.media-card:has(.name:text-is("${name}")) .add`).click({ force: true });
  await wait(500);
  return (await P()).clips.find((c) => c.mediaId === id);
};
const E = await end();
const g = await addAt('dance', E);
ok(!!g && Math.abs(g.duration - 4) < 1e-6, `it is placed as 4 whole loops, 4.0 s (${g?.duration})`);
const S = g.start;
const seq = [[0.1, 'red'], [0.3, 'green'], [0.55, 'blue'], [0.8, 'yellow'], [1.1, 'red'], [2.35, 'green'], [3.95, 'yellow']];
const got = [];
for (const [dt] of seq) got.push(await still(S + dt));
ok(got.join() === seq.map((s) => s[1]).join(), `exported frames show each GIF frame for its own time, looping (${got.join(', ')})`);
const pv = [];
for (const dt of [0.1, 0.3, 0.55, 0.8, 1.35]) pv.push(await preview(S + dt));
ok(pv.join() === 'red,green,blue,yellow,green', `the preview shows the same frames (${pv.join(', ')})`);

// ---------- the clip's settings ----------
await select(g.id);
await page.click('.insp-tab:has-text("Picture")');
await wait(200);
const sec = page.locator('[data-testid=animated-pic]');
ok(await sec.isVisible(), 'the Picture tab has an Animated picture section');
ok((await sec.innerText()).includes('4 frames, 1.00 s a loop'), `it shows the frame count and loop length (${(await sec.locator('p').innerText())})`);
await sec.locator('button:has-text("Play once")').click();
await wait(250);
ok((await clip(g.id)).picPlay?.once === true, 'Play once is kept on the clip');
ok(await still(S + 2.35) === 'yellow' && await still(S + 0.3) === 'green', 'played once, it holds the last frame after the first loop');
await undo();
ok(!(await clip(g.id)).picPlay, 'undo goes back to looping');
ok(await still(S + 2.35) === 'green', 'and it loops again');
await select(g.id);
await setNum('Animation speed', 2);
ok((await clip(g.id)).picPlay?.rate === 2, 'the animation speed is kept on the clip');
ok(await still(S + 0.15) === 'green' && await still(S + 0.4) === 'yellow', 'at 2x each frame shows for half its time');
ok((await sec.innerText()).includes('About 8.0 loops'), `the section says how many loops fit (${await sec.locator('p').innerText()})`);
await sec.locator('button:has-text("Fit to one loop")').click();
await wait(250);
ok(Math.abs((await clip(g.id)).duration - 0.5) < 1e-6, `Fit to one loop makes the clip one loop long at 2x: 0.5 s (${(await clip(g.id)).duration})`);
await undo();
await undo();
ok(!(await clip(g.id)).picPlay && Math.abs((await clip(g.id)).duration - 4) < 1e-6, 'two undos put speed and length back');
await select(g.id);
await setNum('Length', 4.3);
await sec.locator('button:has-text("Fit to whole loops")').click();
await wait(250);
ok(Math.abs((await clip(g.id)).duration - 4) < 1e-6, `Fit to whole loops rounds 4.3 s to 4 loops (${(await clip(g.id)).duration})`);

// ---------- split carries on ----------
// What the whole clip shows just after the cut, to compare with the right half after the split.
const fpsP = (await P()).fps;
const cutAt = Math.round((S + 1.35) * fpsP) / fpsP;
const whole = [await still(cutAt + 0.01), await still(cutAt + 0.25), await still(cutAt + 0.75)];
await select(g.id);
await seek(S + 1.35);
await blur();
await page.keyboard.press('Control+b');
await wait(400);
const parts = (await P()).clips.filter((c) => c.mediaId === gif.id).sort((a, b) => a.start - b.start);
const R = parts[1]?.start;
ok(parts.length === 2 && Math.abs(parts[1].inPoint - (R - parts[0].start)) < 1e-6 && Math.abs(R - S - 1.35) < 0.04, `split at the frame nearest 1.35 s: the right half starts that far into the animation (${parts.map((c) => c.inPoint.toFixed(4)).join(', ')})`);
const sp = [await still(R + 0.01), await still(R + 0.25), await still(R + 0.75)];
ok(sp.join() === whole.join() && new Set(sp).size > 1, `and keeps playing where the left half left off (${sp.join(', ')}, as before the split; starts ${R}, was ${S})`);

// ---------- WebP and APNG ----------
const w = await addAt('wave', await end());
const wt = [0.1, 0.3, 0.6, 0.85].map((d) => w.start + d);
const wc = []; for (const t of wt) wc.push(await still(t));
ok(wc.join() === 'cyan,magenta,white,cyan', `the WebP plays and loops (${wc.join(', ')})`);
const a = await addAt('blink', await end());
const ac = [await still(a.start + 0.2), await still(a.start + 0.7), await still(a.start + 1.2)];
ok(ac.join() === 'orange,sky,orange', `the APNG plays and loops (${ac.join(', ')})`);
const s = await addAt('still', await end());
ok(Math.abs(s.duration - 4) < 1e-6 && await still(s.start + 0.5) === 'grey', 'a still picture keeps its 4 s length and shows its picture');

// ---------- after a reload ----------
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('text=Open a sample project', { timeout: 30000 }).catch(() => {});
const card = page.locator('.project-card').first();
if (await card.isVisible().catch(() => false)) await card.click();
await idle();
await wait(1500);
const back = (await P()).clips.find((c) => c.id === g.id);
ok(!!back, 'the project opens again with the clip');
ok(back && await still(S + 0.3) === 'green' && await still(S + 0.8) === 'yellow', 'the GIF still plays after a reload');

ok(errs.length === 0, 'no errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
