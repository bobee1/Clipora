// Step 107 check: the teleprompter. A script kept with the project, a pace in words a minute, rehearsing, pause,
// speed, size, mirror and line steps, scrolling while recording, and "Pause when I stop talking".
// The camera is the browser's fake device; the microphone is replaced by a tone the test switches on and off.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'] });
await ctx.addInitScript(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    const s = await real({ video: c.video, audio: false });
    if (c.audio) {
      const ac = new AudioContext();
      const osc = ac.createOscillator();
      osc.frequency.value = 300;
      const gain = ac.createGain();
      gain.gain.value = window.__talking ? 0.5 : 0;
      const dst = ac.createMediaStreamDestination();
      osc.connect(gain).connect(dst);
      osc.start();
      window.__mic = (on) => { gain.gain.value = on ? 0.5 : 0; };
      s.addTrack(dst.stream.getAudioTracks()[0]);
    }
    return s;
  };
});
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const pos = async () => Number(await page.getAttribute('.rec-prompt-inner', 'data-pos'));
const offset = async () => Number(await page.getAttribute('.rec-prompt-inner', 'data-offset'));
const info = () => page.textContent('[data-testid="prompt-info"]');
const state = () => page.textContent('[data-testid="prompt-state"]');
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
const box = 'textarea[aria-label="Teleprompter text"]';
const sw = (label) => `[data-testid="record-panel"] button[role="switch"][aria-label="${label}"]`;

// ---- a script typed before scripts were kept per project moves into the first project opened ----
await page.goto(URL);
await page.evaluate(() => localStorage.setItem('clipora.record', JSON.stringify({ source: 'camera', mic: true, corner: 'br', prompt: 'My old script from before.', speed: 5, size: 34 })));
await page.reload();
await page.waitForSelector('.ratio-pick', { timeout: 20000 });
await newProject();
await openRecord();
ok((await page.inputValue(box)) === 'My old script from before.' && (await P()).prompt === 'My old script from before.', 'a script typed before scripts were kept with projects moves into the project');
await page.click('[data-testid="record-panel"] button:has-text("Clear")');
await wait(200);
ok((await page.inputValue(box)) === '' && (await P()).prompt === undefined && /No script yet/.test(await info()), 'Clear empties the script');
ok(await page.locator('[data-testid="prompt-rehearse-open"]').isDisabled(), 'Rehearse waits for a script');

// ---- typing a script ----
const lines = Array.from({ length: 28 }, (_, i) => `Line ${i + 1} is five words.`);
await page.fill(box, lines.join('\n'));
await wait(1200);
ok((await P()).prompt === lines.join('\n'), 'the script is kept with the project as it is typed');
ok(/^140 words · about 1:00 to read/.test(await info()), `it counts the words and the time to read them (${await info()})`);
ok(/140 words a minute/.test(await page.textContent('[data-testid="record-panel"] .field:has(input[aria-label="Scroll speed"]) .plain-readout')), 'the speed is shown in words a minute');
await page.focus('input[aria-label="Scroll speed"]');
await page.keyboard.press('ArrowRight');
await wait(150);
ok(/158 words a minute/.test(await page.textContent('[data-testid="record-panel"] .field:has(input[aria-label="Scroll speed"]) .plain-readout')) && /about 0:53 to read/.test(await info()), `a faster speed shortens the reading time (${await info()})`);
await page.keyboard.press('ArrowLeft');
await wait(150);
// Undo takes the typed script back in one step.
await page.click('.preview, .viewer, body', { position: { x: 5, y: 5 } }).catch(() => {});
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(300);
ok(((await P()).prompt ?? '') === '', 'undo takes the typed script back in one step');
await page.keyboard.press('Control+Shift+z');
await wait(300);
ok((await P()).prompt === lines.join('\n'), 'redo brings it back');

// ---- a text file as the script ----
await page.setInputFiles('input[aria-label="Script file"]', { name: 'script.txt', mimeType: 'text/plain', buffer: Buffer.from('From a file,\r\nwith Windows line ends.\r\n' + lines.join('\r\n')) });
await wait(400);
const fromFile = (await P()).prompt;
ok(fromFile.startsWith('From a file,\nwith Windows line ends.\nLine 1') && !fromFile.includes('\r'), 'a text file becomes the script, with plain line ends');
ok((await page.inputValue(box)).startsWith('From a file'), 'the box shows it');

// ---- rehearse ----
await page.click('[data-testid="prompt-rehearse-open"]');
await page.waitForSelector('[data-testid="prompt-rehearse"]');
ok(await page.locator('[data-testid="prompt-rehearse"] [data-testid="rec-prompt"]').isVisible(), 'Rehearse shows the teleprompter on its own');
ok((await page.locator('.pw').count()) === 147, `every word of the script is shown (${await page.locator('.pw').count()})`);
await wait(300);
const p0 = await pos(), y0 = await offset();
await wait(3000);
const p1 = await pos(), y1 = await offset();
const rate = (p1 - p0) / 3 * 60;
ok(Math.abs(rate - 140) < 25, `it moves at the chosen pace (${rate.toFixed(0)} words a minute, set to 140)`);
ok(y1 > y0 + 10, `the text scrolls up (${y0} to ${y1} px)`);
ok(/Scrolling/.test(await state()), 'it says it is scrolling');
await page.screenshot({ path: out + 'tp1-rehearse.png' });
await page.click('[data-testid="prompt-pause"]');
await wait(200);
const h0 = await pos();
await wait(1200);
ok(Math.abs((await pos()) - h0) < 0.05 && /Paused/.test(await state()), 'Pause holds the script still');
await page.click('[data-testid="prompt-pause"]');
await wait(1000);
ok((await pos()) > h0 + 1, 'Go on moves it again');
await page.click('.rec-prompt-bar button[aria-label="Faster"]');
await page.click('.rec-prompt-bar button[aria-label="Faster"]');
await wait(100);
ok(/176 words a minute/.test(await page.textContent('[data-testid="prompt-wpm"]')), 'the speed can be changed while it runs');
const f0 = await pos();
await wait(2000);
const fr = ((await pos()) - f0) / 2 * 60;
ok(Math.abs(fr - 176) < 30, `and it moves faster (${fr.toFixed(0)} words a minute)`);
await page.click('.rec-prompt-bar button[aria-label="Slower"]');
await page.click('.rec-prompt-bar button[aria-label="Slower"]');
// Space pauses in rehearse; the up arrow steps back a line.
await page.keyboard.press(' ');
await wait(200);
const u0 = await pos();
await page.keyboard.press('ArrowUp');
await wait(200);
const u1 = await pos();
ok(u1 < u0 - 1.5 && u1 > u0 - 8, `the up arrow steps back a line (${u0.toFixed(2)} to ${u1.toFixed(2)} words)`);
await page.keyboard.press('ArrowDown');
await wait(200);
ok(Math.abs((await pos()) - u0) < 0.6, 'the down arrow steps forward again');
await page.keyboard.press('ArrowRight');
await wait(100);
ok(/158 words a minute/.test(await page.textContent('[data-testid="prompt-wpm"]')), 'the right arrow speeds it up');
await page.keyboard.press('ArrowLeft');
// Size and mirror.
const fs0 = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.rec-prompt-inner')).fontSize));
await page.click('.rec-prompt-bar button[aria-label="Bigger text"]');
await wait(200);
const fs1 = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.rec-prompt-inner')).fontSize));
ok(fs1 === fs0 + 4, `A+ makes the text bigger (${fs0} to ${fs1} px)`);
await page.click('.rec-prompt-bar button[aria-label="Smaller text"]');
await page.click('.rec-prompt-bar button:has-text("Mirror")');
await wait(200);
const tf = await page.evaluate(() => document.querySelector('.rec-prompt-inner').style.transform);
ok((await page.getAttribute('.rec-prompt-inner', 'data-mirror')) === 'true' && /scaleX\(-1\)/.test(tf), `Mirror flips the text (${tf})`);
await page.screenshot({ path: out + 'tp2-mirror.png' });
await page.click('.rec-prompt-bar button:has-text("Mirror")');
const before = await pos();
await page.click('[data-testid="prompt-rehearse"] button:has-text("Start again")');
await wait(300);
const again = await pos();
// It goes on scrolling from the first word (140 words a minute is about 0.7 words in 300 ms).
ok(before > 10 && again < 1.5, `Start again goes back to the first word (${before.toFixed(1)} to ${again.toFixed(2)})`);
await page.keyboard.press('Escape');
await wait(300);
ok(!(await page.locator('[data-testid="prompt-rehearse"]').count()), 'Escape closes Rehearse');
ok((await P()).clips.length === 0, 'rehearsing records nothing');

// ---- recording with the teleprompter ----
await page.click('.rec-source:text-is("Camera")');
ok(!(await page.locator(sw('Pause when I stop talking')).isDisabled()), 'with the microphone on, "Pause when I stop talking" can be turned on');
await page.click('[data-testid="rec-start"]');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'countdown', null, { timeout: 15000 });
await wait(300);
ok(/Starts when recording starts/.test(await state()) && (await pos()) === 0, 'during the countdown the script waits at the start');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'recording', null, { timeout: 8000 });
await wait(2000);
const r1 = await pos();
ok(r1 > 2.5, `it scrolls while recording (${r1.toFixed(2)} words in 2 s)`);
await page.keyboard.press('p');
await wait(200);
const r2 = await pos();
await wait(1000);
ok(Math.abs((await pos()) - r2) < 0.05 && /Paused/.test(await state()), 'P pauses it while recording');
ok((await page.evaluate(() => window.__clipora.recorder.get().phase)) === 'recording', 'pausing the script doesn’t stop the recording');
await page.keyboard.press('p');
await wait(800);
ok((await pos()) > r2 + 0.5, 'P again goes on');
await page.click('[data-testid="rec-stop"]');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'idle' && window.__clipora.editor.get().project.clips.length > 0, null, { timeout: 30000 });
ok(true, 'the recording is kept');

// ---- pause when I stop talking ----
await page.click(sw('Pause when I stop talking'));
await wait(100);
ok((await page.getAttribute(sw('Pause when I stop talking'), 'aria-checked')) === 'true', 'the switch turns on');
await page.click('[data-testid="rec-start"]');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'recording', null, { timeout: 15000 });
await wait(1500);
ok((await pos()) < 0.05 && /Waiting for you to speak/.test(await state()), `while quiet, the script waits (${await state()})`);
await page.evaluate(() => window.__mic(true));
await wait(2000);
const v1 = await pos();
ok(v1 > 2 && /Scrolling/.test(await state()), `when you speak, it moves (${v1.toFixed(2)} words)`);
await page.evaluate(() => window.__mic(false));
await wait(1500);
const v2 = await pos();
await wait(1000);
ok(Math.abs((await pos()) - v2) < 0.05 && /Waiting for you to speak/.test(await state()), 'after a pause in speech it waits again');
await page.screenshot({ path: out + 'tp3-voice.png' });
await page.click('[data-testid="rec-cancel"]');
await page.waitForFunction(() => window.__clipora.recorder.get().phase === 'idle', null, { timeout: 15000 });

// Without the microphone the switch can't be used.
await page.click(sw('Microphone'));
await wait(100);
ok(await page.locator(sw('Pause when I stop talking')).isDisabled(), 'with the microphone off, "Pause when I stop talking" is off');
await page.click(sw('Microphone'));
await page.click(sw('Pause when I stop talking'));

// ---- the script stays with the project ----
await wait(1000);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await wait(400);
}
await openRecord();
ok((await page.inputValue(box)).startsWith('From a file') && (await P()).prompt === fromFile, 'the script is still there after a reload');
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('clipora.record')));
ok(!('prompt' in stored) && stored.speed === 5 && stored.voice === false && stored.mirror === false, 'the settings remember speed, mirror and the voice switch, and no longer hold a script');
// A new project starts with its own empty script.
await page.click('button[aria-label="Back to projects"]');
await page.waitForSelector('.home', { timeout: 20000 });
await newProject();
await openRecord();
ok((await page.inputValue(box)) === '', 'a new project has its own empty script');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
