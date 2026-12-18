// Step 53 check: blend modes on overlay clips, matched against the standard maths in the preview and in export.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(400); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await page.waitForTimeout(250); };
const redo = async () => { await blur(); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(250); };
const select = (id) => page.evaluate((id) => window.__clipora.editor.set({ selection: [id], transitionSel: null }), id);

// Every 6th pixel of the preview, as [r, g, b] 0 to 255.
const grab = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const o = [];
  for (let y = 3; y < cv.height - 3; y += 6) for (let x = 3; x < cv.width - 3; x += 6) { const i = (y * cv.width + x) * 4; o.push([d[i], d[i + 1], d[i + 2]]); }
  return o;
});
// How far the shown frame R is from the standard maths on what was below (B) and the clip alone (S), at opacity a.
const compare = (mode, B, S, R, a = 1) => page.evaluate(({ mode, B, S, R, a }) => {
  let sum = 0, bad = 0;
  for (let i = 0; i < R.length; i++) {
    const b = B[i].map(v => v / 255), s = S[i].map(v => v / 255);
    const m = window.__clipora.blendPixel(mode, b, s);
    for (let ch = 0; ch < 3; ch++) {
      const want = (b[ch] + (m[ch] - b[ch]) * a) * 255;
      const e = Math.abs(want - R[i][ch]);
      sum += e; if (e > 12) bad++;
    }
  }
  return { mean: sum / (R.length * 3), bad: bad / (R.length * 3) };
}, { mode, B, S, R, a });
// What is below the clip: the frame with the clip made see-through for a moment, outside the edit history.
const below = async (id, t, read) => {
  await page.evaluate((id) => { const e = window.__clipora.editor; window.__keep = e.get().project; const p = structuredClone(window.__keep); p.clips.find(c => c.id === id).transform.opacity = { value: 0 }; e.set({ project: p }); }, id);
  await seek(t);
  const r = await read();
  await page.evaluate(() => window.__clipora.editor.set({ project: window.__keep }));
  await seek(t);
  return r;
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const [c1] = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
const text = p.clips.find(c => c.kind === 'text');

// A picture with every hue across and dark to light down, in 16 px blocks, plus a grey row.
const png = await page.evaluate(() => {
  const W = 640, H = 360, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  for (let y = 0; y < H; y += 16) for (let x = 0; x < W; x += 16) {
    g.fillStyle = y < 48 ? `rgb(${x * 255 / W | 0},${x * 255 / W | 0},${x * 255 / W | 0})` : `hsl(${x / W * 360},${y < H / 2 ? 85 : 35}%,${12 + 76 * y / H}%)`;
    g.fillRect(x, y, 16, 16);
  }
  return c.toDataURL('image/png');
});
const T = 1.5;
await page.click('.asset-tab:has-text("Media")').catch(() => {});
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles({ name: 'hues.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
const addBtn = page.locator('button[aria-label="Add hues to the timeline"]');
await addBtn.waitFor({ state: 'attached', timeout: 20000 });
const tb = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
const sb = await page.locator('.tl-scroll').boundingBox();
const px = tb.width / text.duration;
await addBtn.locator('..').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: tb.x - sb.x + (T - text.start) * px + 2, y: tb.y - sb.y + tb.height / 2 } });
await page.waitForTimeout(400);
p = await P();
const img = p.clips.find(c => c.kind === 'image');
ok(!!img && img.trackId !== mainId, 'the hues picture sits on an overlay track');
await select(img.id);
const TT = img.start + 0.5;
await seek(TT);

// The panel.
await page.click('.insp-tab:has-text("Picture")');
await page.waitForTimeout(200);
const sec = page.locator('[data-testid="blend"]');
ok(await sec.count() === 1, 'the Picture tab has a Blend section');
const heads = await page.locator('.insp-body > .insp-section > h4 .h4-title').allTextContents();
ok(heads.indexOf('Blend') === heads.indexOf('Transform') + 1, `it comes right after Transform (${heads.slice(0, 4).join(', ')})`);
const tiles = sec.locator('.blend-tile');
ok(await tiles.count() === 17, `17 modes to pick from (${await tiles.count()})`);
const names = await sec.locator('.blend-name').allTextContents();
ok(names.join() === 'Normal,Darken,Multiply,Colour burn,Lighten,Screen,Colour dodge,Add,Overlay,Soft light,Hard light,Difference,Exclusion,Hue,Saturation,Colour,Luminosity', 'in groups: darken, lighten, contrast, compare, colour');
ok((await sec.locator('.blend-tile[aria-pressed="true"]').textContent()) === 'Normal', 'Normal is picked to start');
ok((await sec.locator('.blend-hint').textContent()).includes('everything below'), 'an overlay clip says it mixes with everything below it');
await sec.scrollIntoViewIfNeeded();
await page.screenshot({ path: out + 'b1-panel.png' });

const B = await below(img.id, TT, grab);
const S = await grab();
ok(S.some((v, i) => Math.abs(v[0] - B[i][0]) > 30), 'the picture covers what is below in Normal');

// Screen, picked with a click, matches the standard maths.
await sec.locator('.blend-tile[data-mode="screen"]').click();
await page.waitForTimeout(250);
ok((await clip(img.id)).blend === 'screen', 'clicking Screen stores it on the clip');
ok((await sec.locator('.blend-tile[aria-pressed="true"]').textContent()) === 'Screen' && (await sec.locator('.blend-now').textContent()) === 'Screen', 'the Screen tile is marked and named in the heading');
await seek(TT);
let R = await grab();
let e = await compare('screen', B, S, R);
ok(e.mean < 2.5 && e.bad < 0.01, `Screen matches the maths (average gap ${e.mean.toFixed(2)} of 255)`);
const lighter = R.filter((v, i) => v[0] + v[1] + v[2] >= S[i][0] + S[i][1] + S[i][2] - 3).length / R.length;
ok(lighter > 0.97, `Screen never darkens the picture (${(lighter * 100).toFixed(1)}%)`);
await page.screenshot({ path: out + 'b2-screen.png' });

// Every other mode, the same way.
const modes = ['darken', 'multiply', 'color-burn', 'lighten', 'color-dodge', 'lighter', 'overlay', 'soft-light', 'hard-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
const misses = [];
let worst = 0;
for (const m of modes) {
  await sec.locator(`.blend-tile[data-mode="${m}"]`).click();
  await page.waitForTimeout(150);
  await seek(TT);
  R = await grab();
  e = await compare(m, B, S, R);
  worst = Math.max(worst, e.mean);
  if (!(e.mean < 3 && e.bad < 0.02)) misses.push(`${m} ${e.mean.toFixed(2)}/${(e.bad * 100).toFixed(1)}%`);
}
ok(misses.length === 0, `all 15 other modes match the maths in the preview (worst average gap ${worst.toFixed(2)})${misses.length ? ': ' + misses.join(', ') : ''}`);
ok((await clip(img.id)).blend === 'luminosity', 'the last one picked is kept');

// Opacity softens the mix.
await sec.locator('.blend-tile[data-mode="multiply"]').click();
const op = page.locator('input[aria-label="Opacity value"]');
await op.fill('50');
await op.press('Enter');
await page.waitForTimeout(250);
await seek(TT);
R = await grab();
e = await compare('multiply', B, S, R, 0.5);
ok(e.mean < 2.5 && e.bad < 0.01, `Multiply at 50% opacity is half way between below and the full mix (gap ${e.mean.toFixed(2)})`);
await undo();
ok((await clip(img.id)).transform.opacity.value === 1 && (await clip(img.id)).blend === 'multiply', 'undo takes back the opacity and keeps Multiply');
await undo();
ok((await clip(img.id)).blend === 'luminosity', 'undo again goes back to the mode before (Luminosity)');
await redo();
ok((await clip(img.id)).blend === 'multiply', 'redo brings Multiply back');

// Export makes the same picture.
const pts = [];
for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) pts.push([(40 + i * 160) / 640, (88 + j * 96) / 360]);
const still = (t) => page.evaluate(({ t, pts }) => window.__clipora.stillPixels(t, pts), { t, pts });
const sB = await below(img.id, TT, () => still(TT));
await page.evaluate((id) => { const e = window.__clipora.editor; window.__keep = e.get().project; const p = structuredClone(window.__keep); delete p.clips.find(c => c.id === id).blend; e.set({ project: p }); }, img.id);
const sS = await still(TT);
await page.evaluate(() => window.__clipora.editor.set({ project: window.__keep }));
const sR = await still(TT);
e = await compare('multiply', sB, sS, sR);
ok(e.mean < 3, `an exported frame in Multiply matches the maths too (gap ${e.mean.toFixed(2)})`);
await sec.locator('.blend-tile[data-mode="difference"]').click();
await page.waitForTimeout(200);
const sR2 = await still(TT);
e = await compare('difference', sB, sS, sR2);
ok(e.mean < 3, `and in Difference (gap ${e.mean.toFixed(2)})`);

// Reset.
await sec.locator('button[aria-label="Reset blend to Normal"]').click();
await page.waitForTimeout(250);
ok(!('blend' in (await clip(img.id))), 'Reset puts it back to Normal and removes the setting');
await seek(TT);
R = await grab();
ok(R.every((v, i) => Math.abs(v[0] - S[i][0]) < 3 && Math.abs(v[2] - S[i][2]) < 3), 'the frame is the plain picture again');
ok(await sec.locator('button[aria-label="Reset blend to Normal"]').count() === 0, 'the Reset button goes away at Normal');

// Split keeps the mode on both halves; save and reload keep it.
await sec.locator('.blend-tile[data-mode="overlay"]').click();
await page.waitForTimeout(200);
await seek(img.start + 1);
await blur();
await page.keyboard.press('Control+b');
await page.waitForTimeout(300);
const halves = (await P()).clips.filter(c => c.kind === 'image');
ok(halves.length === 2 && halves.every(c => c.blend === 'overlay'), 'splitting keeps Overlay on both halves');
const pid = (await P()).id;
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(1200);
ok((await P()).clips.filter(c => c.kind === 'image').every(c => c.blend === 'overlay'), 'Overlay is kept after a reload');

// Text clips blend too; a main-track clip says what it mixes with; audio has no blend.
await select(text.id);
await page.click('.insp-tab:has-text("Basic")');
await page.waitForTimeout(200);
ok(await page.locator('[data-testid="blend"]').count() === 1, 'a text clip has Blend in its Basic tab');
await page.locator('[data-testid="blend"] .blend-tile[data-mode="difference"]').click();
await page.waitForTimeout(200);
ok((await clip(text.id)).blend === 'difference', 'and takes a mode');
const tAt = text.start + Math.min(1, text.duration / 2);
await page.evaluate((id) => { const e = window.__clipora.editor; window.__keep = e.get().project; const p = structuredClone(window.__keep); delete p.clips.find(c => c.id === id).blend; e.set({ project: p }); }, text.id);
await seek(tAt);
const tN = await grab();
await page.evaluate(() => window.__clipora.editor.set({ project: window.__keep }));
await seek(tAt);
const tD = await grab();
const changed = tD.filter((v, i) => Math.abs(v[0] - tN[i][0]) + Math.abs(v[1] - tN[i][1]) + Math.abs(v[2] - tN[i][2]) > 30).length;
ok(changed > 5, `the text looks different in Difference (${changed} sampled pixels changed)`);
await select(c1.id);
await page.click('.insp-tab:has-text("Video")');
await page.waitForTimeout(200);
ok((await page.locator('[data-testid="blend"] .blend-hint').textContent()).includes('main track'), 'a main-track clip explains it mixes with the background');
const audio = (await P()).clips.find(c => c.kind === 'audio');
if (audio) {
  await select(audio.id);
  await page.waitForTimeout(200);
  ok(await page.locator('[data-testid="blend"]').count() === 0, 'an audio clip has no Blend section');
}

// Speed: a blended overlay costs little when drawing a frame.
const cost = await page.evaluate(async ({ id, t }) => {
  const e = window.__clipora.editor;
  const run = async () => { const s = performance.now(); for (let i = 0; i < 12; i++) await window.__clipora.stillPixels(t, [[0.5, 0.5]], 640, 360); return (performance.now() - s) / 12; };
  const withBlend = await run();
  const keep = e.get().project; const p = structuredClone(keep); p.clips.filter(c => c.kind === 'image').forEach(c => delete c.blend); e.set({ project: p });
  const without = await run();
  e.set({ project: keep });
  return { withBlend, without };
}, { id: img.id, t: TT });
ok(cost.withBlend < cost.without * 1.6 + 8, `a blended frame takes ${cost.withBlend.toFixed(1)} ms against ${cost.without.toFixed(1)} ms plain`);

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
