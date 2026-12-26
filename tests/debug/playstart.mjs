// Debug: what happens in the first second after Play. Prints, per animation frame, the time since Play, the sound
// card's clock, the playhead and whether the wall clock has taken over; then the same after a pause and a second Play.
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
const URL = process.argv[2] || process.env.URL || 'http://localhost:8869/';
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'e2e', 'fixtures', 'framecode.mp4');
const b = await chromium.launch();
const page = await (await b.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await page.waitForTimeout(400);
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(FIX);
const add = page.locator('button[aria-label="Add framecode to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.hover('.media-card:has-text("framecode")');
await add.click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
await page.waitForTimeout(1500);
for (const [label, seekTo] of [['first play at 6 s', 6], ['second play at 1 s', 1], ['third play, no seek', null]]) {
  const rows = await page.evaluate(async (seekTo) => {
    const pl = window.__clipora.player;
    if (seekTo !== null) window.__clipora.seek(seekTo);
    const a = pl.audio;
    const rows = [];
    const w0 = performance.now();
    rows.push(['before', 0, a?.currentTime?.toFixed(4), a?.state, window.__clipora.getPlayhead().toFixed(4)]);
    pl.play();
    const ac = pl.audio;
    rows.push(['after play()', (performance.now() - w0).toFixed(1), ac.currentTime.toFixed(4), ac.state, window.__clipora.getPlayhead().toFixed(4), pl.t0?.toFixed(4), ac.baseLatency, ac.outputLatency]);
    while (performance.now() - w0 < 1200) {
      await new Promise((r) => requestAnimationFrame(r));
      rows.push([(performance.now() - w0).toFixed(1), ac.currentTime.toFixed(4), ac.state, window.__clipora.getPlayhead().toFixed(4), pl.wallFrom ? 'wall' : '']);
    }
    pl.pause();
    rows.push(['paused at', window.__clipora.getPlayhead().toFixed(4)]);
    return rows;
  }, seekTo);
  console.log('== ' + label);
  for (const r of rows) console.log('ps ' + r.join(' '));
  await page.waitForTimeout(800);
}
// Picture against playhead while playing: the frame number drawn, the playhead's frame and the video element's
await page.evaluate(() => {
  window.__code = () => {
    const c = document.querySelector('.player-frame canvas'), x = c.getContext('2d', { willReadFrequently: true }), y = Math.round(c.height / 2);
    const px = (xx) => x.getImageData(Math.round((xx * c.width) / 64), y, 1, 1).data[1], v = (e) => (e * 219) / 255 + 16;
    return Math.round((v(px(31)) - 20) / 8) * 15 + Math.round((v(px(10)) - 20) / 14);
  };
});
await page.evaluate(() => window.__clipora.seek(1.0));
await page.waitForTimeout(800);
const sync = await page.evaluate(async () => {
  const pl = window.__clipora.player;
  const s = []; pl.play();
  const t0 = performance.now();
  // The frame the browser last presented, from requestVideoFrameCallback where it has it
  const vv = [...pl.videos.values()][0];
  let shown = null;
  const watch = () => vv?.requestVideoFrameCallback?.((now, m) => { shown = m.mediaTime; watch(); });
  watch();
  while (performance.now() - t0 < 2500) {
    await new Promise((r) => requestAnimationFrame(r));
    const v = [...pl.videos.values()][0];
    s.push([(performance.now() - t0).toFixed(0), (window.__clipora.getPlayhead() * 30).toFixed(2), window.__code(), v ? (v.currentTime * 30).toFixed(2) : '-', shown === null ? '-' : (shown * 30).toFixed(2), v?.playbackRate?.toFixed(3), pl.audio.outputLatency]);
  }
  pl.pause();
  return s;
});
for (const r of sync) console.log('sy ' + r.join(' '));
await b.close();
