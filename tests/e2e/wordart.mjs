// Step 55 check: word art (gradient fills, second outline, 3D side, ready-made styles).
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(400); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await page.waitForTimeout(250); };
const redo = async () => { await blur(); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(250); };
const select = (id) => page.evaluate((id) => window.__clipora.editor.set({ selection: [id], transitionSel: null }), id);
const deselect = () => page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
const frame = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  return { w: cv.width, h: cv.height, d: Array.from(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data) };
});
const changes = (a, b) => {
  let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < a.h; y += 2) for (let x = 0; x < a.w; x += 2) {
    const i = (y * a.w + x) * 4;
    if (Math.abs(a.d[i] - b.d[i]) + Math.abs(a.d[i + 1] - b.d[i + 1]) + Math.abs(a.d[i + 2] - b.d[i + 2]) > 60) {
      n++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return { n, x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
};
const hash = (f) => { let h = 0; for (let i = 0; i < f.d.length; i += 28) h = (h * 31 + f.d[i]) | 0; return h; };
// Average colour of the coloured (not near grey) pixels in a part of a box.
// Only pixels the text changed count, so the video behind it doesn't.
const tint = (f, x0, y0, x1, y1) => {
  const s = [0, 0, 0]; let n = 0;
  for (let y = Math.round(y0); y < y1; y += 1) for (let x = Math.round(x0); x < x1; x += 1) {
    const i = (y * f.w + x) * 4; const r = f.d[i], g = f.d[i + 1], b = f.d[i + 2];
    const moved = Math.abs(r - plain.d[i]) + Math.abs(g - plain.d[i + 1]) + Math.abs(b - plain.d[i + 2]) > 90;
    if (moved && Math.max(r, g, b) - Math.min(r, g, b) > 90) { s[0] += r; s[1] += g; s[2] += b; n++; }
  }
  return n ? s.map(v => Math.round(v / n)) : null;
};
let plain = null;
const look = async (TT) => { await deselect(); await seek(TT); const f = await frame(); return f; };
const setNum = async (label, v) => {
  const box = page.locator(`input[aria-label="${label} value"]`);
  await box.fill(String(v)); await box.press('Enter'); await page.waitForTimeout(250);
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
const text = (await P()).clips.find(c => c.kind === 'text' && !c.textTemplate && !c.caption);
await select(text.id);
const TT = text.start + Math.min(1.2, text.duration / 2);
// A bigger text makes the colours easy to read.
await page.click('.insp-tab:has-text("Text")');
await setNum('Size', 160);
await seek(TT);
const tabs = await page.locator('.insp-tab').allTextContents();
ok(tabs.indexOf('Word art') === tabs.indexOf('Bubble') + 1, `a text clip has a Word art tab after Bubble (${tabs.join(', ')})`);
await page.click('.insp-tab:has-text("Word art")');
await page.waitForTimeout(200);
const sec = page.locator('[data-testid="wordart"]');
ok(await sec.locator('.art-tile').count() === 13, 'None and 12 styles to pick from');
ok((await sec.locator('.art-name').allTextContents()).join() === 'None,Sunset,Ocean,Candy,Gold,Neon,Comic,Retro,Mint,Fire,Ice,Chrome,Block', 'named Sunset, Ocean, Candy, Gold, Neon, Comic, Retro, Mint, Fire, Ice, Chrome and Block');
ok(await sec.locator('.art-tile[aria-pressed="true"]').getAttribute('data-art') === 'none', 'None is picked to start');
ok(await sec.locator('.art-tile svg text').count() >= 12, 'each style shows an Aa in its look');
plain = await look(TT);
const t0 = (await clip(text.id)).text;
await select(text.id);

// Sunset: yellow at the top running to pink at the bottom.
await sec.locator('.art-tile[data-art="sunset"]').click();
await page.waitForTimeout(250);
let t = (await clip(text.id)).text;
ok(t.wordArt?.id === 'sunset' && t.fill?.stops?.length === 3 && t.fill.angle === 90 && t.strokeWidth === 3, 'Sunset sets a three-colour gradient from top to bottom and a white outline');
const sun = await look(TT);
const box = changes(plain, sun);
ok(box.n > 300, `the style shows on the video (${box.n} sampled pixels changed)`);
const top = tint(sun, box.x0, box.y0, box.x1, box.y0 + box.h * 0.35);
const bot = tint(sun, box.x0, box.y1 - box.h * 0.35, box.x1, box.y1);
ok(top && bot && top[1] > bot[1] + 60 && bot[2] > top[2], `the letters run from yellow at the top (${top}) to pink at the bottom (${bot})`);
await page.screenshot({ path: out + 'w1-sunset.png' });
await select(text.id);

// Angle 0 turns it sideways.
await setNum('Gradient angle', 0);
ok((await clip(text.id)).text.fill.angle === 0, 'the gradient angle can be changed');
const side = await look(TT);
const L = tint(side, box.x0, box.y0, box.x0 + box.w * 0.3, box.y1);
const R = tint(side, box.x1 - box.w * 0.3, box.y0, box.x1, box.y1);
ok(L && R && L[1] > R[1] + 60, `at 0 degrees it runs from the left (${L}) to the right (${R})`);

// The exported frame has the same colours at a spot inside a letter.
let spot = null;
for (let y = box.y0 + 3; y < box.y1 - 3 && !spot; y += 2) for (let x = box.x0 + box.w * 0.4; x < box.x1 - 3 && !spot; x += 2) {
  const xi = Math.round(x);
  const at = (dx, dy) => { const i = ((y + dy) * side.w + xi + dx) * 4; return [side.d[i], side.d[i + 1], side.d[i + 2]]; };
  const c = at(0, 0);
  const i0 = (y * side.w + xi) * 4;
  if (Math.max(...c) - Math.min(...c) < 90 || Math.abs(c[0] - plain.d[i0]) + Math.abs(c[1] - plain.d[i0 + 1]) + Math.abs(c[2] - plain.d[i0 + 2]) < 90) continue;
  let same = true;
  for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) { const o = at(dx, dy); if (Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) > 24) same = false; }
  if (same) spot = { p: [xi / (side.w - 1), y / (side.h - 1)], c };
}
const still = spot ? (await page.evaluate(({ t, p, w, h }) => window.__clipora.stillPixels(t, [p], w, h), { t: TT, p: spot.p, w: side.w, h: side.h }))[0] : null;
ok(!!still && Math.abs(still[0] - spot.c[0]) + Math.abs(still[1] - spot.c[1]) + Math.abs(still[2] - spot.c[2]) < 30, `an exported frame has the same gradient inside a letter (${spot?.c} on screen, ${still} exported)`);
await select(text.id);

// Two colours, then three again; Solid.
await sec.locator('button:has-text("Remove colour 3")').click();
await page.waitForTimeout(200);
ok((await clip(text.id)).text.fill.stops.length === 2, 'the third colour can be removed');
await sec.locator('input[aria-label="Gradient colour 2"]').fill('#00c853');
await page.waitForTimeout(200);
ok((await clip(text.id)).text.fill.stops[1] === '#00c853', 'a gradient colour can be changed');
await sec.locator('button:has-text("Add a colour")').click();
await page.waitForTimeout(200);
ok((await clip(text.id)).text.fill.stops.length === 3, 'and a third added back');
await sec.locator('[aria-label="Fill type"] button:has-text("Solid")').click();
await page.waitForTimeout(200);
ok((await clip(text.id)).text.fill === null, 'Solid goes back to one colour');
await undo();
ok((await clip(text.id)).text.fill?.stops.length === 3, 'undo brings the gradient back');

// Comic: a 3D side down and to the right.
await sec.locator('.art-tile[data-art="comic"]').click();
await page.waitForTimeout(250);
t = (await clip(text.id)).text;
ok(t.extrude?.depth === 0.08 && t.extrude.angle === 45 && t.fill === null && t.color === '#ffe14d', 'Comic is yellow with a black 3D side');
const comic = changes(plain, await look(TT));
await select(text.id);
await sec.locator('label.check-row:has-text("3D side") input').uncheck();
await page.waitForTimeout(200);
ok((await clip(text.id)).text.extrude === null, 'the 3D side can be turned off');
const flat = changes(plain, await look(TT));
// (Chromium shows 6 px of side, Firefox 4: its softer letter edges fall under the test's brightness line sooner)
ok(comic.x1 >= flat.x1 + 4 && comic.y1 >= flat.y1 + 4 && Math.abs(comic.x0 - flat.x0) < 4, `the 3D side reaches down and right (${comic.x1 - flat.x1}, ${comic.y1 - flat.y1} px past the flat letters)`);
await select(text.id);
await undo();
await setNum('3D direction', 225);
const up = changes(plain, await look(TT));
ok(up.x0 <= flat.x0 - 4 && up.y0 <= flat.y0 - 4, `turned to 225 degrees it reaches up and left (${flat.x0 - up.x0}, ${flat.y0 - up.y0} px)`);
await select(text.id);
await setNum('3D depth', 20);
const deep = changes(plain, await look(TT));
ok((await clip(text.id)).text.extrude.depth === 0.2 && deep.x0 < up.x0 - 3 && deep.y0 < up.y0 - 3, `a deeper side reaches further (${up.x0 - deep.x0} px more)`);
await select(text.id);

// Second outline.
await sec.locator('label.check-row:has-text("Second outline") input').check();
await page.waitForTimeout(200);
ok((await clip(text.id)).text.outline2?.width === 4, 'a second outline can be added');
await setNum('Second outline width', 16);
const wide = changes(plain, await look(TT));
ok(wide.x1 > deep.x1 + 6, `a wide second outline makes the letters bigger (${wide.x1 - deep.x1} px further right)`);
await select(text.id);
await sec.locator('input[aria-label="Second outline colour"]').fill('#00c853');
await page.waitForTimeout(200);
const g = await look(TT);
const gt = tint(g, wide.x0, wide.y0, wide.x1, wide.y1);
ok(gt && gt[1] > gt[0] + 40, `its colour shows round the letters (${gt})`);
await select(text.id);

// Every style draws differently.
const hs = new Set();
for (const id of ['sunset', 'ocean', 'candy', 'gold', 'neon', 'comic', 'retro', 'mint', 'fire', 'ice', 'chrome', 'block']) {
  await sec.locator(`.art-tile[data-art="${id}"]`).click();
  await page.waitForTimeout(100);
  hs.add(hash(await look(TT)));
  await select(text.id);
  await page.waitForTimeout(80);
}
ok(hs.size === 12, 'all 12 styles draw, each differently');
await page.screenshot({ path: out + 'w2-block.png' });
await page.locator('.inspector').screenshot({ path: out + 'w3-panel.png' });

// Gold, then remove: the old look comes back.
await sec.locator('.art-tile[data-art="gold"]').click();
await page.waitForTimeout(200);
const tm = performance.now();
for (let i = 0; i < 6; i++) await page.evaluate(({ t }) => window.__clipora.stillPixels(t, [[0.5, 0.5]], 1280, 720), { t: TT + i * 0.03 });
const goldMs = (performance.now() - tm) / 6;
await sec.locator('button[aria-label="Remove word art"]').click();
await page.waitForTimeout(200);
t = (await clip(text.id)).text;
ok(!t.wordArt && t.color === t0.color && t.strokeWidth === t0.strokeWidth && !t.fill && !t.extrude && !t.outline2, 'Remove puts back the look from before the first style');
const back = changes(plain, await look(TT));
ok(back.n < 10, `and the text looks as it did (${back.n} pixels differ)`);
await select(text.id);
const tp = performance.now();
for (let i = 0; i < 6; i++) await page.evaluate(({ t }) => window.__clipora.stillPixels(t, [[0.5, 0.5]], 1280, 720), { t: TT + i * 0.03 });
const plainMs = (performance.now() - tp) / 6;
ok(goldMs < plainMs * 1.6 + 30, `a 3D gradient text costs little to draw (${goldMs.toFixed(0)} ms a frame against ${plainMs.toFixed(0)} ms)`);
await undo();
ok((await clip(text.id)).text.wordArt?.id === 'gold', 'undo brings Gold back');
await redo();
ok(!(await clip(text.id)).text.wordArt, 'redo takes it off again');
await undo();

const pid = (await P()).id;
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
t = (await clip(text.id)).text;
ok(t.wordArt?.id === 'gold' && t.fill?.stops.length === 3 && t.extrude?.depth === 0.06, 'the style is kept after a reload');
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
