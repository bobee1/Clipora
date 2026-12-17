// Step 41 check: your own fonts are added from .ttf, .otf and .woff files, used for text, kept after a reload, and removed.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const seek = async (t) => {
  await page.evaluate((t) => window.__clipora.seek(t), t);
  await wait(250);
  await page.waitForFunction(() => !window.__clipora.player.pending, null, { timeout: 5000 }).catch(() => {});
  await wait(150);
};
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const select = async (id, tab = 'video') => {
  await page.evaluate(({ id, tab }) => window.__clipora.editor.set({ selection: [id], inspectorTab: tab }), { id, tab });
  await wait(250);
};
const importFile = async (name, mimeType, buffer) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name, mimeType, buffer });
  const stem = name.replace(/\.[^.]+$/, '');
  const add = page.locator(`button[aria-label="Add ${stem} to the timeline"]`);
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await wait(500);
  return add;
};
const newProject = async (first) => {
  if (!first) {
    await page.click('button[aria-label="Back to projects"]');
    await page.waitForSelector('.ratio-pick', { timeout: 20000 });
  }
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length === 0, null, { timeout: 20000 });
  await wait(400);
};
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
const SYS = '/usr/share/fonts/truetype/crosextra/';
const read = (p) => fs.readFileSync(p);
const addFont = async (name, buffer, mimeType = 'font/ttf') => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid=font-add]')]);
  await fc.setFiles({ name, mimeType, buffer });
  await wait(900);
};
const mine = () => page.evaluate(() => window.__clipora.fonts.get().fonts.map((f) => `${f.family}|${f.style}|${f.weight}`));
/** The width of a test line drawn in a font, to tell fonts apart. */
const widthIn = (font) => page.evaluate((font) => { const c = document.createElement('canvas').getContext('2d'); c.font = font; return c.measureText('Hamburgefonstiv 0123').width; }, font);

await page.goto(URL);
await page.waitForSelector('.ratio-pick, .project-card', { timeout: 20000 });
await newProject(true);
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-content .btn.primary:has-text("Add text")');
await wait(400);
let txt = (await P()).clips.find((c) => c.kind === 'text');
await select(txt.id, 'text');
ok(await page.locator('[data-testid=font-field] [data-testid=font-add]').count() === 1, 'the text tab has Add font beside the font list');
ok(await page.locator('[data-testid=font-field] optgroup[label="Your fonts"]').count() === 0, 'with no fonts added there is no Your fonts group');
const font0 = txt.text.font;

await addFont('Carlito-Regular.ttf', read(SYS + 'Carlito-Regular.ttf'));
txt = await clip(txt.id);
ok(txt.text.font === 'Carlito', `a .ttf adds its family under the name inside the file, and the text uses it ("${txt.text.font}")`);
ok((await toast()).includes('Added the font Carlito'), `it says so ("${await toast()}")`);
ok(await page.locator('optgroup[label="Your fonts"] option[value="Carlito"]').count() === 1, 'the font list shows it under Your fonts');
ok(await page.evaluate(() => document.fonts.check('20px "Carlito"')), 'the page can draw with it');
const wC = await widthIn('400 40px "Carlito", monospace'), wFallback = await widthIn('400 40px "NoSuchFont", monospace');
ok(Math.abs(wC - wFallback) > 2, `text drawn in it differs from a fallback (${wC.toFixed(0)} and ${wFallback.toFixed(0)} px)`);
await page.keyboard.press('Control+z');
await wait(300);
ok((await clip(txt.id)).text.font === font0, 'undo puts the text back in its old font');
await page.keyboard.press('Control+Shift+z');
await wait(300);
ok((await clip(txt.id)).text.font === 'Carlito', 'redo brings the new font back');

await addFont('Carlito-Bold.ttf', read(SYS + 'Carlito-Bold.ttf'));
const list = await mine();
ok(list.includes('Carlito|Bold|700') && list.length === 2, `a bold file joins the same family as its bold style (${list.join(', ')})`);
ok(await page.locator('optgroup[label="Your fonts"] option').count() === 1, 'the family shows once in the list');
const wB = await widthIn('700 40px "Carlito", monospace');
ok(Math.abs(wB - wC) > 1, `Bold text uses the bold file (${wC.toFixed(0)} to ${wB.toFixed(0)} px)`);

await addFont('Carlito-Regular.ttf', read(SYS + 'Carlito-Regular.ttf'));
ok((await mine()).length === 2, 'adding the same file again keeps it once');

const woff = read('node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff');
await addFont('jetbrains-mono-latin-400-normal.woff', woff, 'font/woff');
txt = await clip(txt.id);
ok(txt.text.font === 'JetBrains Mono 2', `a .woff file's own name is read, and a name Clipora already uses gets a number ("${txt.text.font}")`);
const woff2 = read('node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2');
await addFont('Mono Sample.woff2', woff2, 'font/woff2');
txt = await clip(txt.id);
ok(txt.text.font === 'Mono Sample', `a .woff2 file is named from its file name ("${txt.text.font}")`);

await addFont('notes.ttf', Buffer.from('this is not a font at all, just some words'));
ok((await toast()).includes("isn't a font file"), `a file that isn't a font is refused with a note ("${await toast()}")`);
ok((await mine()).length === 4, 'and nothing is added');

// Back to Carlito, then reload: the fonts are kept and the text still draws in it.
await page.selectOption('[data-testid=font-field] select', 'Carlito');
await wait(300);
const pid = (await P()).id;
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => window.__clipora.fonts.get().ready, null, { timeout: 20000 });
await wait(800);
ok((await mine()).length === 4, 'after a reload your fonts are still there');
ok(await page.evaluate(() => document.fonts.check('20px "Carlito"')) && (await clip(txt.id)).text.font === 'Carlito', 'and the text still uses Carlito');
await select(txt.id, 'text');
await page.screenshot({ path: out + 'f1-fonts.png', clip: await page.locator('.inspector').boundingBox() });

// Remove: the text keeps the name, says the font isn't here, and draws in Inter.
await page.click('.my-fonts summary');
await page.click('button[aria-label="Remove the font Carlito"]');
await wait(600);
ok(!(await mine()).some((f) => f.startsWith('Carlito|')), 'Remove takes both Carlito files away');
ok((await toast()).includes('Inter'), `it says the text now shows in Inter ("${await toast()}")`);
ok(await page.locator('[data-testid=font-field] option:has-text("not on this device")').count() === 1, 'the font list says the text\'s font is missing');
ok(!(await page.evaluate(() => document.fonts.check('20px "Carlito"') && [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Carlito'))), 'the page no longer has it');
await page.waitForTimeout(1200);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.waitForFunction(() => window.__clipora.fonts.get().ready, null, { timeout: 20000 });
ok((await mine()).length === 2, 'it stays removed after a reload');
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
