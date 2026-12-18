// Step 54 check: text bubbles (speech, thought, shout, labels and notes behind text).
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
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(400); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await page.waitForTimeout(250); };
const redo = async () => { await blur(); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(250); };
const select = (id) => page.evaluate((id) => window.__clipora.editor.set({ selection: [id], transitionSel: null }), id);
const frame = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  return { w: cv.width, h: cv.height, d: Array.from(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data) };
});
// Where two frames differ: the box round the changed pixels, how many changed, and the middle of the lowest changed rows.
const changes = (a, b) => {
  let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  const hit = [];
  for (let y = 0; y < a.h; y += 2) for (let x = 0; x < a.w; x += 2) {
    const i = (y * a.w + x) * 4;
    if (Math.abs(a.d[i] - b.d[i]) + Math.abs(a.d[i + 1] - b.d[i + 1]) + Math.abs(a.d[i + 2] - b.d[i + 2]) > 60) {
      n++; hit.push([x, y]);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  const low = hit.filter(([, y]) => y > y1 - (y1 - y0) * 0.12);
  const lowX = low.reduce((s, [x]) => s + x, 0) / Math.max(1, low.length);
  return { n, x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, lowX, mid: (x0 + x1) / 2 };
};
const hash = (f) => { let h = 0; for (let i = 0; i < f.d.length; i += 28) h = (h * 31 + f.d[i]) | 0; return h; };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
const text = (await P()).clips.find(c => c.kind === 'text' && !c.textTemplate && !c.caption);
ok(!!text, 'the sample has a text clip');
await select(text.id);
const TT = text.start + Math.min(1.2, text.duration / 2);
await seek(TT);
await page.waitForTimeout(300);

const tabs = await page.locator('.insp-tab').allTextContents();
ok(tabs.indexOf('Bubble') === tabs.indexOf('Text') + 1, `a text clip has a Bubble tab after Text (${tabs.join(', ')})`);
await page.click('.insp-tab:has-text("Bubble")');
await page.waitForTimeout(200);
const sec = page.locator('[data-testid="bubble"]');
ok(await sec.locator('.bubble-tile').count() === 12, 'None and 11 shapes to pick from');
ok((await sec.locator('.bubble-name').allTextContents()).join() === 'None,Speech,Round,Thought,Shout,Box,Chat,Callout,Whisper,Pill,Tag,Note', 'named Speech, Round, Thought, Shout, Box, Chat, Callout, Whisper, Pill, Tag and Note');
ok(await sec.locator('.bubble-tile[aria-pressed="true"]').getAttribute('data-bubble') === 'none', 'None is picked to start');
ok(await sec.locator('.bubble-tile svg path').count() >= 11, 'each shape has a small drawing of itself');

const box0 = await page.locator('.cv-box').first().boundingBox();
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await page.waitForTimeout(150);
const plain = await frame();
await select(text.id);
await page.waitForTimeout(150);
const colour0 = (await clip(text.id)).text.color;

// Speech.
await sec.locator('.bubble-tile[data-bubble="speech"]').click();
await page.waitForTimeout(300);
let t = (await clip(text.id)).text;
ok(t.bubble?.id === 'speech' && t.bubble.fill === '#ffffff' && t.bubble.line === 3, 'Speech puts a white bubble with a dark outline on the text');
ok(t.background === null, 'the plain box goes, as the bubble takes its place');
ok(colour0.toLowerCase() === '#ffffff' ? t.color === '#141414' : t.color === colour0, `white text turns dark so it reads on the white bubble (${colour0} to ${t.color})`);
const box1 = await page.locator('.cv-box').first().boundingBox();
ok(box1.width > box0.width + 10 && box1.height > box0.height + 15, `the clip's frame on the video grows round the bubble and its tail (${box0.width.toFixed(0)}x${box0.height.toFixed(0)} to ${box1.width.toFixed(0)}x${box1.height.toFixed(0)})`);
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(TT);
const speech = await frame();
let ch = changes(plain, speech);
ok(ch.n > 400, `the bubble shows on the video (${ch.n} sampled pixels changed)`);
ok(ch.lowX < ch.mid - ch.w * 0.15, `its tail points down on the left (tail at ${((ch.lowX - ch.x0) / ch.w * 100).toFixed(0)}% across)`);
await page.screenshot({ path: out + 'u1-speech.png' });
await select(text.id);
await page.waitForTimeout(150);

// Tail on the right.
await sec.locator('label.check-row:has-text("Tail on the right") input').check();
await page.waitForTimeout(250);
ok((await clip(text.id)).text.bubble.flip === true, 'Tail on the right is stored');
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(TT);
const flipped = await frame();
const chF = changes(plain, flipped);
ok(chF.lowX > chF.mid + chF.w * 0.15, `the tail moves to the right (${((chF.lowX - chF.x0) / chF.w * 100).toFixed(0)}% across)`);
ok(Math.abs(chF.w - ch.w) < 6 && Math.abs(chF.h - ch.h) < 6, 'and the bubble keeps its size');
await select(text.id);
await page.waitForTimeout(150);

// Fill colour and outline.
await sec.locator('input[aria-label="Bubble fill"]').fill('#00c853');
await page.waitForTimeout(250);
ok((await clip(text.id)).text.bubble.fill === '#00c853', 'the fill colour can be changed');
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(TT);
const green = await frame();
const greenShare = (() => { let g = 0, n = 0; for (let y = chF.y0; y < chF.y1; y += 2) for (let x = chF.x0; x < chF.x1; x += 2) { const i = (y * green.w + x) * 4; n++; if (green.d[i + 1] > 150 && green.d[i] < 60 && green.d[i + 2] < 120) g++; } return g / n; })();
ok(greenShare > 0.3, `the bubble is green on the video (${(greenShare * 100).toFixed(0)}% of its box)`);
// The exported frame has the same green at a spot well inside the bubble, away from the letters.
let spot = null;
for (let y = chF.y0 + 4; y < chF.y1 - 4 && !spot; y += 3) for (let x = chF.x0 + 4; x < chF.x1 - 4 && !spot; x += 3) {
  let all = true;
  for (let dy = -4; dy <= 4 && all; dy += 2) for (let dx = -4; dx <= 4 && all; dx += 2) { const i = ((y + dy) * green.w + x + dx) * 4; if (!(green.d[i + 1] > 170 && green.d[i] < 40)) all = false; }
  if (all) spot = [x / (green.w - 1), y / (green.h - 1)];
}
const still = spot ? (await page.evaluate(({ t, p }) => window.__clipora.stillPixels(t, [p], 640, 360), { t: TT, p: spot }))[0] : null;
ok(!!still && Math.abs(still[0] - 0) < 12 && Math.abs(still[1] - 200) < 12 && Math.abs(still[2] - 83) < 12, `an exported frame has the same bubble (${still?.join(',')})`);
await select(text.id);
await page.waitForTimeout(150);
const line = sec.locator('input[aria-label="Outline width value"]');
await line.fill('0');
await line.press('Enter');
await page.waitForTimeout(250);
ok((await clip(text.id)).text.bubble.line === 0, 'the outline can be taken off');
await undo();
ok((await clip(text.id)).text.bubble.line === 3, 'undo brings the outline back');

// The bubble grows with the words.
const ta = page.locator('textarea[aria-label="Text"]');
await page.click('.insp-tab:has-text("Text")');
const before = (await clip(text.id)).text.content;
await page.locator('textarea[aria-label="Text"]').fill(before + ' and a few more words');
await blur();
await page.waitForTimeout(300);
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(TT);
const longer = changes(plain, await frame());
ok(longer.w > chF.w + 30, `more words make a wider bubble (${chF.w} to ${longer.w} px)`);
await undo();
ok((await clip(text.id)).text.content === before, 'undo puts the words back');
await select(text.id);
await page.click('.insp-tab:has-text("Bubble")');
await page.waitForTimeout(200);

// Every shape draws, and each looks different.
const seen = new Map();
for (const id of ['speech', 'round', 'thought', 'shout', 'box', 'chat', 'callout', 'whisper', 'pill', 'tag', 'note']) {
  await sec.locator(`.bubble-tile[data-bubble="${id}"]`).click();
  await page.waitForTimeout(120);
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await seek(TT);
  const f = await frame();
  seen.set(id, { h: hash(f), c: changes(plain, f) });
  await select(text.id);
  await page.waitForTimeout(100);
}
ok(new Set([...seen.values()].map(v => v.h)).size === 11, 'all 11 shapes draw, each differently');
ok([...seen.values()].every(v => v.c.n > 300), 'each one shows on the video');
ok(seen.get('round').c.h > seen.get('pill').c.h && seen.get('shout').c.h > seen.get('pill').c.h, 'round shapes are taller than a pill, so the words fit inside them');
ok(seen.get('thought').c.y1 > seen.get('pill').c.y1 + 8, 'a thought bubble trails little circles below it');
t = (await clip(text.id)).text;
ok(t.bubble.id === 'note' && t.bubble.flip === true, 'a new shape keeps the tail side');
await page.screenshot({ path: out + 'u2-note.png' });
await sec.scrollIntoViewIfNeeded();
await page.locator('.inspector').screenshot({ path: out + 'u3-panel.png' });

// Remove, undo, reload.
await sec.locator('button[aria-label="Remove bubble"]').click();
await page.waitForTimeout(200);
ok(!(await clip(text.id)).text.bubble, 'Remove takes the bubble off');
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(TT);
const gone = changes(plain, await frame());
ok(gone.n < 40, `and the text looks as it did before (${gone.n} pixels differ)`);
await select(text.id);
await undo();
ok((await clip(text.id)).text.bubble?.id === 'note', 'undo brings the note back');
const pid = (await P()).id;
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(1000);
ok((await clip(text.id)).text.bubble?.id === 'note', 'the bubble is kept after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
