// Step 26 check: the sound effects library.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(300); };
const undo = async () => { await page.keyboard.press('Control+z'); await page.waitForTimeout(200); };
const rows = () => page.locator('[data-testid="sound-effects"] .sfx-row').evaluateAll(b => b.map(x => x.dataset.sfx));
/** The loudness of the mixed sound of some clips between a and b seconds of the timeline. */
const loud = (ids, a, b) => page.evaluate(async ({ ids, a, b }) => {
  const buf = await window.__clipora.mix(a, b, ids);
  if (!buf) return 0;
  const d = buf.getChannelData(0);
  let e = 0; for (let i = 0; i < d.length; i++) e += d[i] * d[i];
  return Math.sqrt(e / d.length);
}, { ids, a, b });

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const nClips = p.clips.length;

// the section
await page.click('.asset-tab:has-text("Audio")');
const sections = await page.locator('nav[aria-label="Audio sections"] button').allTextContents();
ok(sections.join('|') === 'Your audio|Music|Sound effects|Visualizer', `the Audio panel has four sections (${sections.join(', ')})`);
await page.click('nav[aria-label="Audio sections"] button:has-text("Sound effects")');
await page.waitForSelector('[data-testid="sound-effects"] .sfx-row');
const all = await rows();
ok(all.length === 39, `39 sound effects under All (${all.length})`);
const chips = await page.locator('[aria-label="Sound effect groups"] .chip').allTextContents();
ok(chips.join('|') === 'All|Transitions|Interface|Comedy|Magic|Nature|Moments', `seven groups (${chips.join(', ')})`);
await page.click('[aria-label="Sound effect groups"] .chip:has-text("Nature")');
const nature = await rows();
ok(nature.includes('rain') && nature.includes('waves') && !nature.includes('whoosh'), `the Nature group (${nature.join(', ')})`);
const search = page.locator('input[aria-label="Search sound effects"]');
await search.fill('joke');
await page.waitForTimeout(150);
ok((await rows()).join(',') === 'rimshot', `search looks in tags too (${(await rows()).join(', ')} for joke)`);
await search.fill('zzqx');
await page.waitForTimeout(150);
ok(await page.locator('p.muted:has-text("No sound effects match")').count() === 1, 'a search with no match says so');
await search.press('Escape');
await page.click('[aria-label="Sound effect groups"] .chip:has-text("All")');

// every sound is made, at its length, loud enough and clean
const t0 = Date.now();
const stats = {};
for (const id of all) stats[id] = await page.evaluate((id) => window.__clipora.sfxStats(id), id);
const ms = Date.now() - t0;
const lens = await page.evaluate(() => Object.fromEntries(window.__clipora.sfxDefs().map(d => [d.id, d.duration])));
ok(all.every(id => Math.abs(stats[id].duration - lens[id]) < 0.001 && stats[id].rate === 48000), 'every sound is made at its stated length, at 48 kHz');
ok(all.every(id => stats[id].bad === 0 && Math.abs(stats[id].peak - 0.89) < 0.01), 'every sound peaks at about -1 dB, with no broken samples');
ok(all.every(id => Math.max(...stats[id].rms) > 0.02), `none is near silent (quietest ${Math.min(...all.map(id => Math.max(...stats[id].rms))).toFixed(3)})`);
ok(all.every(id => stats[id].tail < 0.05), `every sound fades out at its very end, with no click (loudest end ${Math.max(...all.map(id => stats[id].tail)).toFixed(3)})`);
console.log(`  all 39 made in ${(ms / 1000).toFixed(1)} s`);
const z = (id) => stats[id].zcr, r = (id) => stats[id].rms;
ok(Math.max(...z('whoosh').slice(3, 6)) > 1.8 * z('whoosh')[0] && Math.max(...z('whoosh').slice(3, 6)) > 1.5 * z('whoosh')[8], 'a whoosh gets brighter, then darker');
ok(z('riser')[9] > 4 * z('riser')[0] && r('riser')[9] > 3 * r('riser')[0], 'a riser climbs and swells');
ok(z('downlifter')[0] > 4 * z('downlifter')[8] && r('downlifter')[0] > 3 * r('downlifter')[8], 'a downlifter falls and fades');
ok(z('slide-up')[8] > 2.5 * z('slide-up')[0] && z('slide-down')[0] > 2.5 * z('slide-down')[8], 'slide whistles go up and down');
ok(r('impact')[0] > 4 * r('impact')[5] && z('boom')[5] < 100, 'an impact hits first; a boom rumbles low');
ok(Math.abs(z('ding')[5] - 1318) < 30, `a ding rings at its note (${z('ding')[5].toFixed(0)} Hz)`);
ok(r('heartbeat')[0] > 0.1 && r('heartbeat')[4] < 0.03 && r('heartbeat')[5] > 0.1, 'a heartbeat beats and rests');
ok(z('countdown')[8] > 3 * z('countdown')[0], 'the countdown ends on a higher beep');
ok(stats.rain.stereo > 0.5 && stats.applause.stereo > 0.5 && stats.coin.stereo < 0.05, 'rain and applause are spread wide; a coin sits in the middle');
const sameShape = (a, b) => a.rms.every((v, i) => Math.abs(v - b.rms[i]) < 1e-6);
const again = await page.evaluate(async () => { const a = await window.__clipora.sfxFresh('sparkle'); return a; });
ok(sameShape(again, stats.sparkle), 'a sound comes out the same every time it is made');

// hearing one
const play = (name) => page.locator(`.sfx-row[data-sfx="${name}"] .sfx-play`);
await play('whoosh').click();
await page.waitForTimeout(200);
ok(await play('whoosh').getAttribute('aria-label') === 'Stop Whoosh' && await page.locator('.sfx-row.playing').count() === 1, 'the play button plays the sound and turns into Stop');
// The 1.1 s sound, plus the moment some browsers (Firefox) take to start their sound clock
await page.waitForFunction(() => document.querySelector('.sfx-row[data-sfx="whoosh"] .sfx-play')?.getAttribute('aria-pressed') === 'false', null, { timeout: 3500 }).catch(() => {});
ok(await play('whoosh').getAttribute('aria-pressed') === 'false', 'it goes back to Play when the sound ends');
await play('rain').click();
await page.waitForTimeout(300);
await play('ding').click();
await page.waitForTimeout(300);
ok(await play('rain').getAttribute('aria-pressed') === 'false' && await play('ding').getAttribute('aria-pressed') === 'true', 'playing another stops the first');
await play('ding').click();
await page.waitForTimeout(150);
ok(await page.locator('.sfx-row.playing').count() === 0, 'pressing Stop stops it');
await play('rain').click();
await page.waitForTimeout(300);
await page.click('nav[aria-label="Audio sections"] button:has-text("Your audio")');
ok(await page.evaluate(() => window.__clipora.sfxPlaying()) === null, 'leaving the section stops the sound');
await page.click('nav[aria-label="Audio sections"] button:has-text("Sound effects")');

// adding one
const T = 3;
await seek(T);
const mediaBefore = await page.evaluate(() => window.__clipora.mediaCount());
await page.click('button[aria-label="Add Pop"]');
await page.waitForFunction((n) => window.__clipora.editor.get().project.clips.length === n + 1, nClips, { timeout: 10000 });
p = await P();
const pop = p.clips.find(c => c.name === 'Pop');
ok(!!pop && pop.kind === 'audio' && Math.abs(pop.start - T) < 0.02 && Math.abs(pop.duration - 0.25) < 0.04 && Math.abs(pop.duration * p.fps - Math.round(pop.duration * p.fps)) < 1e-6, `+ adds it at the playhead at its length, to the last whole frame (${pop?.start.toFixed(2)} s, ${pop?.duration.toFixed(2)} s)`);
ok(pop && p.tracks.find(t => t.id === pop.trackId)?.kind === 'audio', 'on an audio track');
ok((await page.evaluate(() => window.__clipora.editor.get().selection))[0] === pop?.id, 'and selected');
const asset = await page.evaluate((id) => window.__clipora.mediaAsset(id), pop.mediaId);
ok(asset.derived === true && asset.sfx === 'pop', 'its sound file is kept with the project, out of Your audio');
await page.click('nav[aria-label="Audio sections"] button:has-text("Your audio")');
ok(await page.locator('.audio-row b:has-text("Pop")').count() === 0, 'Your audio does not list it');
await page.click('nav[aria-label="Audio sections"] button:has-text("Sound effects")');
const lp = await loud([pop.id], T - 0.2, T + 0.4);
const before = await loud([pop.id], T - 0.4, T - 0.05);
ok(lp > 0.03 && before < 1e-4, `the timeline plays it at its place (${lp.toFixed(3)} during, ${before.toExponential(1)} before)`);
const tabs = await page.locator('.insp-tab').allTextContents();
ok(tabs.includes('Audio') && tabs.includes('Speed'), `it gets the usual audio tools (${tabs.join(', ')})`);
await seek(T + 1);
await page.dblclick('.sfx-row[data-sfx="pop"] .meta');
await page.waitForFunction((n) => window.__clipora.editor.get().project.clips.length === n + 2, nClips, { timeout: 10000 });
ok(await page.evaluate(() => window.__clipora.mediaCount()) === mediaBefore + 1, 'adding the same sound again reuses its file');
await undo();

// drag onto the timeline, on the sound's own track after it
const sb = await page.locator('.tl-scroll').boundingBox();
const cb = await page.locator(`[data-clip="${pop.id}"]`).boundingBox();
const px = cb.width / pop.duration;
await page.locator('.sfx-row[data-sfx="whoosh"]').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: cb.x - sb.x + cb.width + 2 * px, y: cb.y - sb.y + cb.height / 2 } });
await page.waitForFunction((n) => window.__clipora.editor.get().project.clips.length === n + 2, nClips, { timeout: 10000 }).catch(() => {});
p = await P();
const wh = p.clips.find(c => c.name === 'Whoosh');
ok(wh && wh.trackId === pop.trackId && Math.abs(wh.start - (T + 0.25 + 2)) < 0.25, `dragging a row onto the track drops it there (${wh ? wh.start.toFixed(2) : 'none'} s)`);
await undo();
p = await P();
ok(!p.clips.some(c => c.name === 'Whoosh'), 'undo takes it off');
await page.screenshot({ path: out + 'sfx1-panel.png' });

if (doExport) {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const e0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - e0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const peaks = await page.evaluate(async ({ T }) => {
    const v = document.querySelector('.modal video');
    const ab = await (await fetch(v.src)).arrayBuffer();
    const b = await new AudioContext().decodeAudioData(ab);
    const d = b.getChannelData(0), sr = b.sampleRate;
    const e = (a, z) => { let s = 0, n = 0; for (let i = Math.floor(a * sr); i < Math.floor(z * sr); i++) { s += d[i] * d[i]; n++; } return Math.sqrt(s / n); };
    return [e(T - 0.3, T - 0.02), e(T, T + 0.06)];
  }, { T });
  ok(peaks[1] > peaks[0] * 1.5, `the export carries the pop over the music (${peaks[0].toFixed(3)} before, ${peaks[1].toFixed(3)} on it)`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
