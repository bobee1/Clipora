// Step 8 check: masks.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(350); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const val = (a) => a.value;
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(150);
};
/** Mean brightness of a small square of the preview, its centre given as shares of the frame. */
const lumaAt = (fx, fy, size = 0.06) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  let lu = 0; for (let i = 0; i < d.length; i += 4) lu += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return lu / (d.length / 4);
}, { fx, fy, size });
/** The largest jump in brightness between neighbouring pixels on the middle row between two shares of the width. */
const edgeStep = (x0, x1) => page.evaluate(({ x0, x1 }) => {
  const cv = document.querySelector('.player-frame canvas');
  const y = Math.floor(cv.height / 2);
  const a = Math.floor(cv.width * x0), b = Math.floor(cv.width * x1);
  const d = cv.getContext('2d').getImageData(a, y, b - a, 1).data;
  let best = 0, prev = null;
  for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; if (prev !== null) best = Math.max(best, Math.abs(l - prev)); prev = l; }
  return best;
}, { x0, x1 });

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const [c1] = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
const T = c1.start + 4;

// a black background, so what the mask hides reads as black
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await page.click('.insp-body .seg button:has-text("Color")');
await seek(T);
const plainCorner = await lumaAt(0.08, 0.1), plainCentre = await lumaAt(0.5, 0.5);

await page.click(`[data-clip="${c1.id}"]`, { position: { x: 30, y: 20 } });
await seek(T);
await page.click('.insp-tab:has-text("Mask")');
ok(await page.locator('.mask-btn').count() === 8, 'video clips have a Mask tab with None, six shapes and Pen');

// circle
await page.click('.mask-btn[data-mask="circle"]');
await seek(T);
let a = await clip(c1.id);
ok(a.mask?.shape === 'circle' && val(a.mask.maskWidth) === 0.6, 'Circle puts a circle mask on the clip');
const cCorner = await lumaAt(0.08, 0.1), cCentre = await lumaAt(0.5, 0.5);
ok(cCorner < 3 && Math.abs(cCentre - plainCentre) < 8 && plainCorner > 20, `outside the circle is hidden, inside is kept (corner ${cCorner.toFixed(1)} from ${plainCorner.toFixed(0)}, centre ${cCentre.toFixed(0)})`);
ok(await page.locator('.cv-mask-line').count() === 1 && await page.locator('.cv-mask-handle').count() === 5, 'the preview shows the mask outline and its handles');
ok(await page.locator('.cv-handle.nw').count() === 0, 'the move and resize handles step aside while the mask is being edited');
await page.screenshot({ path: out + 'm1-circle.png' });
const hard = await edgeStep(0.2, 0.45);
const outHard = await lumaAt(0.315, 0.5, 0.02);

// invert
await page.click('.insp-body button[aria-label="Invert mask"]');
await seek(T);
ok((await clip(c1.id)).mask.invert === true && await lumaAt(0.5, 0.5) < 3 && await lumaAt(0.08, 0.1) > 20, 'Invert shows the outside and hides the circle');
await page.click('.insp-body button[aria-label="Invert mask"]');

// feather
await setNum('Feather', 60);
await seek(T);
const soft = await edgeStep(0.2, 0.45);
const outSoft = await lumaAt(0.315, 0.5, 0.02);
await page.screenshot({ path: out + 'm1b-feather.png', clip: await page.locator('.player-frame').boundingBox() });
ok(Math.abs(val((await clip(c1.id)).mask.maskFeather) - 0.6) < 1e-6 && outHard < 3 && outSoft > 8 && soft < hard, `Feather softens the edge (just outside: ${outHard.toFixed(1)} hard, ${outSoft.toFixed(1)} feathered; largest step ${soft.toFixed(0)} vs ${hard.toFixed(0)})`);
await setNum('Feather', 0);

// size by typing
await setNum('Mask width', 150);
await seek(T);
a = await clip(c1.id);
ok(Math.abs(val(a.mask.maskWidth) - 1.5) < 1e-6 && await lumaAt(0.08, 0.5) > 10, 'width can be typed, and a wide oval reaches the sides');
await setNum('Mask width', 60);

// on-canvas: move, size, turn, feather
const hb = async (sel) => { const b = await page.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const dragBy = async (sel, dx, dy) => {
  const s = await hb(sel);
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + dx / 2, s.y + dy / 2, { steps: 4 });
  await page.mouse.move(s.x + dx, s.y + dy, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
};
await dragBy('.cv-mask-handle.move', 120, 0);
a = await clip(c1.id);
ok(val(a.mask.maskX) > 0.1 && Math.abs(val(a.mask.maskY)) < 0.02, `dragging the mask moves it (x ${val(a.mask.maskX).toFixed(3)})`);
await dragBy('.cv-mask-handle.size.w', 60, 0);
a = await clip(c1.id);
ok(val(a.mask.maskWidth) > 0.7, `the side handle widens it (${val(a.mask.maskWidth).toFixed(2)})`);
const hBefore = val(a.mask.maskHeight);
await dragBy('.cv-mask-handle.size.h', 0, -40);
a = await clip(c1.id);
ok(val(a.mask.maskHeight) < hBefore - 0.05, `the bottom handle changes its height (${val(a.mask.maskHeight).toFixed(2)})`);
await dragBy('.cv-mask-handle.feather', 0, 50);
a = await clip(c1.id);
ok(val(a.mask.maskFeather) > 0.1, `the arrow handle feathers the edge (${val(a.mask.maskFeather).toFixed(2)})`);
const rh = await hb('.cv-mask-handle.rotate'), mh = await hb('.cv-mask-handle.move');
await page.mouse.move(rh.x, rh.y);
await page.mouse.down();
await page.mouse.move(mh.x + 60, mh.y - 10, { steps: 6 });
await page.mouse.move(mh.x + 80, mh.y, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(200);
a = await clip(c1.id);
ok(Math.abs(val(a.mask.maskRotation)) > 45, `the round handle turns it (${val(a.mask.maskRotation).toFixed(0)}°)`);
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
ok(Math.abs(val((await clip(c1.id)).mask.maskRotation)) < 1e-6, 'undo takes the turn back');

// switching shape keeps where it is
const x0 = val((await clip(c1.id)).mask.maskX);
await page.click('.mask-btn[data-mask="star"]');
a = await clip(c1.id);
ok(a.mask.shape === 'star' && Math.abs(val(a.mask.maskX) - x0) < 1e-6, 'switching shape keeps the mask where it was');
await page.click('.insp-body button:has-text("Reset")');
a = await clip(c1.id);
ok(a.mask.shape === 'star' && val(a.mask.maskX) === 0 && val(a.mask.maskFeather) === 0, 'Reset puts the shape back in the middle');
for (const sh of ['rect', 'heart', 'star']) {
  await page.click(`.mask-btn[data-mask="${sh}"]`);
  await seek(T);
  const inC = await lumaAt(0.5, 0.5, 0.04), outC = await lumaAt(0.08, 0.1);
  ok(inC > 20 && outC < 3, `${sh} shows the middle and hides the corners (${inC.toFixed(0)} / ${outC.toFixed(1)})`);
  await page.screenshot({ path: out + `m2-${sh}.png`, clip: await page.locator('.player-frame').boundingBox() });
}

// linear and mirror
await page.click('.mask-btn[data-mask="linear"]');
await seek(T);
ok(await lumaAt(0.5, 0.25) > 20 && await lumaAt(0.5, 0.75) < 3, 'Linear keeps the top half');
await setNum('Mask rotation', 180);
await seek(T);
ok(await lumaAt(0.5, 0.25) < 3 && await lumaAt(0.5, 0.75) > 20, 'turned round, it keeps the bottom half');
await page.click('.mask-btn[data-mask="mirror"]');
await seek(T);
ok(await lumaAt(0.5, 0.5) > 20 && await lumaAt(0.5, 0.1) < 3 && await lumaAt(0.5, 0.9) < 3, 'Mirror keeps a band through the middle');
ok(await page.locator('.insp-body input[aria-label="Band"]').count() === 1, 'Mirror has a band thickness slider');

// keyframes
await page.click('.mask-btn[data-mask="circle"]');
await page.click('.insp-body button:has-text("Reset")');
await seek(c1.start + 3.5);
await page.click('.insp-body button[aria-label="Add a mask x keyframe here"]');
await seek(c1.start + 4.5);
await setNum('Mask X', 30);
a = await clip(c1.id);
ok(a.mask.maskX.keys?.length === 2, 'the mask position can be keyframed');
const lineX = async () => { const b = await page.locator('.cv-mask-line').boundingBox(); return b.x + b.width / 2; };
await seek(c1.start + 3.5);
const xa = await lineX();
await seek(c1.start + 4);
const xb = await lineX();
await seek(c1.start + 4.5);
const xc = await lineX();
ok(xb > xa + 5 && xc > xb + 5, `the keyframed mask slides across between its keys (${xa.toFixed(0)} → ${xb.toFixed(0)} → ${xc.toFixed(0)})`);

// split keeps the mask on both halves
await seek(c1.start + 2);
await page.keyboard.press('Control+b');
await page.waitForTimeout(200);
p = await P();
const halves = p.clips.filter(c => c.trackId === mainId && c.mediaId === c1.mediaId);
ok(halves.length === 2 && halves.every(c => c.mask?.shape === 'circle'), 'splitting keeps the mask on both halves');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);

// None removes it; text clips have no Mask tab
await page.click(`[data-clip="${c1.id}"]`, { position: { x: 30, y: 20 } });
await page.click('.insp-tab:has-text("Mask")');
await page.click('.mask-btn[data-mask="none"]');
ok(!(await clip(c1.id)).mask, 'None removes the mask');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
const text = p.clips.find(c => c.kind === 'text');
await page.click(`[data-clip="${text.id}"]`, { position: { x: 30, y: 15 } });
ok(await page.locator('.insp-tab:has-text("Mask")').count() === 0, 'text clips have no Mask tab');

if (doExport) {
  // A plain centred circle on the first clip only.
  await page.click(`[data-clip="${c1.id}"]`, { position: { x: 30, y: 20 } });
  await page.click('.insp-tab:has-text("Mask")');
  await page.click('.mask-btn[data-mask="none"]');
  await page.click('.mask-btn[data-mask="circle"]');
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - t0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const ex = await page.evaluate(async (t) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    window.__exportFrame = c.toDataURL('image/png');
    const lum = (fx, fy) => { const s = 30; const d = g.getImageData(c.width * fx - s / 2, c.height * fy - s / 2, s, s).data; let l = 0; for (let i = 0; i < d.length; i += 4) l += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return l / (d.length / 4); };
    return { corner: lum(0.08, 0.1), centre: lum(0.5, 0.5) };
  }, T);
  const png = await page.evaluate(() => window.__exportFrame);
  fs.writeFileSync(out + 'm3-export-frame.png', Buffer.from(png.split(',')[1], 'base64'));
  ok(ex.corner < 6 && ex.centre > 20, `the export carries the mask (corner ${ex.corner.toFixed(1)}, centre ${ex.centre.toFixed(0)})`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
