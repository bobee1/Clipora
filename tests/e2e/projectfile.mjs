// Step 59 check: save a project as one .clipora file and open it in another browser (a fresh profile), exactly as it was.
import { createRequire } from 'module';
import fs from 'fs';
import { execFileSync } from 'child_process';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
  return { ctx, page };
}
const P = (page) => page.evaluate(() => window.__clipora.editor.get().project);
const idle = (page) => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const toast = (page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const pixels = (page, t) => page.evaluate((t) => window.__clipora.stillPixels(t, [[0.5, 0.5], [0.2, 0.3], [0.8, 0.7], [0.5, 0.85]]), t);
const level = (page) =>
  page.evaluate(async () => {
    const b = await window.__clipora.mix(0, 4);
    if (!b) return 0;
    const d = b.getChannelData(0);
    let s = 0;
    for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    return Math.sqrt(s / d.length);
  });

// ---------- make a project in the first browser ----------
const A = await fresh();
let page = A.page;
await page.goto(URL);
await page.click('text=Open a sample project');
await idle(page);
await page.waitForTimeout(800);
// Give it things a project file has to carry: a new name, a custom font on a text, an equalizer.
const nameBox = page.locator('input[aria-label="Project name"]');
await nameBox.fill('Beach trip: day 1');
await nameBox.press('Enter');
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-content .btn.primary:has-text("Add text")');
await page.waitForTimeout(400);
let p = await P(page);
const txt = p.clips.filter((c) => c.kind === 'text').at(-1);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'text' }), txt.id);
await page.waitForTimeout(300);
const [ffc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid=font-add]')]);
await ffc.setFiles({ name: 'Carlito-Bold.ttf', mimeType: 'font/ttf', buffer: fs.readFileSync((process.env.FONT_DIR || '/usr/share/fonts/truetype/crosextra/') + 'Carlito-Bold.ttf') });
await page.waitForTimeout(900);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const pr = structuredClone(ed.get().project);
  const a = pr.clips.find((c) => c.kind === 'audio' || c.kind === 'video');
  a.eq = { gains: [6, 4, 2, 0, 0, 0, 0, 0, 0, 0], preset: 'bass-boost' };
  ed.set({ project: pr });
});
await page.waitForTimeout(1500);
p = await P(page);
ok(p.clips.some((c) => c.text?.font === 'Carlito'), 'the new text uses an added font (Carlito)');
const firstId = p.id;
const before = { clips: p.clips.length, pix: await pixels(page, 1.2), pix2: await pixels(page, txt.start + 0.5), level: await level(page) };

const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button[aria-label="Save project file"]')]);
const file = out + dl.suggestedFilename();
await dl.saveAs(file);
await idle(page);
ok(dl.suggestedFilename() === 'Beach trip- day 1.clipora', `the file is named after the project (${dl.suggestedFilename()})`);
ok(/Saved Beach trip- day 1\.clipora \(\d/.test(await toast(page)), `it says it saved and how big (${await toast(page)})`);
const listing = JSON.parse(
  execFileSync('python3', ['-I', '-c', `
import zipfile, json, sys
z = zipfile.ZipFile(sys.argv[1])
bad = z.testzip()
m = json.loads(z.read('clipora.json'))
print(json.dumps({'bad': bad, 'names': z.namelist(), 'format': m['format'], 'version': m['version'], 'media': len(m['media']), 'fonts': [f['family'] for f in m['fonts']], 'name': m['project']['name'], 'thumb': m.get('thumb', '')[:22]}))
`, file]).toString(),
);
ok(listing.bad === null, 'standard ZIP tools read the file with no errors');
ok(listing.format === 'clipora-project' && listing.version === 1 && listing.name === 'Beach trip: day 1', 'clipora.json holds the project');
ok(listing.media >= 4 && listing.names.filter((n) => n.startsWith('media/')).length === listing.media, `every media file is inside (${listing.media})`);
ok(listing.fonts.join() === 'Carlito' && listing.names.some((n) => n.startsWith('fonts/')), 'the font the text uses is inside');
ok(listing.thumb.startsWith('data:image/'), 'with its home-screen picture');
await A.ctx.close();

// ---------- open it in a fresh browser ----------
const B = await fresh();
page = B.page;
await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 20000 });
ok((await page.locator('.side-card:has-text("Open a project file")').count()) === 1, 'the home screen offers Open a project file');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.side-card:has-text("Open a project file")')]);
await fc.setFiles(file);
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 60000 });
await idle(page);
await page.waitForTimeout(1500);
p = await P(page);
ok(p.name === 'Beach trip: day 1' && p.clips.length === before.clips, `it opens with the same name and clips (${p.clips.length})`);
// Where the browser can't keep files (WebKit's test browser, Safari's private windows) it says to save first instead
const said = await toast(page);
ok(said.includes('Opened Beach trip: day 1 from the project file') || said.includes('Opened Beach trip: day 1. This browser couldn'), 'and says so (' + said + ')');
ok(p.clips.some((c) => c.eq?.preset === 'bass-boost'), 'the equalizer setting came along');
const fonts = await page.evaluate(() => window.__clipora.fonts.get().fonts.map((f) => f.family));
ok(fonts.includes('Carlito'), 'the font is added to this browser');
await page.evaluate(() => document.fonts.ready);
const after = { pix: await pixels(page, 1.2), pix2: await pixels(page, txt.start + 0.5), level: await level(page) };
const diff = (a, b) => Math.max(...a.flatMap((c, i) => c.map((v, k) => Math.abs(v - b[i][k]))));
ok(diff(before.pix, after.pix) <= 3, `a video frame looks the same (largest difference ${diff(before.pix, after.pix)})`);
ok(diff(before.pix2, after.pix2) <= 3, `the text in its font looks the same (largest difference ${diff(before.pix2, after.pix2)})`);
ok(Math.abs(after.level - before.level) < 1e-4 && after.level > 0.001, `the sound mixes the same (${before.level.toFixed(5)} and ${after.level.toFixed(5)})`);
ok(p.id !== firstId, 'it gets its own new project id');

// back home: it is listed, and its menu saves a file too
await page.click('button[aria-label="Back to projects"]');
await page.waitForSelector('.project-card', { timeout: 20000 });
ok((await page.locator('.project-card').count()) === 1, 'it is listed on the home screen');
await page.locator('.project-card button[aria-label="Project options"]').first().click();
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('.menu button:has-text("Save project file")')]);
const file2 = out + 'again.clipora';
await dl2.saveAs(file2);
ok(fs.statSync(file2).size > 100000, `the home menu saves a project file too (${fs.statSync(file2).size} bytes)`);

// ---------- bad files ----------
const bytes = fs.readFileSync(file);
const mid = Math.floor(bytes.length / 2); // inside a media file
const damaged = Buffer.from(bytes);
damaged[mid] ^= 0xff;
let [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.side-card:has-text("Open a project file")')]);
await fc2.setFiles({ name: 'damaged.clipora', mimeType: 'application/zip', buffer: damaged });
await page.waitForTimeout(1500);
await idle(page);
ok(/media\/[^ ]+ in this file is damaged/.test(await toast(page)) && (await page.evaluate(() => window.__clipora.app.get().screen)) === 'home', `a damaged file is refused (${(await toast(page)).slice(0, 120)})`);
[fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.side-card:has-text("Open a project file")')]);
await fc2.setFiles({ name: 'notes.clipora', mimeType: 'text/plain', buffer: Buffer.from('just some text') });
await page.waitForTimeout(800);
ok(/not a project file|isn’t a Clipora project file/.test(await toast(page)), 'a file that is not a project is refused plainly');
ok((await page.locator('.project-card').count()) === 1, 'neither left a project behind');
await page.screenshot({ path: out + 'home-open-file.png' });

ok(errs.length === 0, 'no errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
