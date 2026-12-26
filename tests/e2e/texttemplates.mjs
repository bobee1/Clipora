// Step 25 check: animated text templates.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const E = () => page.evaluate(() => { const s = window.__clipora.editor.get(); return { selection: s.selection, tab: s.inspectorTab }; });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(400); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const undo = async () => { await page.keyboard.press('Control+z'); await page.waitForTimeout(200); };
/** Counts pixels near a colour inside a box of the preview, given in fractions of the frame. */
const count = (box, rgb, tol = 60) => page.evaluate(({ box, rgb, tol }) => {
  const cv = document.querySelector('.player-frame canvas');
  const x = Math.floor(cv.width * box[0]), y = Math.floor(cv.height * box[1]);
  const w = Math.floor(cv.width * (box[2] - box[0])), h = Math.floor(cv.height * (box[3] - box[1]));
  const d = cv.getContext('2d').getImageData(x, y, w, h).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - rgb[0]) + Math.abs(d[i + 1] - rgb[1]) + Math.abs(d[i + 2] - rgb[2]) < tol) n++;
  return n / (d.length / 4);
}, { box, rgb, tol });
const WHITE = [255, 255, 255], PINK = [255, 79, 115], GREEN = [34, 197, 94];

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const nClips = p.clips.length;

// the Text panel's sections
await page.click('.asset-tab:has-text("Text")');
const sections = await page.locator('nav[aria-label="Text sections"] button').allTextContents();
ok(sections.join('|') === 'Add text|Templates|Captions|Transcript', `the Text panel has its four sections (${sections.join(', ')})`);
ok(await page.locator('.text-preset').count() > 0, 'it opens on Add text with the text styles');
await page.click('nav[aria-label="Text sections"] button:has-text("Templates")');
await page.waitForSelector('[data-testid="text-templates"] .tt-tile');
await page.waitForTimeout(600);
const all = await page.locator('.tt-tile').evaluateAll(b => b.map(x => x.dataset.template));
ok(all.length === 17, `17 templates under All (${all.length})`);
const chips = await page.locator('[aria-label="Template groups"] .chip').allTextContents();
ok(chips.join('|') === 'All|Titles|Lower thirds|Social|Labels|Quotes|Endings', `seven groups (${chips.join(', ')})`);
const inked = await page.evaluate(() => [...document.querySelectorAll('.tt-tile canvas')].map(c => {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return n / (d.length / 4);
}));
ok(inked.every(v => v > 0.01), `every tile draws its template (least ${(Math.min(...inked) * 100).toFixed(1)}% inked)`);
const tileW = await page.locator('.tt-tile').first().evaluate(b => b.getBoundingClientRect().width);
const cvW = await page.locator('.tt-tile canvas').first().evaluate(c => c.getBoundingClientRect().width);
ok(Math.abs(tileW - cvW) < 4, `tile previews fill their tile (${cvW.toFixed(0)} of ${tileW.toFixed(0)} px)`);
await page.click('[aria-label="Template groups"] .chip:has-text("Lower thirds")');
const lower = await page.locator('.tt-tile').evaluateAll(b => b.map(x => x.dataset.template));
ok(lower.join(',') === 'chapter,nametag,underline,pill' || (lower.includes('nametag') && lower.includes('underline') && lower.length >= 3 && !lower.includes('rise')), `the Lower thirds group (${lower.join(', ')})`);
const search = page.locator('input[aria-label="Search text templates"]');
await search.fill('subscribe');
await page.waitForTimeout(150);
const found = await page.locator('.tt-tile').evaluateAll(b => b.map(x => x.dataset.template));
ok(found.length >= 1 && found.includes('follow'), `search looks in tags too (${found.join(', ')} for subscribe)`);
await search.fill('zzqx');
await page.waitForTimeout(150);
ok(await page.locator('p.muted:has-text("No templates match")').count() === 1, 'a search with no match says so');
await search.press('Escape');
await page.click('[aria-label="Template groups"] .chip:has-text("All")');

// a tile plays while the pointer is on it
const sig = () => page.locator('.tt-tile[data-template="typewriter"] canvas').evaluate(c => {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return n;
});
// The resting frame once its fonts are in
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
const still = await sig();
await page.hover('.tt-tile[data-template="typewriter"]');
const seen = new Set();
for (let i = 0; i < 8; i++) { seen.add(await sig()); await page.waitForTimeout(220); }
ok(seen.size >= 3, `hovering a tile plays it (${seen.size} different frames)`);
await page.mouse.move(5, 880);
await page.waitForTimeout(500);
ok(await sig() === still, 'and it rests again when the pointer leaves');

// add one
const T = 2;
await seek(T);
await page.click('.tt-tile[data-template="nametag"]');
await page.waitForTimeout(400);
p = await P();
const tag = p.clips.find(c => c.textTemplate?.id === 'nametag');
ok(p.clips.length === nClips + 1 && !!tag, 'clicking a tile adds the template');
ok(tag && tag.kind === 'text' && Math.abs(tag.start - T) < 0.05 && Math.abs(tag.duration - 5) < 0.01, `at the playhead, at its own length (${tag?.start.toFixed(2)} s, ${tag?.duration} s)`);
ok(tag && p.tracks.find(t => t.id === tag.trackId)?.kind === 'overlay', 'on an overlay track');
ok(tag && tag.transform.x.value === -0.2 && tag.transform.y.value === 0.3, 'a lower third starts in the lower left');
ok(tag && tag.textTemplate.texts.join('|') === 'Alex Rivera|Creative director' && tag.text.content === 'Alex Rivera\nCreative director', 'with its own words');
let ed = await E();
ok(ed.selection[0] === tag?.id && ed.tab === 'template', 'it is selected with its Template tab open');
const tabs = await page.locator('.insp-tab').allTextContents();
ok(tabs.join('|') === 'Template|Animation|Text to speech|Basic', `a template's tabs (${tabs.join(', ')})`);
ok(await page.locator('.insp-body textarea[aria-label="Name"]').inputValue() === 'Alex Rivera' && await page.locator('.insp-body textarea[aria-label="Role"]').inputValue() === 'Creative director', 'one field for each of its words');

// the box on the canvas fits the template
const bx = await page.locator('.cv-box').boundingBox();
ok(bx && Math.abs(bx.width / bx.height - 780 / 200) < 0.25, `the canvas box has the template's shape (${bx && (bx.width / bx.height).toFixed(2)})`);
const fb = await page.locator('.player-frame canvas').boundingBox();
const box = [(bx.x - fb.x) / fb.width, (bx.y - fb.y) / fb.height, (bx.x + bx.width - fb.x) / fb.width, (bx.y + bx.height - fb.y) / fb.height].map(v => Math.min(1, Math.max(0, v)));

// it animates on the preview
await seek(T + 0.02);
const w0 = await count(box, WHITE, 40), k0 = await count(box, PINK);
await seek(T + 2);
const w1 = await count(box, WHITE, 40), k1 = await count(box, PINK);
await page.screenshot({ path: out + 'tt1-added.png' });
await seek(T + 4.98);
const w2 = await count(box, WHITE, 40);
ok(w1 > 0.1 && k1 > 0.02, `in full view the name box and the pink role bar show (white ${(w1 * 100).toFixed(0)}%, pink ${(k1 * 100).toFixed(0)}%)`);
ok(w0 < w1 * 0.4 && k0 < k1 * 0.4, `it opens from nothing (white ${(w0 * 100).toFixed(1)}%, pink ${(k0 * 100).toFixed(1)}%)`);
ok(w2 < w1 * 0.6, `and leaves before its end (white ${(w2 * 100).toFixed(1)}%)`);
await seek(T + 2);

// words
const name = page.locator('.insp-body textarea[aria-label="Name"]');
await name.fill('Priya Shah');
await name.press('Enter');
await page.waitForTimeout(250);
let c = await clip(tag.id);
ok(c.textTemplate.texts[0] === 'Priya Shah' && c.text.content === 'Priya Shah\nCreative director', 'Enter keeps a new name');
const role = page.locator('.insp-body textarea[aria-label="Role"]');
await role.fill('Producer');
await page.click('.insp-body h4 >> nth=0');
await page.waitForTimeout(250);
c = await clip(tag.id);
ok(c.textTemplate.texts[1] === 'Producer', 'leaving a field keeps its words too');
await undo();
c = await clip(tag.id);
ok(c.textTemplate.texts.join('|') === 'Priya Shah|Creative director', 'undo takes back one change of words');
ok(await role.inputValue() === 'Creative director', 'and the field shows it');
const preview = await page.locator('.tt-preview canvas').evaluate(cv => cv.getBoundingClientRect().width);
const previewBox = await page.locator('.tt-preview').evaluate(el => el.clientWidth);
ok(Math.abs(preview - previewBox) < 4, `the inspector preview fills its panel (${preview.toFixed(0)} of ${previewBox} px)`);

// colours and font
await page.locator('.insp-body input[type="color"][aria-label="Accent"]').fill('#22c55e');
await page.waitForTimeout(400);
c = await clip(tag.id);
ok(c.textTemplate.accent === '#22c55e', 'the accent colour changes');
const g1 = await count(box, GREEN), k2 = await count(box, PINK);
ok(g1 > 0.02 && k2 < 0.005, `the preview draws the new accent (green ${(g1 * 100).toFixed(1)}%, pink ${(k2 * 100).toFixed(2)}%)`);
await undo();
ok((await clip(tag.id)).textTemplate.accent === '#ff4f73', 'undo puts the accent back');
await page.locator('.insp-body select[aria-label="Template font"]').selectOption('Playfair Display');
await page.waitForTimeout(200);
ok((await clip(tag.id)).text.font === 'Playfair Display', 'the font changes');
await page.locator('.insp-body input[type="color"][aria-label="Text colour"]').fill('#ffcc00');
await page.waitForTimeout(200);
ok((await clip(tag.id)).text.color === '#ffcc00', 'the text colour changes');
await undo(); await undo();
c = await clip(tag.id);
ok(c.text.font === 'Montserrat' && c.text.color !== '#ffcc00', 'undo puts font and colour back');

// swap
await page.locator('.insp-body select[aria-label="Change template"]').selectOption('underline');
await page.waitForTimeout(250);
c = await clip(tag.id);
ok(c.textTemplate.id === 'underline' && c.name === 'Underline', 'a template can be swapped for another');
ok(c.textTemplate.texts[0] === 'Priya Shah' && c.textTemplate.texts[1] === 'Host', `changed words carry over, untouched ones take the new template's (${c.textTemplate.texts.join(' | ')})`);
ok(Math.abs(c.start - T) < 0.05 && c.duration === 5 && c.transform.x.value === -0.2, 'timing and place stay');
const bx2 = await page.locator('.cv-box').boundingBox();
ok(Math.abs(bx2.width / bx2.height - 720 / 180) < 0.25, `the canvas box takes the new shape (${(bx2.width / bx2.height).toFixed(2)})`);
await undo();
c = await clip(tag.id);
ok(c.textTemplate.id === 'nametag' && c.name === 'Name tag', 'undo swaps it back');

// move it on the canvas like any clip
const cb = await page.locator('.cv-box').boundingBox();
await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
await page.mouse.down();
await page.mouse.move(cb.x + cb.width / 2 + fb.width * 0.2, cb.y + cb.height / 2 - fb.height * 0.1, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(200);
c = await clip(tag.id);
ok(Math.abs(c.transform.x.value - 0) < 0.03 && Math.abs(c.transform.y.value - 0.2) < 0.03, `dragging on the canvas moves it (${c.transform.x.value.toFixed(2)}, ${c.transform.y.value.toFixed(2)})`);
await undo();

// double-click opens its words
await page.click('.insp-tab:has-text("Animation")');
const cb2 = await page.locator('.cv-box').boundingBox();
await page.mouse.dblclick(cb2.x + cb2.width / 2, cb2.y + cb2.height / 2);
await page.waitForTimeout(250);
ed = await E();
const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
ok(ed.tab === 'template' && focused === 'Name', `double-clicking it opens its words (${ed.tab}, ${focused})`);
await page.keyboard.press('Escape');

// in and out animations from the Animation tab still apply on top
await page.click('.insp-tab:has-text("Animation")');
ok(await page.locator('.insp-body').locator('text=In').count() > 0, 'the Animation tab works for templates');

// drag a tile onto the timeline, on the template's own track after it
await page.click('.asset-tab:has-text("Text")');
await page.waitForSelector('.tt-tile');
const clipEl = page.locator(`[data-clip="${tag.id}"]`);
const tb = await clipEl.boundingBox();
const sb = await page.locator('.tl-scroll').boundingBox();
const px = tb.width / tag.duration;
await page.locator('.tt-tile[data-template="quote"]').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: tb.x - sb.x + tb.width + 1.5 * px, y: tb.y - sb.y + tb.height / 2 } });
await page.waitForTimeout(300);
p = await P();
const q = p.clips.find(x => x.textTemplate?.id === 'quote');
ok(q && q.trackId === tag.trackId && q.start > tag.start + tag.duration + 0.5, `dragging a tile onto the track drops it there (${q ? q.start.toFixed(2) : 'none'} s)`);
await undo();

// a template splits like any clip
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), tag.id);
await seek(T + 2.5);
await page.keyboard.press('Control+b');
await page.waitForTimeout(200);
p = await P();
ok(p.clips.filter(x => x.textTemplate?.id === 'nametag').length === 2, 'a template splits like any clip');
await undo();

// the sheet, for checking by eye
const sheet = await page.evaluate(() => window.__clipora.templateSheet(2));
fs.writeFileSync(out + 'tt2-sheet.png', Buffer.from(sheet.split(',')[1], 'base64'));

// captions still have their place
await page.click('.asset-tab:has-text("Text")');
await page.click('nav[aria-label="Text sections"] button:has-text("Captions")');
ok(await page.locator('.captions-asset').count() === 1, 'the Captions section opens');
await page.click('.asset-tab:has-text("Media")');
await page.click('.asset-tab:has-text("Text")');
ok(await page.locator('nav[aria-label="Text sections"] button.on').textContent() === 'Captions', 'the Text panel remembers its section');
await page.click('nav[aria-label="Text sections"] button:has-text("Templates")');
await seek(T + 2);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), tag.id);
await page.waitForTimeout(300);
await page.screenshot({ path: out + 'tt3-panel.png' });

if (doExport) {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - t0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const ex = await page.evaluate(async ({ t, box }) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    window.__exportFrame = c.toDataURL('image/png');
    const x = Math.floor(c.width * box[0]), y = Math.floor(c.height * box[1]);
    const d = g.getImageData(x, y, Math.floor(c.width * (box[2] - box[0])), Math.floor(c.height * (box[3] - box[1]))).data;
    let w = 0, k = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) w++;
      if (Math.abs(d[i] - 255) + Math.abs(d[i + 1] - 79) + Math.abs(d[i + 2] - 115) < 70) k++;
    }
    return [w / (d.length / 4), k / (d.length / 4)];
  }, { t: T + 2, box });
  fs.writeFileSync(out + 'tt4-export-frame.png', Buffer.from((await page.evaluate(() => window.__exportFrame)).split(',')[1], 'base64'));
  ok(ex[0] > 0.08 && ex[1] > 0.015, `the export carries the template (white ${(ex[0] * 100).toFixed(0)}%, pink ${(ex[1] * 100).toFixed(1)}%)`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
