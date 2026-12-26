// Step 37 check: record the screen, the camera, or both with a camera bubble, with a teleprompter.
// The camera and microphone are the browser's fake devices. Headless Chromium has no screen to share,
// so the test stands in for the screen picker with a drawn picture (blue with a moving white square) and a tone.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'] });
await ctx.addInitScript(() => {
  window.__screenMode = 'ok';
  navigator.mediaDevices.getDisplayMedia = async () => {
    if (window.__screenMode === 'deny') throw new DOMException('Permission denied', 'NotAllowedError');
    const c = document.createElement('canvas');
    c.width = 1600;
    c.height = 1000;
    const g = c.getContext('2d');
    let n = 0;
    const paint = () => {
      g.fillStyle = 'rgb(20,40,230)';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#fff';
      g.fillRect(40 + ((n * 12) % 600), 700, 120, 120);
      n++;
    };
    paint();
    const id = setInterval(paint, 33);
    const stream = c.captureStream(30);
    const ac = new AudioContext();
    const osc = ac.createOscillator();
    osc.frequency.value = 440;
    const dst = ac.createMediaStreamDestination();
    const gain = ac.createGain();
    gain.gain.value = 0.3;
    osc.connect(gain).connect(dst);
    osc.start();
    stream.addTrack(dst.stream.getAudioTracks()[0]);
    stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(id));
    window.__screenStream = stream;
    return stream;
  };
});
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.type() + ': ' + m.text());
});
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => {
  console.log((cond ? 'PASS ' : 'FAIL ') + msg);
  if (!cond) process.exitCode = 1;
};
const wait = (ms) => page.waitForTimeout(ms);
const R = () => page.evaluate(() => window.__clipora.recorder.get());
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
const newProject = async () => {
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length === 0, null, { timeout: 20000 });
  await wait(400);
};
const openRecord = async () => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  await page.click('.asset-nav button:has-text("Record")');
  await page.waitForSelector('[data-testid="record-panel"]');
};
const pickSource = (label) => page.click(`.rec-source:text-is("${label}")`);
/** Records for about `secs` seconds and stops, returning the new clip and its media details. */
const record = async (secs) => {
  const before = (await P()).clips.length;
  await page.click('[data-testid="rec-start"]');
  await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'recording', null, { timeout: 20000 });
  await wait(secs * 1000);
  await page.click('[data-testid="rec-stop"]');
  await page.waitForFunction((n) => window.__clipora.recorder.get().phase === 'idle' && window.__clipora.editor.get().project.clips.length > n, before, { timeout: 30000 });
  await wait(400);
  const p = await P();
  const c = p.clips[p.clips.length - 1];
  const a = await page.evaluate((id) => ({ ...window.__clipora.mediaAsset(id) }), c.mediaId);
  return { c, a };
};
/** Plays the media file in a video element and reads a frame's pixels at points given in shares of the frame. */
const pixelsAt = (mediaId, t, pts) =>
  page.evaluate(
    async ({ mediaId, t, pts }) => {
      const v = document.createElement('video');
      v.muted = true;
      v.src = window.__clipora.mediaUrl(mediaId);
      await new Promise((r) => (v.onloadedmetadata = r));
      v.currentTime = t;
      await new Promise((r) => (v.onseeked = r));
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      const g = c.getContext('2d');
      g.drawImage(v, 0, 0);
      return { dur: v.duration, w: v.videoWidth, h: v.videoHeight, px: pts.map(([x, y]) => [...g.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data].slice(0, 3)) };
    },
    { mediaId, t, pts },
  );
const blueish = ([r, g, b]) => b > 150 && r < 90 && g < 110;

await page.goto(URL);
await newProject();
await openRecord();
ok(true, 'the Media panel has a Record section');
ok((await page.locator('.rec-source').count()) === 3, 'it offers Screen, Camera, and Screen and camera');
ok(await page.locator('[data-testid="record-panel"] .switch, [data-testid="record-panel"] [role="switch"]').count() >= 1, 'it has a Microphone switch');
ok(await page.locator('textarea[aria-label="Teleprompter text"]').isVisible(), 'it has a teleprompter text box');
await pickSource('Screen and camera');
ok(await page.locator('select[aria-label="Camera bubble corner"]').isVisible(), 'choosing screen and camera offers the bubble corner');
await page.selectOption('select[aria-label="Camera bubble corner"]', 'tl');
await page.fill('textarea[aria-label="Teleprompter text"]', Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of what I want to say.`).join('\n'));
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await wait(400);
}
await openRecord();
const kept = await R();
ok(kept.source === 'both' && kept.corner === 'tl' && (await P()).prompt?.startsWith('Line 1'), 'the choices and the teleprompter text are remembered after a reload');

// 1. Camera with microphone.
await pickSource('Camera');
await page.click('[data-testid="rec-start"]');
await page.waitForSelector('[data-testid="recorder"]', { timeout: 10000 });
ok(true, 'Start recording opens the recording window');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'countdown', null, { timeout: 15000 });
ok(await page.locator('.rec-window .vo-count').isVisible(), 'it counts down before recording');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'recording', null, { timeout: 8000 });
const recFrom = Date.now();
ok((await page.locator('.rec-live canvas').count()) === 1, 'it shows the live picture');
ok(await page.locator('[data-testid="rec-prompt"]').isVisible(), 'the teleprompter shows above the picture');
const off0 = Number(await page.getAttribute('.rec-prompt-inner', 'data-offset'));
await wait(1600);
const off1 = Number(await page.getAttribute('.rec-prompt-inner', 'data-offset'));
// It scrolls at a reading pace (140 words a minute by default, measured in the teleprompter check), so 1.6 s of
// eight-word lines moves it about a third of a line.
ok(off1 > off0 + 8, `the teleprompter scrolls while recording (${off0} to ${off1} px)`);
ok(/00:0[1-9]/.test(await page.textContent('[data-testid="rec-time"]')), `the timer counts (${await page.textContent('[data-testid="rec-time"]')})`);
await page.screenshot({ path: out + 'r1-camera.png' });
await wait(800);
const recFor = (Date.now() - recFrom) / 1000;
await page.click('[data-testid="rec-stop"]');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'idle' && window.__clipora.editor.get().project.clips.length > 0, null, { timeout: 30000 });
await wait(500);
let p = await P();
let cam = p.clips[0];
let camA = await page.evaluate((id) => ({ ...window.__clipora.mediaAsset(id) }), cam.mediaId);
ok(cam.kind === 'video' && camA.name.startsWith('Camera recording'), `the recording is on the timeline as a video ("${camA.name}")`);
ok(camA.duration > 2.0 && Math.abs(camA.duration - recFor) < 0.7, `its length matches the time recorded (${camA.duration.toFixed(2)} s for ${recFor.toFixed(2)} s)`);
ok(camA.width > 0 && camA.width % 2 === 0 && camA.height % 2 === 0, `it has the camera's size (${camA.width}×${camA.height})`);
ok(camA.hasAudio, 'it has the microphone sound');
ok(Math.abs(cam.start) < 1e-6, 'it starts at the playhead');
const camPix = await pixelsAt(cam.mediaId, 1.2, [[0.5, 0.5]]);
ok(Number.isFinite(camPix.dur) && camPix.dur > 2, `the file can be seeked (video length ${camPix.dur.toFixed(2)} s)`);
ok(!(await page.locator('[data-testid="recorder"]').count()), 'the recording window closes');

// 2. Screen and camera bubble, at the playhead, with the bubble top left.
const endBefore = (await P()).clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
await page.evaluate(() => window.__clipora.seek(1e9));
await wait(300);
await pickSource('Screen and camera');
await page.evaluate(() => { const s = window.__clipora.recorder.get(); window.__clipora.recorder.set({ mic: false }); });
const both = await record(2.2);
ok(both.a.name.startsWith('Screen recording'), `a screen recording is named for the screen ("${both.a.name}")`);
ok(both.a.width === 1600 && both.a.height === 1000, `it keeps the screen's size (${both.a.width}×${both.a.height})`);
ok(both.a.hasAudio, 'it has the shared screen’s sound');
ok(Math.abs(both.c.start - endBefore) < 0.05, `it goes on the timeline at the playhead (${both.c.start.toFixed(2)} s, playhead ${endBefore.toFixed(2)} s)`);
// Bubble: 26% of the short side (260 px), 40 px in from the top left corner, so its centre is at (170, 170) of 1600×1000.
const bp = await pixelsAt(both.c.mediaId, 1.0, [[170 / 1600, 170 / 1000], [0.6, 0.6], [1 - 170 / 1600, 1 - 170 / 1000]]);
ok(!blueish(bp.px[0]), `the camera shows in a bubble in the top left corner (${bp.px[0]})`);
ok(blueish(bp.px[1]) && blueish(bp.px[2]), `the screen fills the rest of the frame (${bp.px[1]} and ${bp.px[2]})`);

// 3. Screen alone; ending the share from the browser stops and keeps it.
await pickSource('Screen');
const n3 = (await P()).clips.length;
await page.click('[data-testid="rec-start"]');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'recording', null, { timeout: 20000 });
await wait(1500);
// As the browser's own Stop sharing does: the track ends. Firefox doesn't pass a made-up ended event to listeners,
// so the track is stopped too.
await page.evaluate(() => { const t = window.__screenStream.getVideoTracks()[0]; t.dispatchEvent(new Event('ended')); t.stop(); });
await page.waitForFunction((n) => window.__clipora.recorder.get().phase === 'idle' && window.__clipora.editor.get().project.clips.length > n, n3, { timeout: 30000 });
p = await P();
const scr = p.clips[p.clips.length - 1];
const scrA = await page.evaluate((id) => ({ ...window.__clipora.mediaAsset(id) }), scr.mediaId);
ok(scrA.duration > 1.0 && scrA.duration < 2.6, `ending the share in the browser stops and keeps the recording (${scrA.duration.toFixed(2)} s)`);
const sp = await pixelsAt(scr.mediaId, 0.8, [[170 / 1600, 170 / 1000], [0.5, 0.5]]);
ok(blueish(sp.px[0]) && blueish(sp.px[1]), 'screen alone has no camera bubble');
const shots = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
ok(!/couldn/i.test(shots), 'no error notes along the way');

// 4. Cancel during the countdown keeps nothing.
const n4 = (await P()).clips.length;
await page.click('[data-testid="rec-start"]');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'countdown', null, { timeout: 15000 });
await page.click('[data-testid="rec-cancel"]');
await wait(1500);
ok((await R()).phase === 'idle' && (await P()).clips.length === n4, 'Cancel during the countdown adds nothing');
// Escape while recording also cancels.
await page.click('[data-testid="rec-start"]');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'recording', null, { timeout: 20000 });
await page.keyboard.press('Escape');
await wait(800);
ok((await R()).phase === 'idle' && (await P()).clips.length === n4, 'Escape while recording throws the take away');
const trackLive = await page.evaluate(() => window.__screenStream.getTracks().filter((t) => t.readyState === 'live').length);
ok(trackLive === 0, 'the screen share is stopped afterwards');

// 5. A refused screen share says so and leaves nothing open.
await page.evaluate(() => (window.__screenMode = 'deny'));
await page.click('[data-testid="rec-start"]');
await page.waitForFunction(() => document.querySelector('.toast')?.textContent?.includes('screen'), null, { timeout: 8000 });
ok((await toast()).includes('couldn') && (await toast()).includes('screen'), `a refused share says so ("${await toast()}")`);
ok((await R()).phase === 'idle' && !(await page.locator('[data-testid="recorder"]').count()), 'and the recording window is closed');
await page.evaluate(() => (window.__screenMode = 'ok'));

// 6. Undo removes the last recording from the timeline.
const before = (await P()).clips.length;
await page.keyboard.press('Control+z');
await wait(300);
ok((await P()).clips.length === before - 1, 'undo takes the last recording off the timeline');

await page.screenshot({ path: out + 'r2-panel.png' });
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
