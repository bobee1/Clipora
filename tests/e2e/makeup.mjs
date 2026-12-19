// Step 77 check: makeup in the Retouch tab. On a photo of a person, the face finder runs by itself once a makeup part
// is set. Lipstick turns the lips the chosen colour (a swatch, or one's own) while the teeth stay white and the wall
// stays as it was; blush warms the cheeks, brows darken the brows, eyeliner draws a dark line with a wing, and eye
// shadow tints the lids. Looks set several parts at once, Remove and undo work, the preview shows it, and it is kept
// after a reload.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(new globalThis.URL(import.meta.url).pathname);
const personPng = fs.readFileSync(path.join(here, 'fixtures', 'person.png'));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(400); };
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const facesIdle = () => page.waitForFunction(() => window.__clipora.faces.get().phase === 'idle', null, { timeout: 240000 });
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const M = page.locator('[data-testid=makeup]');
const setNum = async (label, v) => {
  const box = M.locator(`input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(400);
};
// The square photo sits in the middle of the 16:9 frame: a point on it, in shares of the frame.
const onFrame = ([x, y]) => [0.5 + (x - 0.5) * (9 / 16), y];
const W = 1920, H = 1080;
/** The mean colour of a small square of export pixels around a point on the photo. */
const at = async (pt, r = 2) => {
  const [u, v] = onFrame(pt);
  const pts = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) pts.push([u + dx / W, v + dy / H]);
  const px = await page.evaluate(([pts, W, H]) => window.__clipora.stillPixels(1, pts, W, H), [pts, W, H]);
  return [0, 1, 2].map((i) => px.reduce((s, p) => s + p[i], 0) / px.length);
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const luma = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const fmt = (c) => c.map((v) => Math.round(v)).join(',');
const diff = (a, b) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Media")').catch(() => {});
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'person.png', mimeType: 'image/png', buffer: personPng });
const add = page.locator('button[aria-label="Add person to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(500);
await add.evaluate((b) => b.click());
await wait(700);
const photo = (await P()).clips.find((c) => c.kind === 'image');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), photo.id);
await M.waitFor({ timeout: 10000 });
const looks = await M.locator('.retouch-looks button').allTextContents();
ok(looks.join(',') === 'None,Fresh,Rosy,Classic red,Smoky,Berry', `the Retouch tab has a Makeup section with its looks (${looks.join(', ')})`);
ok((await M.locator('input[type=range]').count()) === 5 && (await M.locator('.makeup-swatch').count()) >= 25, 'five parts, each with an amount and colours');
ok((await page.evaluate((m) => window.__clipora.faceStats(m).frames, photo.mediaId)) === 0, 'no faces are looked for before any makeup is set');

// Plain pixels first (no makeup, nothing found yet: all the same before and after).
await setNum('Lipstick', 80);
await facesIdle();
await wait(800);
const st = await page.evaluate((m) => window.__clipora.faceStats(m), photo.mediaId);
ok(st.frames === 1 && st.withFaces === 1, 'setting lipstick finds the face by itself');
const f = (await page.evaluate((m) => window.__clipora.facePoints(m), photo.mediaId))[0];
ok(!!f?.lipOuterTop && !!f?.browAMid, 'the face has its lip and brow points');
// Places to look, from the face's own points.
const lowerLip = mix(f.mouthBottom, f.lipOuterBottom, 0.5);
const teeth = mix(f.mouthTop, f.mouthBottom, 0.5);
const wall = [0.62, 0.07];
const cheek = mix(mix(f.eyeAOuter, f.lipOuterRight, 0.42), f.cheekRight, 0.28);
const ew = Math.hypot(f.eyeAOuter[0] - f.eyeAInner[0], f.eyeAOuter[1] - f.eyeAInner[1]);
const browMid = [f.browAMid[0], f.browAMid[1] + ew * 0.1];
// Out past the outer corner, along the wing (see the shader): skin there, before the liner.
const wing = [f.eyeAOuter[0] + (f.eyeAOuter[0] - f.eyeAInner[0]) * 0.1, f.eyeAOuter[1] - ew * 0.056];
const lid = mix(f.eyeATop, f.browAMid, 0.36);
const lipOn = await at(lowerLip), teethOn = await at(teeth, 1), wallOn = await at(wall);
await page.locator('[data-testid=makeup] .retouch-look:has-text("None")').click();
await wait(500);
ok(!(await clip(photo.id)).makeup, 'None takes the makeup off');
const base = { lip: await at(lowerLip), teeth: await at(teeth, 1), wall: await at(wall), cheek: await at(cheek, 3), brow: await at(browMid, 1), wing: await at(wing, 1), lid: await at(lid, 1) };
ok(lipOn[0] - lipOn[1] > base.lip[0] - base.lip[1] + 15, `lipstick makes the lower lip redder (${fmt(base.lip)} to ${fmt(lipOn)})`);
ok(diff(teethOn, base.teeth) < 8, `the teeth stay as they were (${fmt(base.teeth)} and ${fmt(teethOn)})`);
ok(diff(wallOn, base.wall) < 1, 'and so does the wall behind');

// 1. Colours.
await setNum('Lipstick', 80);
await M.locator('button[aria-label="Lipstick colour #8a2440"]').click();
await wait(400);
let c = await clip(photo.id);
const berry = await at(lowerLip);
ok(c.makeup.lipstick.color === '#8a2440' && (await M.locator('button[aria-label="Lipstick colour #8a2440"]').getAttribute('aria-pressed')) === 'true', 'a swatch changes the colour');
ok(luma(berry) < luma(lipOn) - 5, `a darker colour makes darker lips (${fmt(lipOn)} to ${fmt(berry)})`);
await M.locator('input[aria-label="Lipstick own colour"]').fill('#2050c0');
await wait(400);
const blue = await at(lowerLip);
ok((await clip(photo.id)).makeup.lipstick.color === '#2050c0' && blue[2] > blue[0], `one's own colour works too (blue lips: ${fmt(blue)})`);
await undo();
ok((await clip(photo.id)).makeup.lipstick.color === '#8a2440', 'undo takes back the colour');

// 2. The other parts.
await setNum('Blush', 100);
const cheekOn = await at(cheek, 3);
ok(cheekOn[0] / cheekOn[1] > base.cheek[0] / base.cheek[1] + 0.03, `blush warms the cheek (${fmt(base.cheek)} to ${fmt(cheekOn)})`);
await setNum('Brows', 100);
const browOn = await at(browMid, 1);
ok(luma(browOn) < luma(base.brow) - 6, `brows darken the brow (${fmt(base.brow)} to ${fmt(browOn)})`);
await setNum('Eyeliner', 100);
const wingOn = await at(wing, 1);
ok(luma(wingOn) < luma(base.wing) - 25, `eyeliner draws a dark wing past the eye (${fmt(base.wing)} to ${fmt(wingOn)})`);
await M.locator('button[aria-label="Eye shadow colour #5a6e8a"]').click();
await setNum('Eye shadow', 100);
const lidOn = await at(lid, 1);
ok(luma(lidOn) < luma(base.lid) - 6 && lidOn[2] - lidOn[0] > base.lid[2] - base.lid[0] + 3, `eye shadow tints the lid (${fmt(base.lid)} to ${fmt(lidOn)})`);
ok(diff(await at(wall), base.wall) < 1, 'the wall is still untouched');
c = await clip(photo.id);
ok(Object.keys(c.makeup).length === 5, 'all five parts are on the clip');

// 3. Looks, Remove, undo.
await M.locator('[data-look="classic"]').click();
await wait(400);
c = await clip(photo.id);
ok(c.makeup.lipstick.color === '#a8233a' && c.makeup.liner.amount === 55 && !c.makeup.shadow && (await M.locator('[data-look="classic"]').getAttribute('aria-pressed')) === 'true', 'Classic red sets its four parts');
await M.locator('button:has-text("Remove")').click();
await wait(300);
ok(!(await clip(photo.id)).makeup, 'Remove takes it off');
await undo();
ok((await clip(photo.id)).makeup?.lipstick?.color === '#a8233a', 'undo brings it back');

// 4. The preview shows it.
await page.evaluate(() => window.__clipora.seek(1));
await wait(600);
const prev = await page.evaluate(([u, v]) => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(Math.round(u * cv.width) - 1, Math.round(v * cv.height) - 1, 3, 3).data;
  let r = 0, g = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; }
  return [r / 9, g / 9];
}, onFrame(lowerLip));
ok(prev[0] - prev[1] > base.lip[0] - base.lip[1] + 15, `the preview shows the lipstick (${prev.map(Math.round).join(',')})`);
const fb = await page.locator('.player-frame').boundingBox();
const [fx, fy] = onFrame([0.33, 0.1]);
await page.screenshot({ path: out + 'mk1-classic.png', clip: { x: fb.x + fb.width * fx, y: fb.y + fb.height * fy, width: fb.width * 0.13, height: fb.height * 0.25 } });

// 5. A reload keeps it, and the face isn't looked for again.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1500);
const kept = (await P()).clips.find((x) => x.kind === 'image');
ok(kept?.makeup?.lipstick?.color === '#a8233a', 'the makeup is kept after a reload');
const lipBack = await at(lowerLip);
ok(lipBack[0] - lipBack[1] > base.lip[0] - base.lip[1] + 15 && (await page.evaluate(() => window.__clipora.faces.get().phase)) === 'idle', 'and shows straight away, with the face it found before');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
