// Step 12 check: stickers.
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
const E = () => page.evaluate(() => { const s = window.__clipora.editor.get(); return { selection: s.selection, tab: s.inspectorTab }; });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(350); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click(); await box.fill(String(v)); await box.press('Enter');
  await page.waitForTimeout(150);
};
const rgbAt = (fx, fy, size = 0.02) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map(v => v / (d.length / 4));
}, { fx, fy, size });
/** How far right of the centre the sticker's fill colour runs, in canvas pixels. */
const reach = (cx = 0.5, cy = 0.5) => page.evaluate(({ cx, cy }) => {
  const cv = document.querySelector('.player-frame canvas');
  const y = Math.floor(cv.height * cy), x0 = Math.floor(cv.width * cx);
  const d = cv.getContext('2d').getImageData(x0, y, Math.floor(cv.width * 0.45), 1).data;
  const base = [d[0], d[1], d[2]];
  for (let i = 0; i < d.length / 4; i++) if (Math.abs(d[i * 4] - base[0]) + Math.abs(d[i * 4 + 1] - base[1]) + Math.abs(d[i * 4 + 2] - base[2]) > 90) return i;
  return -1;
}, { cx, cy });
const yellow = (c) => c[0] > 200 && c[1] > 160 && c[2] < 110;
const fmt = (c) => c.map(v => v.toFixed(0)).join(',');

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const nClips = p.clips.length;

// the panel
await page.click('.asset-tab:has-text("Stickers")');
await page.waitForSelector('[data-testid="sticker-grid"] .sticker-tile');
const groups = await page.locator('nav[aria-label="Sticker groups"] button').allTextContents();
ok(groups.length === 9 && groups[0] === 'Faces' && groups.includes('Arrows') && !groups.includes('Recent'), `nine sticker groups and no Recent yet (${groups.join(', ')})`);
const faces = await page.locator('[data-testid="sticker-grid"] .sticker-tile').count();
ok(faces >= 10, `the Faces group lists its stickers (${faces})`);
const drawn = await page.evaluate(() => {
  const c = document.querySelector('[data-testid="sticker-grid"] .sticker-tile canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return n / (d.length / 4);
});
ok(drawn > 0.15, `tiles are drawn on their own canvas (${(drawn * 100).toFixed(0)}% inked)`);
ok(await page.locator('.sticker-tile .sticker-moves').count() > 0, 'moving stickers carry a small marker');
await page.click('nav[aria-label="Sticker groups"] button:has-text("Labels")');
const labels = await page.locator('[data-testid="sticker-grid"] .sticker-tile').evaluateAll(b => b.map(x => x.dataset.sticker));
ok(labels.includes('subscribe') && labels.includes('sale'), 'the Labels group has its own stickers');

// search
const search = page.locator('input[aria-label="Search stickers"]');
await search.fill('heart');
await page.waitForTimeout(150);
const found = await page.locator('[data-testid="sticker-grid"] .sticker-tile').evaluateAll(b => b.map(x => x.dataset.sticker));
ok(found.length >= 4 && found.includes('heart') && found.includes('heart-arrow'), `search finds stickers by name and tag (${found.length} for heart)`);
await search.fill('zzqx');
await page.waitForTimeout(150);
ok(await page.locator('.asset-content p.muted:has-text("No stickers match")').count() === 1, 'a search with no match says so');
await search.press('Escape');
await page.waitForTimeout(150);
ok(await search.inputValue() === '' && await page.locator('[data-testid="sticker-grid"] .sticker-tile').count() > 0, 'Esc clears the search');
ok((await P()).clips.length === nClips, 'typing in the search does not trigger editor shortcuts');

// click to add, at the playhead
const T = 1;
await seek(T);
const under = await rgbAt(0.5, 0.5);
await page.click('nav[aria-label="Sticker groups"] button:has-text("Shapes")');
await page.click('.sticker-tile[data-sticker="circle"]');
await page.waitForTimeout(300);
p = await P();
const st = p.clips.find(c => c.kind === 'sticker');
const stTrack = p.tracks.find(t => t.id === st?.trackId);
ok(st && st.sticker.id === 'circle' && Math.abs(st.start - T) < 0.05 && Math.abs(st.duration - 3) < 1e-6 && st.name === 'Circle', 'clicking a tile adds a 3 s sticker at the playhead');
ok(stTrack && stTrack.kind === 'overlay' && st.trackId !== mainId, 'the sticker goes on an overlay track');
let e = await E();
ok(e.selection[0] === st.id && e.tab === 'sticker', 'the new sticker is selected and the Sticker tab opens');
ok(await page.locator('nav[aria-label="Sticker groups"] button:has-text("Recent")').count() === 1, 'a Recent group appears');
const tabs = await page.locator('.insp-tab').allTextContents();
ok(tabs.join(',').startsWith('Sticker') && tabs.includes('Animation'), `sticker clips have Sticker and Animation tabs (${tabs.join(', ')})`);
ok(await page.locator(`[data-clip="${st.id}"] .clip-stickers canvas`).count() > 0, 'the clip on the timeline shows the sticker');

await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(T + 0.5);
const c0 = await rgbAt(0.5, 0.5);
await page.screenshot({ path: out + 's0-added.png' });
ok(yellow(c0) && !yellow(under), `the preview draws the yellow circle in the middle (${fmt(c0)}, was ${fmt(under)})`);
const r0 = await reach();
const side = await page.evaluate(() => { const cv = document.querySelector('.player-frame canvas'); return Math.min(cv.width, cv.height); });
ok(r0 > side * 0.1 && r0 < side * 0.3, `it is a sensible size (${r0} px radius in a ${side} px frame)`);

// motion: pulse grows and shrinks; off holds still
const pulse = async () => { await seek(T + 0.227); const a = await reach(); await seek(T + 0.682); const b = await reach(); return [a, b]; };
const [m1, m2] = await pulse();
ok(m1 - m2 >= 4, `with motion on, the circle pulses (${m1} vs ${m2} px)`);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'sticker' }), st.id);
await page.waitForTimeout(150);
ok(await page.locator('.insp-body button[aria-label="Motion"][aria-checked="true"]').count() === 1, 'the Motion switch starts on');
await setNum('Motion speed', 2);
ok((await clip(st.id)).sticker.motionSpeed === 2, 'motion speed can be set');
await seek(T + 0.1136);
const fast = await reach();
ok(Math.abs(fast - m1) <= 2, `at 2× the pulse peaks twice as early (${fast} vs ${m1} px)`);
await page.click('.insp-body button[aria-label="Motion"]');
await page.waitForTimeout(150);
ok((await clip(st.id)).sticker.motion === false && await page.locator('.insp-body input[aria-label="Motion speed value"]').count() === 0, 'the switch turns motion off and hides the speed');
const [s1, s2] = await pulse();
ok(Math.abs(s1 - s2) <= 1, `with motion off it holds still (${s1} vs ${s2} px)`);
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
ok((await clip(st.id)).sticker.motion !== false, 'undo turns motion back on');

// colour
await page.locator('.insp-body input[type="color"][aria-label="Color"]').fill('#3366ff');
await page.waitForTimeout(200);
ok((await clip(st.id)).sticker.color === '#3366ff', 'the Color field recolours the sticker');
await seek(T + 0.5);
const blue = await rgbAt(0.5, 0.5);
ok(blue[2] > 200 && blue[0] < 110, `the preview shows the new colour (${fmt(blue)})`);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'sticker' }), st.id);
await page.waitForTimeout(150);
await page.click('.insp-body button:has-text("Original color")');
await page.waitForTimeout(150);
ok(!(await clip(st.id)).sticker.color, 'Original color puts the drawn colour back');

// swap
await page.click('.insp-body button[aria-label="Swap for Star"]');
await page.waitForTimeout(150);
let a = await clip(st.id);
ok(a.sticker.id === 'star' && a.name === 'Star' && a.start === st.start && a.duration === st.duration, 'Swap for changes the sticker and keeps its timing');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
ok((await clip(st.id)).sticker.id === 'circle', 'undo swaps it back');

// move it on the preview
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(T + 0.5);
const frame = await page.locator('.player-frame').boundingBox();
await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2);
await page.waitForTimeout(150);
ok((await E()).selection[0] === st.id, 'clicking the sticker on the preview selects it');
await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(frame.x + frame.width / 2 + (i * frame.width * 0.25) / 8, frame.y + frame.height / 2);
await page.mouse.up();
await page.waitForTimeout(200);
a = await clip(st.id);
ok(Math.abs(a.transform.x.value - 0.25) < 0.02, `dragging moves it (x ${a.transform.x.value.toFixed(3)})`);
await seek(T + 0.5);
ok(yellow(await rgbAt(0.75, 0.5)) && !yellow(await rgbAt(0.5, 0.5)), 'the preview follows the move');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
ok((await clip(st.id)).transform.x.value === 0, 'undo puts it back');

// a loop animation
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'sticker' }), st.id);
await page.waitForTimeout(150);
await page.click('.insp-tab:has-text("Animation")');
const kinds = await page.locator('.anim-kinds button').allTextContents();
ok(kinds.join(',') === 'In,Out,Loop', `stickers get In, Out and Loop (${kinds.join(',')})`);
ok(await page.locator('.anim-tile[aria-label="In animation: Typewriter"]').count() === 0, 'text-only In presets stay off stickers');
await page.click('.anim-kinds button:has-text("Loop")');
await page.click('.anim-tile[aria-label="Loop animation: Spin"]');
await page.waitForTimeout(200);
ok((await clip(st.id)).anim?.loop?.id === 'spin-loop', 'a loop preset applies to the sticker');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
ok(!(await clip(st.id)).anim?.loop, 'undo takes it off');

// drag a tile to the timeline, on the sticker's own track after it
await page.click('.asset-tab:has-text("Stickers")');
await page.click('nav[aria-label="Sticker groups"] button:has-text("Love")');
const sb = await page.locator('.tl-scroll').boundingBox();
const cb = await page.locator(`[data-clip="${st.id}"]`).boundingBox();
const px = cb.width / st.duration;
await page.locator('.sticker-tile[data-sticker="heart"]').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: cb.x - sb.x + cb.width + 1.5 * px, y: cb.y - sb.y + cb.height / 2 } });
await page.waitForTimeout(400);
p = await P();
const heart = p.clips.find(c => c.kind === 'sticker' && c.sticker.id === 'heart');
ok(heart && heart.trackId === st.trackId && heart.start > st.start + st.duration + 0.5, `dragging a tile onto the track drops it there (${heart ? heart.start.toFixed(2) : 'none'} s)`);
const recents = await page.locator('nav[aria-label="Sticker groups"] button:has-text("Recent")');
await recents.click();
const rec = await page.locator('[data-testid="sticker-grid"] .sticker-tile').evaluateAll(b => b.map(x => x.dataset.sticker));
ok(rec[0] === 'heart' && rec[1] === 'circle', `Recent lists the newest first (${rec.join(', ')})`);
await page.click('.sticker-head button:has-text("Clear")');
ok(await page.locator('nav[aria-label="Sticker groups"] button:has-text("Recent")').count() === 0, 'Clear empties the Recent group');

// split and delete
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), st.id);
await seek(T + 1.5);
await page.keyboard.press('Control+b');
await page.waitForTimeout(200);
p = await P();
ok(p.clips.filter(c => c.kind === 'sticker' && c.sticker.id === 'circle').length === 2, 'a sticker splits like any clip');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
await page.screenshot({ path: out + 's1-panel.png' });

const sheet = await page.evaluate(() => window.__clipora.stickerSheet(1.5, true));
fs.writeFileSync(out + 's2-sheet.png', Buffer.from(sheet.split(',')[1], 'base64'));

if (doExport) {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - t0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const ex = await page.evaluate(async ({ t }) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    window.__exportFrame = c.toDataURL('image/png');
    const d = g.getImageData(c.width / 2 - 6, c.height / 2 - 6, 12, 12).data; const o = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
    return o.map(x => x / (d.length / 4));
  }, { t: T + 0.5 });
  fs.writeFileSync(out + 's3-export-frame.png', Buffer.from((await page.evaluate(() => window.__exportFrame)).split(',')[1], 'base64'));
  ok(yellow(ex), `the export carries the sticker (${fmt(ex)})`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
