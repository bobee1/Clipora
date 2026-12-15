// Step 18 check: built-in templates, filling the spots, replacing a clip, finishing, and saving your own template.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms = 200) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(400); };
const blur = () => page.evaluate(() => document.activeElement?.blur());
const select = (ids) => page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), ids);
const slotsOf = (p) => p.clips.filter((c) => c.slot).sort((a, b) => a.slot - b.slot);
const rgbAt = (fx, fy, size = 0.03) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map((v) => v / (d.length / 4));
}, { fx, fy, size });
const fmt = (c) => c.map((v) => v.toFixed(0)).join(',');
const hue = ([r, g, b]) => (b > r + 40 && b > g + 20 ? 'blue' : g > r + 40 && g > b + 40 ? 'green' : r > 150 && g > 150 && b < 110 ? 'yellow' : r > g + 60 && r > b + 30 ? 'red' : 'other');
const progress = () => page.locator('[data-testid="template-progress"]').innerText().catch(() => '');

// Solid colour pictures made in the page, handed to file pickers like real files.
await page.goto(URL);
const picture = async (name, color, w, h) => {
  const b64 = await page.evaluate(({ color, w, h }) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(w * 0.05, h * 0.05, w * 0.1, h * 0.1);
    return c.toDataURL('image/png').split(',')[1];
  }, { color, w, h });
  return { name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
};
const blue = await picture('blue.png', '#1e50dc', 1600, 900);
const green = await picture('green.png', '#1eaa3c', 900, 1600);
const red = await picture('red.png', '#d22828', 1280, 720);
const yellow = await picture('yellow.png', '#f0d21e', 1000, 1000);
const choose = async (click, files) => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), click()]);
  await fc.setFiles(files);
};

// ---- home ----
ok(await page.locator('.tpl-card[data-template]').count() === 6, 'the home screen shows six templates');
ok(await page.locator('text=Open a sample project').count() === 1 && await page.locator('h2:has-text("Your projects")').count() === 1 && await page.locator('h2:has-text("Templates")').count() === 1, 'templates sit between the start cards and your projects');
await page.screenshot({ path: out + 't1-home.png' });

// ---- a built-in template ----
await page.click('[aria-label="Use template: Weekend recap"]');
await idle();
await wait(800);
let p = await P();
let slots = slotsOf(p);
ok(p.template?.name === 'Weekend recap' && p.ratio === '16:9', 'the template opens as a new 16:9 project in template mode');
ok(slots.length === 5 && slots.every((c) => c.kind === 'image' && !c.slotFilled) && slots.map((c) => c.start.toFixed(1)).join() === '0.0,2.2,4.4,6.6,8.8', 'five numbered spots, in time order');
ok(p.clips.filter((c) => c.kind === 'text').length === 2 && p.clips.filter((c) => c.kind === 'audio').length === 1, 'it brings its titles and its music');
ok(slots.slice(0, 4).every((c) => c.transition?.id === 'push-left') && slots.every((c) => c.filter?.id === 'vivid'), 'it brings transitions and a filter');
ok(await page.locator('[data-testid="template-bar"] .tpl-slot').count() === 5 && (await progress()).includes('0 of 5'), 'the spots bar shows five empty spots');
ok(await page.locator('.media-grid .media-item, .media-grid [data-media-id]').count() === 0, 'stand-in pictures stay out of the media panel');
await seek(1.1);
const ph = await rgbAt(0.5, 0.3);
ok(hue(ph) !== 'blue' && ph[0] > 120, 'the preview shows the numbered stand-in (' + fmt(ph) + ')');
await page.screenshot({ path: out + 't2-template.png' });

// ---- fill from files ----
await choose(() => page.click('[data-testid="template-bar"] button:has-text("Fill from files")'), [blue, green, red]);
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.filter((c) => c.slotFilled).length === 3, null, { timeout: 30000 });
await wait(500);
p = await P();
slots = slotsOf(p);
ok(slots.slice(0, 3).every((c) => c.slotFilled) && !slots[3].slotFilled && (await progress()).includes('3 of 5'), 'three files go in the first three spots');
ok(slots[0].start === 0 && Math.abs(slots[0].duration - 2.2) < 1e-6 && slots[0].filter?.id === 'vivid' && slots[0].transition?.id === 'push-left', 'the spot keeps its timing, filter and transition');
await seek(1.1);
const c1 = await rgbAt(0.5, 0.6);
await seek(3.3);
const c2 = await rgbAt(0.5, 0.6);
await seek(5.5);
const c3 = await rgbAt(0.5, 0.6);
ok(hue(c1) === 'blue' && hue(c2) === 'green' && hue(c3) === 'red', `the preview shows the new pictures (${hue(c1)}, ${hue(c2)}, ${hue(c3)})`);

// ---- replace one spot ----
await page.click('.tpl-slot[aria-label^="Spot 4"]');
await wait(300);
p = await P();
ok((await page.evaluate(() => window.__clipora.editor.get().selection))[0] === slotsOf(p)[3].id, 'tapping a spot selects its clip');
await page.click('.tpl-slot[aria-label^="Spot 4"]');
await page.waitForSelector('.replace-dialog');
ok(await page.locator('.replace-dialog h3:has-text("Replace spot 4")').count() === 1 && await page.locator('.replace-grid .replace-item').count() === 3, 'tapping it again opens Replace with your three pictures');
await page.click('.replace-item[aria-label^="Use red"]');
await wait(400);
p = await P();
ok(await page.locator('.replace-dialog').count() === 0 && slotsOf(p)[3].slotFilled && (await progress()).includes('4 of 5'), 'picking one fills the spot and closes the dialog');

// The Replace tool in the inspector, with an upload.
await page.click('.tpl-slot[aria-label^="Spot 5"]');
await wait(300);
ok(await page.locator('.insp-body .frame-tool[aria-label="Replace"]').count() === 1, 'the Basic tab has a Replace tool');
await page.click('.insp-body .frame-tool[aria-label="Replace"]');
await page.waitForSelector('.replace-dialog');
await choose(() => page.click('.replace-dialog button:has-text("Upload a video or photo")'), [yellow]);
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.filter((c) => c.slotFilled).length === 5, null, { timeout: 30000 });
await wait(400);
ok((await progress()).includes('5 of 5') && await page.locator('.replace-dialog').count() === 0, 'an uploaded picture fills the last spot');
await seek(9.5);
ok(hue(await rgbAt(0.5, 0.6)) === 'yellow', 'the last spot shows the uploaded picture');
await blur();
await page.keyboard.press('Control+z');
await wait(300);
ok((await progress()).includes('4 of 5'), 'undo empties the spot again');
await page.keyboard.press('Control+Shift+z');
await wait(300);
ok((await progress()).includes('5 of 5'), 'redo fills it again');
await page.screenshot({ path: out + 't3-filled.png' });

if (doExport) {
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  const px = await page.evaluate(async (times) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
    const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
    const g = cv.getContext('2d');
    const res = [];
    for (const t of times) {
      v.currentTime = t;
      await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
      g.drawImage(v, 0, 0);
      const s = 12; const d = g.getImageData(cv.width / 2 - s / 2, cv.height * 0.6 - s / 2, s, s).data; const a = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) { a[0] += d[i]; a[1] += d[i + 1]; a[2] += d[i + 2]; }
      res.push(a.map((x) => x / (d.length / 4)));
    }
    return res;
  }, [1.1, 3.3, 9.5]);
  ok(px.map(hue).join() === 'blue,green,yellow', 'the export has the new pictures: ' + px.map(hue).join(', '));
  await page.click('.modal button[aria-label="Close"]');
}

// ---- save as template ----
await select([]);
await wait(200);
await page.click('.insp-body button:has-text("Save as template")');
await page.waitForSelector('#pr-title');
await page.fill('.modal input.input', 'My recap');
await page.click('.modal button:has-text("Save")');
await wait(800);
const saved = await page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('clipora');
  r.onsuccess = () => { const q = r.result.transaction('templates').objectStore('templates').getAll(); q.onsuccess = () => res(q.result.map((t) => ({ name: t.name, slots: t.project.clips.filter((c) => c.slot).length, tpl: t.project.template?.name }))); };
}));
ok(saved.length === 1 && saved[0].name === 'My recap' && saved[0].slots === 5 && saved[0].tpl === 'My recap', 'Save as template keeps it in this browser with five spots');

// ---- done ----
const firstId = (await P()).id;
await page.click('[data-testid="template-bar"] button:has-text("Done")');
await wait(500);
p = await P();
ok(!p.template && !p.clips.some((c) => c.slot) && await page.locator('[data-testid="template-bar"]').count() === 0, 'Done turns the project into an ordinary one');
await wait(300);
const phLeft = await page.evaluate((pid) => new Promise((res) => {
  const r = indexedDB.open('clipora');
  r.onsuccess = () => { const q = r.result.transaction('media').objectStore('media').getAll(); q.onsuccess = () => res(q.result.filter((m) => m.asset.placeholder && m.projects.includes(pid)).length); };
}), firstId);
ok(phLeft === 0, 'the unused stand-in pictures are removed (' + phLeft + ' left)');

// ---- a saved template ----
await page.click('[aria-label="Back to projects"]');
await page.waitForSelector('h2:has-text("Templates")');
await wait(400);
ok(await page.locator('[aria-label="Use template: My recap"]').count() === 1, 'the saved template shows on the home screen');
await page.click('[aria-label="Use template: My recap"]');
await idle();
await wait(800);
p = await P();
slots = slotsOf(p);
ok(p.id !== firstId && p.template?.name === 'My recap' && slots.length === 5 && slots.every((c) => !c.slotFilled), 'it starts a new project with five empty spots');
await seek(3.3);
ok(hue(await rgbAt(0.5, 0.6)) === 'green', 'its spots show the saved pictures until replaced');

// ---- a split screen template ----
await page.click('[aria-label="Back to projects"]');
await page.waitForSelector('h2:has-text("Templates")');
await page.click('[aria-label="Use template: Split screen trio"]');
await idle();
await wait(800);
p = await P();
slots = slotsOf(p);
const group = slots[0].layout?.group;
ok(slots.length === 4 && group && slots.slice(0, 3).every((c) => c.layout?.group === group && c.layout.id === 'cols3'), 'the trio template has a three column layout');
await choose(() => page.click('[data-testid="template-bar"] button:has-text("Fill from files")'), [green, blue, red]);
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.filter((c) => c.slotFilled).length === 3, null, { timeout: 30000 });
await wait(500);
p = await P();
slots = slotsOf(p);
const W = p.width, H = p.height, g = 0.02 * Math.min(W, H);
const cellR = ((W - g) / 3 - g) / (H - 2 * g);
const c0 = slots[0];
ok(c0.crop && Math.abs((c0.crop.w * 900) / (c0.crop.h * 1600) - cellR) < 0.01 && c0.layout.group === group, 'a tall picture is cropped again to fill its column');
await seek(2);
const cols = [await rgbAt(1 / 6, 0.5), await rgbAt(0.5, 0.5), await rgbAt(5 / 6, 0.5)].map(hue);
ok(cols.join() === 'green,blue,red', 'the columns show the new pictures: ' + cols.join(', '));
await page.screenshot({ path: out + 't4-trio.png' });

// ---- the vertical story keeps its shape ----
await page.click('[aria-label="Back to projects"]');
await page.waitForSelector('h2:has-text("Templates")');
await page.click('[aria-label="Use template: Vertical story"]');
await idle();
await wait(600);
p = await P();
ok(p.ratio === '9:16' && slotsOf(p).length === 4 && p.clips.some((c) => c.kind === 'sticker'), 'the vertical story is 9:16 with four spots and a sticker');

// ---- it all survives a reload ----
await page.reload();
await page.waitForSelector('h2:has-text("Your projects")');
await wait(600);
await page.locator('.project-card:has-text("Vertical story")').first().click();
await idle();
await wait(800);
ok(await page.locator('[data-testid="template-bar"] .tpl-slot').count() === 4, 'a template project reopens with its spots');
await seek(1);
const st = await rgbAt(0.5, 0.5);
ok(st[0] + st[1] + st[2] > 150, 'its stand-in pictures load again (' + fmt(st) + ')');

// ---- delete the saved template ----
await page.click('[aria-label="Back to projects"]');
await page.waitForSelector('h2:has-text("Templates")');
await page.click('[aria-label="Delete template My recap"]');
await page.click('.modal button:has-text("Delete")');
await wait(500);
ok(await page.locator('[aria-label="Use template: My recap"]').count() === 0 && await page.locator('.tpl-card[data-template]').count() === 6, 'deleting a saved template leaves the built-in ones');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
