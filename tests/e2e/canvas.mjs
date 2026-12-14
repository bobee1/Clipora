// Step 2 check: on-canvas editing in the player.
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
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const sel = () => page.evaluate(() => window.__clipora.editor.get().selection);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(150); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const center = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
async function dragBy(from, dx, dy, opts = {}) {
  if (opts.shift) await page.keyboard.down('Shift');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8);
  await page.mouse.up();
  if (opts.shift) await page.keyboard.up('Shift');
}

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const ocean = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start)[0];
const text = p.clips.find(c => c.kind === 'text');
const frame = await page.locator('.player-frame').boundingBox();
const k = frame.width / p.width;

// click the picture: picks the video under the pointer
await seek(0.2);
await page.mouse.click(frame.x + frame.width * 0.7, frame.y + frame.height * 0.75);
ok((await sel())[0] === ocean.id, 'clicking the preview selects the clip under the pointer');
ok(await page.locator('.cv-box').count() === 1, 'selection box shows on the preview');

// move it 120 px right and 60 px down
let bb = await page.locator('.cv-box').boundingBox();
await dragBy({ x: frame.x + frame.width * 0.7, y: frame.y + frame.height * 0.75 }, 120, 60);
let c = await clip(ocean.id);
ok(Math.abs(c.transform.x.value - 120 / k / p.width) < 0.01 && Math.abs(c.transform.y.value - 60 / k / p.height) < 0.01, `dragging moves the clip (x ${c.transform.x.value.toFixed(3)}, y ${c.transform.y.value.toFixed(3)})`);
await page.keyboard.press('Control+z');

// snap to centre: drag 3 px only after moving away, ends near centre
await dragBy({ x: frame.x + frame.width * 0.7, y: frame.y + frame.height * 0.75 }, 3, 2);
c = await clip(ocean.id);
ok(c.transform.x.value === 0 && c.transform.y.value === 0, 'small moves near the centre snap to it');

// resize from a corner, smaller
const se = page.locator('.cv-handle.se');
await dragBy(center(await se.boundingBox()), -frame.width * 0.25, -frame.height * 0.25);
c = await clip(ocean.id);
ok(c.transform.scale.value < 0.75 && c.transform.scale.value > 0.35, `corner drag resizes (scale ${c.transform.scale.value})`);
bb = await page.locator('.cv-box').boundingBox();
ok(bb.width < frame.width * 0.8, 'box follows the new size');

// rotate with shift: 15 degree steps
const rot = page.locator('.cv-rotate');
const rb = center(await rot.boundingBox());
const bc = center(await page.locator('.cv-box').boundingBox());
await dragBy(rb, (bc.x - rb.x) + 140, -(rb.y - bc.y) + 40, { shift: true });
c = await clip(ocean.id);
ok(c.transform.rotation.value !== 0 && Math.abs(c.transform.rotation.value % 15) < 1e-6, `rotate handle turns it in 15° steps with Shift (${c.transform.rotation.value}°)`);
await page.screenshot({ path: out + 'cv-1.png' });
await page.keyboard.press('Control+z');
c = await clip(ocean.id);
ok(c.transform.rotation.value === 0, 'undo takes the rotation back');

// text on top: clicking it picks the text, not the video under it
await seek(1.5);
await page.waitForTimeout(300);
const ty = frame.y + frame.height * (0.5 - 0.28);
await page.mouse.click(frame.x + frame.width / 2, ty);
ok((await sel())[0] === text.id, 'clicking the title picks the text above the video');

// keyframes: key position at 1.5 s, drag at 2.5 s, check two keys
await page.click('.insp-tabs button:has-text("Basic")');
await page.click('button[aria-label^="Add a position x keyframe"]');
await page.click('button[aria-label^="Add a position y keyframe"]');
await seek(2.5);
await page.waitForTimeout(200);
await dragBy({ x: frame.x + frame.width / 2, y: ty }, 0, 120);
c = await clip(text.id);
ok(c.transform.y.keys?.length === 2 && c.transform.y.keys[1].v > c.transform.y.keys[0].v, 'dragging with keyframes on adds a key at the playhead');
await seek(2.0);
await page.waitForTimeout(250);
const mid = await page.locator('.cv-box').boundingBox();
await seek(2.5);
await page.waitForTimeout(250);
const end = await page.locator('.cv-box').boundingBox();
ok(end.y > mid.y + 20, 'box follows the animation as the playhead moves');
await page.screenshot({ path: out + 'cv-2.png' });

// double-click the text: the text box in the inspector gets focus
await page.mouse.dblclick(end.x + end.width / 2, end.y + end.height / 2);
await page.waitForTimeout(200);
ok(await page.evaluate(() => document.activeElement?.tagName === 'TEXTAREA'), 'double-clicking text opens it for typing');
await page.keyboard.press('Control+A');
await page.keyboard.type('Typed on canvas');
const pb = await page.locator('.cv-overlay').boundingBox();
await page.mouse.click(pb.x + 6, pb.y + 6);
await page.waitForTimeout(200);
ok(await page.evaluate((id) => window.__clipora.editor.get().project.clips.find((c) => c.id === id).text.content, text.id) === 'Typed on canvas', 'typed text is kept when clicking the preview');

// locked track: no box handles, no moves
await page.keyboard.press('Escape');
await page.click('button[aria-label="Lock Overlay 1"]');
await page.mouse.click(end.x + end.width / 2, end.y + end.height / 2);
ok((await sel())[0] !== text.id, 'clips on a locked track cannot be picked on the preview');

console.log('errors:', errs.length ? errs.join('\n') : 'none');
if (errs.length) process.exitCode = 1;
await browser.close();
