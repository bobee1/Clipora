import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...(process.env.CHROMIUM_EXTRA ? process.env.CHROMIUM_EXTRA.split('|') : []), '--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };

await page.goto(URL);
await page.waitForSelector('text=Create a new video');
await page.screenshot({ path: out + '1-home.png' });
ok(true, 'home loads');

await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(1500);
let p = await P();
ok(p.clips.length === 5, `sample project has 5 clips (${p.clips.map(c => c.kind).join(',')})`);
ok((await page.locator('.clip').count()) === 5, 'timeline shows 5 clips');
await page.screenshot({ path: out + '2-editor.png' });

const pixelSum = () => page.evaluate(() => { const c = document.querySelector('.player-frame canvas'); const x = c.getContext('2d'); const d = x.getImageData(0,0,c.width,c.height).data; let s=0; for (let i=0;i<d.length;i+=4000) s+=d[i]+d[i+1]+d[i+2]; return s; });
ok((await pixelSum()) > 1000, 'preview is drawn');

// play for 1.5 s
await page.evaluate(() => document.activeElement?.blur());
const phStart = await page.evaluate(() => window.__clipora.getPlayhead());
await page.keyboard.press('Space');
await page.waitForTimeout(1500);
await page.keyboard.press('Space');
const ph = (await page.evaluate(() => window.__clipora.getPlayhead())) - phStart;
ok(ph > 0.8 && ph < 2.5, `playback moves the playhead (${ph.toFixed(2)} s)`);

// split the first main clip at 2.5 s
await page.evaluate(() => window.__clipora.editor.get().project && null);
const mainId = p.tracks.find(t => t.kind === 'main').id;
const first = p.clips.filter(c => c.trackId === mainId).sort((a,b)=>a.start-b.start)[0];
await page.click(`[data-clip="${first.id}"]`, { position: { x: 10, y: 30 } });
await page.keyboard.press('ArrowRight');
await page.evaluate(() => 0);
// move the playhead to 2.5 s by clicking the ruler
const zoom = await page.evaluate(() => window.__clipora.editor.get().zoom);
const sc = await page.locator('.tl-scroll').boundingBox();
const scrollLeft = await page.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
await page.mouse.click(sc.x + 2.5 * zoom - scrollLeft, sc.y + 10);
const ph2 = await page.evaluate(() => window.__clipora.getPlayhead());
ok(Math.abs(ph2 - 2.5) < 0.1, `ruler click seeks (${ph2.toFixed(2)})`);
await page.click(`[data-clip="${first.id}"]`, { position: { x: 10, y: 30 } });
await page.keyboard.press('Control+b');
p = await P();
ok(p.clips.length === 6, `Ctrl+B splits the clip (${p.clips.length} clips)`);
await page.keyboard.press('Control+z');
p = await P();
ok(p.clips.length === 5, 'Ctrl+Z undoes the split');
await page.keyboard.press('Control+Shift+z');
p = await P();
ok(p.clips.length === 6, 'Ctrl+Shift+Z redoes it');
await page.keyboard.press('Control+z');

// trim the end of the text clip by dragging its right handle 1 s to the left
p = await P();
const text = p.clips.find(c => c.kind === 'text');
const tb = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
await page.mouse.move(tb.x + tb.width - 2, tb.y + tb.height / 2);
await page.mouse.down();
await page.mouse.move(tb.x + tb.width - 2 - zoom * 0.5, tb.y + tb.height / 2, { steps: 5 });
await page.mouse.move(tb.x + tb.width - 2 - zoom * 1, tb.y + tb.height / 2, { steps: 5 });
await page.mouse.up();
p = await P();
const t2 = p.clips.find(c => c.id === text.id);
ok(Math.abs(t2.duration - (text.duration - 1)) < 0.15, `trim handle shortens text clip ${text.duration.toFixed(2)} -> ${t2.duration.toFixed(2)}`);

// drag the text clip 2 s to the right
const tb2 = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
await page.mouse.move(tb2.x + tb2.width / 2, tb2.y + tb2.height / 2);
await page.mouse.down();
await page.mouse.move(tb2.x + tb2.width / 2 + zoom, tb2.y + tb2.height / 2, { steps: 6 });
await page.mouse.move(tb2.x + tb2.width / 2 + zoom * 2, tb2.y + tb2.height / 2, { steps: 6 });
await page.mouse.up();
p = await P();
const t3 = p.clips.find(c => c.id === text.id);
ok(Math.abs(t3.start - (t2.start + 2)) < 0.2 || Math.abs(t3.start - t2.start - 2) < 0.4, `drag moves text clip ${t2.start.toFixed(2)} -> ${t3.start.toFixed(2)}`);

// edit text through the inspector
await page.click(`[data-clip="${text.id}"]`, { position: { x: 8, y: 20 } });
await page.waitForTimeout(300);
const ta = page.locator('.panel textarea').first();
ok((await ta.count()) === 1, 'inspector shows the text box for a text clip');
await ta.fill('Hello from the test');
await page.click('.player-frame');
await page.waitForTimeout(300);
p = await P();
ok(p.clips.find(c => c.id === text.id).text.content === 'Hello from the test', 'text edit lands in the project');
await page.screenshot({ path: out + '3-edited.png' });

// export 720p
await page.click('button:has-text("Export")');
await page.click('.modal .seg button:has-text("720p")');
const t0 = Date.now();
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
const secs = ((Date.now() - t0) / 1000).toFixed(1);
const info = await page.textContent('.modal .muted');
console.log('export', secs, 's:', info);
const b64 = await page.evaluate(async () => { const v = document.querySelector('.modal video'); const r = await fetch(v.src); const ab = await r.arrayBuffer(); let s=''; const u=new Uint8Array(ab); for (let i=0;i<u.length;i+=0x8000) s+=String.fromCharCode(...u.subarray(i,i+0x8000)); return btoa(s); });
fs.writeFileSync(out + 'v2-export.mp4', Buffer.from(b64, 'base64'));
await page.screenshot({ path: out + '4-export.png' });
await page.click('.modal button[aria-label="Close"]');

// autosave: reload, project should be listed and open with the same clips
const pid = (await P()).id;
const count = (await P()).clips.length;
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
ok((await page.locator('.project-card').count()) >= 1, 'project appears on the home screen after reload');
await page.screenshot({ path: out + '5-home-after.png' });
await page.click('.project-card');
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForTimeout(2000);
p = await P();
ok(p.clips.length === count && p.clips.some(c => c.text?.content === 'Hello from the test'), 'reopened project keeps clips and edits');
ok((await pixelSum()) > 1000, 'media reloads from storage and draws');
await page.screenshot({ path: out + '6-reopened.png' });

console.log('errors:', errs.length ? errs.join('\n') : 'none');
if (errs.length) process.exitCode = 1;
await browser.close();
