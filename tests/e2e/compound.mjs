// Compound clips (step 34): selected clips become one clip that plays, looks and sounds like its contents; it can be
// trimmed, styled, opened to edit inside (with its own undo and a way back out), nested, exported and broken apart.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const S = () => page.evaluate(() => window.__clipora.editor.get());
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(350); };
const rgbAt = (fx, fy, size = 0.03) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map((v) => Math.round(v / (d.length / 4)));
}, { fx, fy, size });
const isRed = (c) => c[0] > 180 && c[1] < 60 && c[2] < 60;
const isBlue = (c) => c[2] > 180 && c[0] < 60 && c[1] < 80;
const isGreen = (c) => c[1] > 150 && c[0] < 60 && c[2] < 60;
const isDark = (c) => c[0] < 30 && c[1] < 30 && c[2] < 30;
const rms = (from, to, only) => page.evaluate(async ({ from, to, only }) => {
  const b = await window.__clipora.mix(from, to, only);
  if (!b) return 0;
  let s = 0; const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  return Math.sqrt(s / d.length);
}, { from, to, only });
const clickClip = async (id, shift = false) => {
  const el = page.locator(`[data-clip="${id}"]`);
  const b = await el.boundingBox();
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(b.x + Math.min(30, b.width / 2), b.y + b.height - 8);
  if (shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(120);
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);

// Main: red 0-2, a sample video 2-4, green 4-6. Overlay: a small blue square at the top left, 0-4. Audio: music 0-6.
const ids = await page.evaluate(() => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  const main = pr.tracks.find((t) => t.kind === 'main');
  const video = pr.clips.find((c) => c.kind === 'video');
  const music = pr.clips.find((c) => c.kind === 'audio');
  const base = (id, kind, extra) => ({ id, kind, name: id, start: 0, duration: 2, inPoint: 0, speed: 1, transform: { x: { value: 0 }, y: { value: 0 }, scale: { value: 1 }, rotation: { value: 0 }, opacity: { value: 1 } }, volume: { value: 1 }, fadeIn: 0, fadeOut: 0, ...extra });
  const over = { id: 't_over', kind: 'overlay', locked: false, hidden: false, muted: false };
  const aud = pr.tracks.find((t) => t.kind === 'audio') ?? { id: 't_aud', kind: 'audio', locked: false, hidden: false, muted: false };
  pr.tracks = [over, main, aud];
  pr.mainMagnet = undefined;
  pr.background = { kind: 'color', color: '#000000', blur: 0 };
  const v = { ...video, id: 'cv', trackId: main.id, start: 2, duration: 2, inPoint: 0, speed: 1 };
  delete v.speedCurve;
  pr.clips = [
    base('cr', 'color', { trackId: main.id, color: '#ff0000' }),
    v,
    base('cg', 'color', { trackId: main.id, start: 4, color: '#00ff00' }),
    base('cb', 'color', { trackId: over.id, duration: 4, color: '#0000ff', transform: { x: { value: -0.35 }, y: { value: -0.35 }, scale: { value: 0.25 }, rotation: { value: 0 }, opacity: { value: 1 } } }),
    { ...music, id: 'cm', trackId: aud.id, start: 0, duration: 6, inPoint: 0 },
  ];
  e.set({ project: pr, selection: [] });
  return { video: video.id };
});
await page.waitForTimeout(500);
const soundBefore = await rms(0, 4);
ok(soundBefore > 0.01, `the music plays before anything is grouped (${soundBefore.toFixed(3)})`);

// ---- make one ----
ok(await page.locator('button[aria-label="Make compound clip"]').isDisabled(), 'the Make compound clip button waits for two or more clips');
await clickClip('cr');
await clickClip('cv', true);
await clickClip('cb', true);
await clickClip('cm', true);
ok((await S()).selection.length === 4, 'four clips are selected with Shift');
ok(await page.locator('[data-testid=make-compound]').isVisible(), 'the Selection tab offers Make compound clip');
await page.click('button[aria-label="Make compound clip"]');
await page.waitForTimeout(300);
let p = await P();
let k = p.clips.find((c) => c.kind === 'compound');
const main = p.tracks.find((t) => t.kind === 'main');
ok(!!k && k.trackId === main.id && k.start === 0 && Math.abs(k.duration - 6) < 1e-6, 'one compound clip sits on the main track from 0 to 6 s');
ok(k.name === 'Compound clip 1' && (await S()).selection[0] === k.id, 'it is named Compound clip 1 and selected');
ok(p.clips.length === 2 && p.clips.find((c) => c.id === 'cg').start === 6, 'the green clip now follows it at 6 s');
ok(p.tracks.length === 1, 'the emptied overlay and audio tracks are gone');
ok(k.compound.clips.length === 4 && k.compound.tracks.map((t) => t.kind).join() === 'overlay,main,audio', 'inside, the four clips keep their three tracks');
ok(/compound/.test(await page.locator(`[data-clip="${k.id}"]`).getAttribute('class')), 'the timeline draws it as a compound clip');
ok((await page.locator(`[data-clip="${k.id}"] [data-testid=compound-strip] .cmp-lane`).count()) === 3, 'it shows a lane for each track inside');
await page.screenshot({ path: out + 'compound-made.png' });
ok(/Made Compound clip 1/.test(await page.locator('.toast').textContent()), 'a note says it was made and how to open it');

// ---- it plays like its contents ----
await seek(1);
let c = await rgbAt(0.5, 0.75);
ok(isRed(c), `at 1 s the preview shows the red clip inside (${c})`);
c = await rgbAt(0.15, 0.15);
ok(isBlue(c), `and the blue square on top of it (${c})`);
await seek(3);
c = await rgbAt(0.5, 0.75);
ok(!isRed(c) && !isDark(c), `at 3 s the sample video inside plays (${c})`);
await seek(5);
c = await rgbAt(0.15, 0.15);
ok(isDark(c), `at 5 s the compound shows black past the square's end (${c})`);
await seek(6.5);
ok(isGreen(await rgbAt(0.5, 0.5)), 'at 6.5 s the green clip after it shows');
const soundIn = await rms(0, 4);
ok(Math.abs(soundIn - soundBefore) < soundBefore * 0.05, `the music inside sounds the same (${soundIn.toFixed(3)} against ${soundBefore.toFixed(3)})`);

// ---- undo and redo ----
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);
p = await P();
ok(p.clips.length === 5 && !p.clips.some((c) => c.kind === 'compound'), 'one undo gives the five clips back');
await page.keyboard.press('Control+Shift+z');
await page.waitForTimeout(200);
p = await P();
k = p.clips.find((c) => c.kind === 'compound');
ok(!!k, 'redo makes it again');

// ---- the Compound tab ----
await clickClip(k.id);
await page.waitForSelector('[data-testid=compound-section]');
const info = await page.locator('[data-testid=compound-info]').textContent();
ok(/4 clips on 3 tracks inside/.test(info) && /shows all of it/.test(info), `the Compound tab says what is inside (${info})`);
const tabs = await page.locator('.insp-tab').allTextContents();
ok(tabs.join('|') === 'Compound|Basic|Animation|Adjust|Mask|Audio', `its tabs are ${tabs.join(', ')}`);
await page.locator('input[aria-label="Compound clip name"]').fill('Intro');
await page.locator('input[aria-label="Compound clip name"]').press('Enter');
await page.waitForTimeout(150);
k = (await P()).clips.find((c) => c.kind === 'compound');
ok(k.name === 'Intro', 'it can be renamed');

// ---- its own look, movement and sound ----
await page.click('.insp-tab:has-text("Basic")');
const box = page.locator('input[aria-label="Scale value"]');
await box.fill('50');
await box.press('Enter');
await seek(1);
c = await rgbAt(0.5, 0.5);
const corner = await rgbAt(0.04, 0.5);
ok(isRed(c) && isDark(corner), `scaled to 50%, everything inside shrinks together (${c} / ${corner})`);
c = await rgbAt(0.325, 0.325);
ok(isBlue(c), `the blue square shrinks toward the middle with it (${c})`);
await box.fill('100');
await box.press('Enter');
await page.click('.insp-tab:has-text("Audio")');
const vol = page.locator('input[aria-label="Volume value"]');
await vol.fill('0');
await vol.press('Enter');
await page.waitForTimeout(150);
const silent = await rms(0, 4);
ok(silent < 0.001, `its volume at 0 quiets the music inside (${silent.toFixed(4)})`);
await vol.fill('100');
await vol.press('Enter');
await page.waitForTimeout(150);
ok((await rms(0, 4)) > soundBefore * 0.9, 'back at 100% the music is back');

// ---- export sees it too ----
const px = await page.evaluate(() => window.__clipora.stillPixels(1, [[0.5, 0.75], [0.15, 0.15]]));
ok(isRed(px[0]) && isBlue(px[1]), `an exported frame at 1 s shows the red clip and the blue square (${JSON.stringify(px)})`);

// ---- trim it ----
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  const k = pr.clips.find((c) => c.id === id);
  k.inPoint = 1; k.duration = 4;
  pr.clips.find((c) => c.id === 'cg').start = 4;
  e.set({ project: pr });
}, k.id);
await seek(0.5);
ok(isRed(await rgbAt(0.5, 0.75)), 'trimmed by a second at the front, at 0.5 s it shows 1.5 s inside: red');
await seek(1.5);
c = await rgbAt(0.5, 0.75);
ok(!isRed(c) && !isDark(c), `at 1.5 s it shows 2.5 s inside: the video (${c})`);

// ---- open it ----
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'compound' }), k.id);
await seek(1.5);
await page.click('[data-testid=open-compound]');
await page.waitForSelector('[data-testid=compound-bar]');
let st = await S();
ok(st.compoundPath.length === 1 && st.compoundPath[0].name === 'Intro', 'Open to edit opens it');
await page.screenshot({ path: out + 'compound-open.png' });
ok(/Project.*Intro/.test(await page.locator('.cmp-crumbs').textContent()), 'the bar above the timeline reads Project › Intro');
ok(st.project.clips.length === 4 && st.project.tracks.length === 3, 'the timeline shows its four clips on their three tracks');
const ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(Math.abs(ph - 2.5) < 0.02, `the playhead stays on the same frame, 2.5 s inside (${ph})`);
await page.waitForTimeout(600);
c = await rgbAt(0.5, 0.75);
ok(!isRed(c) && !isDark(c), `the preview shows the video inside at 2.5 s (${c})`);
await seek(0.5);
ok(isRed(await rgbAt(0.5, 0.75)), 'the preview shows the inside from its own start: red at 0.5 s');
// Delete the blue square inside.
await clickClip('cb');
await page.keyboard.press('Delete');
await page.waitForTimeout(200);
st = await S();
ok(st.project.clips.length === 3 && st.canUndo, 'a clip deleted inside can be undone inside');
await seek(0.5);
ok(!isBlue(await rgbAt(0.15, 0.15)), 'the square is gone from the preview');
const root = await page.evaluate(() => window.__clipora.rootProject());
ok(root.clips.find((c) => c.kind === 'compound').compound.clips.length === 3, 'saving while it is open saves the change into the whole project');
ok(Math.abs(root.clips.find((c) => c.kind === 'compound').inPoint - 1) < 1e-6, 'and keeps its trim');

// ---- back out ----
await page.click('[data-testid=compound-back]');
await page.waitForTimeout(250);
st = await S();
k = st.project.clips.find((c) => c.kind === 'compound');
ok(st.compoundPath.length === 0 && k.compound.clips.length === 3, 'Back closes it with the change inside');
ok(st.selection[0] === k.id, 'the compound clip is selected again');
await seek(0.5);
ok(!isBlue(await rgbAt(0.15, 0.15)) && isRed(await rgbAt(0.5, 0.75)), 'the outer preview follows the change');
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);
k = (await P()).clips.find((c) => c.kind === 'compound');
ok(k.compound.clips.length === 4, 'one undo outside takes back everything done inside');
await page.keyboard.press('Control+Shift+z');
await page.waitForTimeout(200);
k = (await P()).clips.find((c) => c.kind === 'compound');
ok(k.compound.clips.length === 3, 'and redo puts it back');

// ---- nested ----
await clickClip(k.id);
await clickClip('cg', true);
await page.keyboard.press('Alt+g');
await page.waitForTimeout(300);
p = await P();
const outer = p.clips.find((c) => c.kind === 'compound');
ok(p.clips.length === 1 && outer.name === 'Compound clip 1' && outer.compound.clips.some((c) => c.kind === 'compound'), 'Alt+G puts the compound and the green clip in a new compound');
await seek(0.5);
ok(isRed(await rgbAt(0.5, 0.75)), 'nested, it still plays: red at 0.5 s');
await seek(4.5);
ok(isGreen(await rgbAt(0.5, 0.5)), 'and green at 4.5 s');
ok((await rms(0, 3)) > soundBefore * 0.9, 'the music two levels down still plays');
await page.dblclick(`[data-clip="${outer.id}"]`);
await page.waitForTimeout(200);
ok((await S()).compoundPath.length === 1, 'a double-click opens a compound clip');
await page.dblclick(`[data-clip="${k.id}"]`);
await page.waitForTimeout(200);
st = await S();
ok(st.compoundPath.map((x) => x.name).join(' > ') === 'Compound clip 1 > Intro', 'it opens two levels deep');
ok((await page.locator('.cmp-crumbs li').count()) === 3, 'the bar shows all three levels');
await page.click('.cmp-crumbs button:has-text("Project")');
await page.waitForTimeout(250);
st = await S();
ok(st.compoundPath.length === 0 && st.project.clips.length === 1, 'Project in the bar goes straight back out');
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);
p = await P();
ok(p.clips.length === 2 && p.clips.some((c) => c.id === 'cg'), 'undo takes the nesting back');

// ---- break apart ----
k = p.clips.find((c) => c.kind === 'compound');
await clickClip(k.id);
await page.click('button[aria-label="Break apart"]');
await page.waitForTimeout(300);
p = await P();
ok(!p.clips.some((c) => c.kind === 'compound'), 'Break apart takes the compound away');
const r = p.clips.find((c) => c.id === 'cr');
const v = p.clips.find((c) => c.id === 'cv');
const m = p.clips.find((c) => c.id === 'cm');
ok(r && Math.abs(r.start) < 1e-6 && Math.abs(r.duration - 1) < 1e-3, 'the red clip comes back as the second it showed');
ok(v && Math.abs(v.start - 1) < 1e-3 && Math.abs(v.duration - 2) < 1e-3, 'the video follows it at 1 s');
ok(m && p.tracks.find((t) => t.id === m.trackId).kind === 'audio' && Math.abs(m.inPoint - 1) < 1e-3 && Math.abs(m.duration - 4) < 1e-3, 'the music is back on an audio track, cut to the part shown');
ok(p.clips.find((c) => c.id === 'cg').start === 3, 'the green clip closes up behind them');
ok((await S()).selection.length === 3, 'the clips put back are selected');
await seek(0.5);
ok(isRed(await rgbAt(0.5, 0.75)), 'the preview is unchanged: red at 0.5 s');

// ---- what can't be grouped ----
await page.evaluate(() => window.__clipora.editor.set({ selection: ['cr', 'cg'] }));
await page.waitForTimeout(100);
await page.keyboard.press('Alt+g');
await page.waitForTimeout(200);
const why = await page.locator('.toast').textContent();
ok(/select the clips in between/.test(why), `(${why}) `+ 'clips with another between them on the main track are refused with a reason');
ok(!(await P()).clips.some((c) => c.kind === 'compound'), 'and nothing changes');

await page.screenshot({ path: out + 'compound.png' });
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
