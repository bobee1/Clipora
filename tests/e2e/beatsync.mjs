// Step 27 check: beat sync — find the music's beats, cut the main track to them (every beat, every 2, every 4,
// selected clips or all), split a long shot on the beat, line up stickers one per beat, undo, and the empty state.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const near = (a, b, e = 0.002) => Math.abs(a - b) <= e;
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await page.waitForTimeout(250); };
const selectIds = async (ids) => { await page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), ids); await page.waitForTimeout(150); };
const mainClips = async () => {
  const p = await P();
  const main = p.tracks.find((t) => t.kind === 'main').id;
  return p.clips.filter((c) => c.trackId === main).sort((a, b) => a.start - b.start);
};
const pop = page.locator('[role="dialog"][aria-label="Beat sync"]');
const openPop = async () => {
  await blur();
  if (!(await pop.count())) await page.click('button[aria-label="Beat sync"]');
  await pop.waitFor({ timeout: 3000 });
};
const radio = (group, name) => pop.locator(`[role="radiogroup"][aria-label="${group}"] button:has-text("${name}")`);
const applyBtn = () => pop.locator('.beat-pop-actions .btn.primary');
const onBeat = (t, beats) => beats.some((b) => Math.abs(b - t) < 0.002);

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const music = p.clips.find((c) => c.kind === 'audio');
const start = await mainClips();
ok(!!music && start.length === 3, `the sample has music and three clips on the main track (${start.map((c) => c.duration.toFixed(2)).join(', ')})`);

// ---------- open, find beats ----------
await openPop();
ok((await pop.locator('select[aria-label="Music to follow"] option').count()) === 1, 'the popover offers the music to follow');
ok((await pop.locator('text=No beats marked in this music yet.').count()) === 1, 'it says the music has no beats yet');
ok(await applyBtn().isDisabled(), 'nothing can be applied before there are beats');
await page.screenshot({ path: out + 'b0-nobeats.png' });
// The music's sound may still be decoding.
await page.waitForFunction((id) => !!window.__clipora.mediaAsset && window.__clipora.editor.get().project.clips.some((c) => c.id === id), music.id);
for (let i = 0; i < 30; i++) {
  await pop.locator('.beat-pop-find .btn').click();
  await page.waitForTimeout(300);
  if ((await P()).clips.find((c) => c.id === music.id).beats?.length) break;
}
p = await P();
const beatsSrc = p.clips.find((c) => c.id === music.id).beats ?? [];
const beats = beatsSrc.map((s) => s - music.inPoint + music.start).sort((a, b) => a - b);
ok(beats.length >= 20, `Find beats marks the kicks in the music (${beats.length} found)`);
const gaps = beats.slice(1).map((b, i) => b - beats[i]);
ok(gaps.filter((g) => near(g, 0.5, 0.03)).length >= gaps.length * 0.8, 'they are half a second apart, like the kick drum');
const info = await pop.locator('[data-testid="beat-sync-info"]').textContent();
ok(/beats, about 1[12]\d a minute/.test(info) && info.includes(String(beats.length)), `the popover shows the count and the tempo ("${info}")`);
await page.screenshot({ path: out + 'b1-popover.png' });
const box = await pop.boundingBox();
ok(box.y >= 0 && box.y + box.height <= 900, `the popover fits on screen (${Math.round(box.y)} to ${Math.round(box.y + box.height)})`);
await page.click('button[aria-label="Beat sync"]');
await page.waitForTimeout(200);
ok((await pop.count()) === 0, 'pressing Beat sync again closes it');
await page.waitForTimeout(400);
await openPop();

// ---------- cut the whole main track, every 2 beats ----------
await radio('Beat sync mode', 'Cut to beats').click();
await radio('Beat step', 'Every 2').click();
await radio('Clips to cut', 'Whole main track').click();
ok((await applyBtn().textContent()).trim() === 'Cut 3 clips', 'the button says what it will do');
await applyBtn().click();
await page.waitForTimeout(300);
let mc = await mainClips();
ok((await pop.count()) === 0, 'the popover closes after applying');
ok(mc.length === 3 && mc.every((c) => onBeat(c.start + c.duration, beats)), `every clip on the main track now ends on a beat (${mc.map((c) => (c.start + c.duration).toFixed(2)).join(', ')})`);
ok(mc.every((c, i) => i === 0 || near(c.start, mc[i - 1].start + mc[i - 1].duration, 1e-6)), 'each clip starts where the last one ends');
const beatsIn = (c) => beats.filter((b) => b > c.start + 0.25 && b <= c.start + c.duration + 0.001).length;
ok(mc.every((c) => beatsIn(c) === 2), `each lasts two beats (${mc.map(beatsIn).join(', ')})`);
ok(await page.locator('.toast:has-text("Cut 3 clips to the beat")').count() >= 1, 'a note says what was cut');
await page.screenshot({ path: out + 'b2-cut2.png' });
await undo();
mc = await mainClips();
ok(mc.every((c, i) => near(c.duration, start[i].duration, 1e-6)), 'one undo puts every clip back');

// ---------- every 4 beats ----------
await openPop();
ok((await radio('Beat step', 'Every 2').getAttribute('aria-checked')) === 'true', 'the popover remembers the last beat step');
await radio('Beat step', 'Every 4').click();
await radio('Clips to cut', 'Whole main track').click();
await applyBtn().click();
await page.waitForTimeout(300);
mc = await mainClips();
ok(mc.every((c) => beatsIn(c) === 4 && onBeat(c.start + c.duration, beats)), `every 4 beats makes each clip four beats long (${mc.map((c) => c.duration.toFixed(2)).join(', ')})`);
await undo();

// ---------- only the selected clip ----------
await selectIds([start[1].id]);
await openPop();
ok((await radio('Clips to cut', 'Selected').getAttribute('aria-checked')) === 'true', 'with a main clip selected, it cuts the selected clips');
await radio('Beat step', 'Every beat').click();
ok((await applyBtn().textContent()).trim() === 'Cut 1 clip', 'and counts one clip');
await applyBtn().click();
await page.waitForTimeout(300);
mc = await mainClips();
ok(near(mc[0].duration, start[0].duration, 1e-6) && beatsIn(mc[1]) === 1 && onBeat(mc[1].start + mc[1].duration, beats), 'only the selected clip is cut, to the next beat');
ok(near(mc[2].start, mc[1].start + mc[1].duration, 1e-6) && near(mc[2].duration, start[2].duration, 1e-6), 'the clip after it moves up and keeps its length');
await undo();

// ---------- split a long shot on the beat ----------
await selectIds([start[0].id]);
await openPop();
await radio('Beat sync mode', 'Split on beats').click();
await radio('Beat step', 'Every 2').click();
const inside = beats.filter((b) => b > start[0].start + 0.1 && b < start[0].start + start[0].duration - 0.1);
const expectCuts = inside.filter((_, i) => (i + 1) % 2 === 0).length;
await applyBtn().click();
await page.waitForTimeout(300);
mc = await mainClips();
ok(mc.length === 3 + expectCuts, `Split on beats cuts the first shot every 2 beats (${expectCuts} cuts)`);
const pieces = mc.slice(0, expectCuts + 1);
ok(pieces.slice(0, -1).every((c) => onBeat(c.start + c.duration, beats)), 'every cut is on a beat');
ok(near(pieces.reduce((a, c) => a + c.duration, 0), start[0].duration, 1e-4), 'the pieces add up to the original shot');
await undo();
ok((await mainClips()).length === 3, 'undo joins it back');

// ---------- line up stickers ----------
await page.click('.asset-tab:has-text("Stickers")');
await page.waitForTimeout(300);
const stickerIds = [];
for (let i = 0; i < 3; i++) {
  await page.evaluate((t) => window.__clipora.seek(t), 1.13 + i * 0.07);
  await page.waitForTimeout(120);
  const before = (await P()).clips.map((c) => c.id);
  await page.locator('.sticker-tile').first().click();
  await page.waitForTimeout(250);
  const added = (await P()).clips.find((c) => !before.includes(c.id));
  if (added) stickerIds.push(added.id);
}
ok(stickerIds.length === 3, 'three stickers are added just after 1 second');
await selectIds(stickerIds);
await openPop();
await radio('Beat sync mode', 'Line up').click();
await radio('Beat step', 'Every beat').click();
ok((await applyBtn().textContent()).trim() === 'Line up 3 clips', 'Line up counts the selected stickers');
await applyBtn().click();
await page.waitForTimeout(300);
p = await P();
const st = stickerIds.map((id) => p.clips.find((c) => c.id === id).start).sort((a, b) => a - b);
const b0 = beats.reduce((best, b) => (Math.abs(b - 1.13) < Math.abs(best - 1.13) ? b : best), beats[0]);
const i0 = beats.indexOf(b0);
ok(near(st[0], beats[i0]) && near(st[1], beats[i0 + 1]) && near(st[2], beats[i0 + 2]), `they now pop in one per beat (${st.map((x) => x.toFixed(2)).join(', ')})`);
await page.screenshot({ path: out + 'b3-lineup.png' });

// ---------- hints when nothing fits ----------
await selectIds([]);
await openPop();
ok(await applyBtn().isDisabled(), 'with nothing selected, Line up cannot run');
ok((await pop.locator('.beat-pop-why').textContent()).includes('Select text, stickers'), 'and it says what to select');
await radio('Beat sync mode', 'Cut to beats').click();
await radio('Clips to cut', 'Whole main track').click();
ok(!(await applyBtn().isDisabled()), 'Cut to beats on the whole main track needs no selection');
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
ok((await pop.count()) === 0, 'Escape closes the popover');

// ---------- the empty state ----------
await page.evaluate((id) => {
  const ed = window.__clipora.editor;
  const pr = ed.get().project;
  ed.set({ project: { ...pr, clips: pr.clips.filter((c) => c.kind !== 'audio') }, selection: [] });
}, music.id);
await page.waitForTimeout(200);
await openPop();
ok((await pop.locator('[data-testid="beat-sync-empty"]').count()) === 1, 'with no music, it asks for music first');
await page.keyboard.press('Escape');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
