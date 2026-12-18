// Step 65 check: the brand kit. Colours, fonts, logos and saved text styles, kept in this browser for every project.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(250); };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(500); };
// Every 6th pixel of the preview, as [r, g, b].
const grab = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const o = [];
  for (let y = 3; y < cv.height - 3; y += 6) for (let x = 3; x < cv.width - 3; x += 6) { const i = (y * cv.width + x) * 4; o.push([d[i], d[i + 1], d[i + 2]]); }
  return o;
});
const meanOf = (px) => px.reduce((s, p) => s + (p[0] + p[1] + p[2]) / 3, 0) / px.length;
const waitAdded = (name, n) => page.waitForFunction(({ name, n }) => window.__clipora.editor.get().project.clips.filter((c) => c.name === name).length >= n, { name, n }, { timeout: 120000 });




const B = () => page.evaluate(() => window.__clipora.brandState());
const kit = page.locator('[data-testid=brand-kit]');
const openKit = async () => {
  await page.locator('.asset-tab:has-text("Brand")').click();
  await kit.waitFor({ timeout: 15000 });
};
const sel = (ids) => page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), ids);
const clipsOf = async (kind) => (await P()).clips.filter((c) => c.kind === kind);
const byId = async (id) => (await P()).clips.find((c) => c.id === id);
// A picture made in the page: a red 400x200 logo with a white bar, as PNG bytes.
const logoBytes = await page.evaluate(async () => {
  const c = new OffscreenCanvas(400, 200);
  const x = c.getContext('2d');
  x.fillStyle = '#ff0000'; x.fillRect(0, 0, 400, 200);
  x.fillStyle = '#ffffff'; x.fillRect(40, 80, 320, 40);
  const b = await c.convertToBlob({ type: 'image/png' });
  return [...new Uint8Array(await b.arrayBuffer())];
}).catch(() => null);

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
await openKit();
ok((await page.locator('.asset-tab:has-text("Brand")').count()) === 1, 'the left panel has a Brand tab');
let b = await B();
ok(b.ready && b.kit.colors.length === 0 && b.logos.length === 0 && b.kit.styles.length === 0, 'the kit starts empty');
ok((await page.locator('.brand-dots').count()) === 0, 'colour pickers show no brand colours while the kit has none');

// ---------- colours ----------
await kit.locator('input[aria-label="Brand colour code"]').fill('#1E90FF');
await kit.locator('.brand-hex button:has-text("Add")').first().click();
await kit.locator('[data-testid=brand-color-input]').fill('#ff8800');
await wait(200);
await kit.locator('input[aria-label="Brand colour code"]').fill('1e90ff');
await kit.locator('.brand-hex button:has-text("Add")').first().click();
b = await B();
ok(JSON.stringify(b.kit.colors) === '["#1e90ff","#ff8800"]', `colours are added by code or picker, each once (${b.kit.colors})`);
ok((await kit.locator('input[aria-label="Brand colour code"]').inputValue()) === '', 'the code box empties after adding');

await sel([]);
await wait(150);
const colorsBefore = (await clipsOf('color')).length;
await kit.locator('button[aria-label="Add a #1e90ff color clip"]').click();
await wait(300);
const cc = await clipsOf('color');
ok(cc.length === colorsBefore + 1 && cc.some((c) => c.color === '#1e90ff'), 'with nothing selected, a colour adds a colour clip in it');
const newColor = cc.find((c) => c.color === '#1e90ff');
await kit.locator('button[aria-label="Use #ff8800 on the selection"]').click();
await wait(250);
ok((await byId(newColor.id)).color === '#ff8800', 'with a colour clip selected, a colour changes it');
await undo();
ok((await byId(newColor.id)).color === '#1e90ff', 'undo puts the clip colour back');
await undo();
ok(!(await byId(newColor.id)), 'and undo again takes the colour clip away');

// ---------- fonts ----------
await kit.locator('select[aria-label="Heading font"]').selectOption('Bebas Neue');
await kit.locator('select[aria-label="Body font"]').selectOption('Montserrat');
b = await B();
ok(b.kit.headingFont === 'Bebas Neue' && b.kit.bodyFont === 'Montserrat', 'the heading and body fonts are kept');
await sel([]);
await kit.locator('button:has-text("Add heading")').click();
await wait(300);
let texts = await clipsOf('text');
const head = texts.find((c) => c.text.content === 'Heading');
ok(head && head.text.font === 'Bebas Neue' && head.text.color === '#1e90ff' && head.text.bold && head.text.size === 130, 'Add heading adds a text in the heading font and the first brand colour');
await openKit();
await kit.locator('button:has-text("Add body text")').click();
await wait(300);
texts = await clipsOf('text');
const body = texts.find((c) => c.text.content === 'Body text');
ok(body && body.text.font === 'Montserrat' && body.text.size === 64, 'Add body text uses the body font');

// The font picker for text lists the brand's fonts first.
await sel([head.id]);
await page.evaluate(() => window.__clipora.editor.set({ inspectorTab: 'text' }));
await wait(400);
const groups = await page.locator('select[aria-label="Font"] optgroup').evaluateAll((g) => g.map((x) => [x.label, [...x.querySelectorAll('option')].map((o) => o.value)]));
ok(groups[0]?.[0] === 'Brand fonts' && groups[0][1].join() === 'Bebas Neue,Montserrat', `the text font picker starts with the brand fonts (${JSON.stringify(groups[0])})`);

// Brand colours beside the colour pickers.
const dots = page.locator('[aria-label="Brand colours for Color"] .brand-dot');
ok((await dots.count()) === 2, 'the text colour picker shows the two brand colours');
await page.locator('button[aria-label="Color: brand colour #ff8800"]').click();
await wait(250);
ok((await byId(head.id)).text.color === '#ff8800', 'a brand colour beside the picker colours the text');
await undo();
ok((await byId(head.id)).text.color === '#1e90ff', 'one undo step puts it back');
await openKit();
await sel([head.id]);
await wait(200);
await kit.locator('button[aria-label="Use #ff8800 on the selection"]').click();
await wait(250);
ok((await byId(head.id)).text.color === '#ff8800', 'with a text selected, a colour in the kit colours its letters');

// ---------- text styles ----------
// Give the heading a fuller look first: an outline and a box.
await page.evaluate((id) => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips.find((x) => x.id === id);
  Object.assign(c.text, { strokeWidth: 8, strokeColor: '#000000', background: '#ffffff', bgOpacity: 0.8, letterSpacing: 12 });
  ed.set({ project: p });
}, head.id);
await sel([head.id]);
await wait(200);
await kit.locator('input[aria-label="Style name"]').fill('Promo');
await kit.locator('button:has-text("Save style")').click();
await wait(300);
b = await B();
const st = b.kit.styles[0];
ok(b.kit.styles.length === 1 && st.name === 'Promo', 'Save style keeps the selected text look under its name');
ok(st.style.content === undefined && st.style.font === 'Bebas Neue' && st.style.strokeWidth === 8 && st.style.background === '#ffffff' && st.style.letterSpacing === 12, 'the saved style has the look but not the words');
await sel([body.id]);
await wait(200);
await kit.locator('button[aria-label="Use the style Promo"]').click();
await wait(300);
let bt = (await byId(body.id)).text;
ok(bt.content === 'Body text' && bt.font === 'Bebas Neue' && bt.strokeWidth === 8 && bt.color === '#ff8800' && bt.size === 130, 'the style goes on the selected text, which keeps its words');
await undo();
bt = (await byId(body.id)).text;
ok(bt.font === 'Montserrat' && bt.strokeWidth === 0, 'one undo step takes the style off');
await sel([]);
await openKit();
await kit.locator('button[aria-label="Use the style Promo"]').click();
await wait(300);
const promo = (await clipsOf('text')).find((c) => c.text.content === 'Promo');
ok(promo && promo.text.font === 'Bebas Neue' && promo.text.background === '#ffffff', 'with no text selected, the style adds a new text with it');
await page.screenshot({ path: out + 'brand-kit.png' });

// ---------- logos ----------
ok(!!logoBytes, 'a test logo picture is made');
await kit.locator('[data-testid=brand-logo-file]').setInputFiles({ name: 'acme-logo.png', mimeType: 'image/png', buffer: Buffer.from(logoBytes) });
await page.waitForFunction(() => window.__clipora.brandState().logos.length === 1, null, { timeout: 15000 });
b = await B();
ok(b.logos[0].name === 'acme-logo' && b.logos[0].width === 400 && b.logos[0].height === 200, 'a logo is added to the kit with its size');
await kit.locator('[data-testid=brand-logo-file]').setInputFiles({ name: 'acme-again.png', mimeType: 'image/png', buffer: Buffer.from(logoBytes) });
await wait(600);
ok((await B()).logos.length === 1, 'the same picture is kept once');
await kit.locator('[aria-label="Logo corner"] button:has-text("Bottom left")').click();
await kit.locator('input[aria-label="Logo size"]').fill('0.3');
await kit.locator('input[aria-label="Logo opacity"]').fill('0.9');
b = await B();
ok(b.kit.logoCorner === 'bottom-left' && Math.abs(b.kit.logoSize - 0.3) < 1e-6 && Math.abs(b.kit.logoOpacity - 0.9) < 1e-6, 'the logo corner, size and opacity are kept');
const tracksBefore = (await P()).tracks.length;
const mediaBefore = await page.evaluate(() => window.__clipora.mediaCount());
await kit.locator('button[aria-label="Put the logo acme-logo on the video"]').click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.some((c) => c.name === 'acme-logo'), null, { timeout: 20000 });
await wait(400);
let p = await P();
const logo = p.clips.find((c) => c.name === 'acme-logo');
const total = Math.max(...p.clips.filter((c) => c.id !== logo.id).map((c) => c.start + c.duration));
ok(p.tracks.length === tracksBefore + 1 && p.tracks[0].id === logo.trackId, 'the logo goes on a new track above everything');
ok(logo.start === 0 && Math.abs(logo.duration - total) < 0.01, `it runs for the whole video (${logo.duration.toFixed(2)} of ${total.toFixed(2)} s)`);
ok(logo.transform.x.value < 0 && logo.transform.y.value > 0 && Math.abs(logo.transform.opacity.value - 0.9) < 1e-6, 'it sits in the bottom left with the kit opacity');
const asset = await page.evaluate((id) => window.__clipora.mediaAsset(id), logo.mediaId);
ok(asset?.brandLogo === b.logos[0].id, "the project's copy of the logo knows which kit logo it is");
ok((await page.evaluate(() => window.__clipora.mediaCount())) === mediaBefore + 1, 'one picture is added to the project');

// The logo shows in the preview where it should: red in the bottom left, not in the top right.
await seek(1);
const spots = await page.evaluate(({ x, y, s }) => {
  const cv = document.querySelector('.player-frame canvas');
  const W = cv.width, H = cv.height;
  const p = window.__clipora.editor.get().project;
  const fw = Math.min(p.width, p.height * 2);
  const tw = (s * fw) / p.width * W;
  const cx = W / 2 + x * W, cy = H / 2 + y * H;
  const g = cv.getContext('2d');
  const at = (px, py) => [...g.getImageData(Math.round(px), Math.round(py), 1, 1).data].slice(0, 3);
  return { inLogo: at(cx - tw * 0.4, cy - tw * 0.2), bar: at(cx, cy), mirror: at(W - (cx - tw * 0.4), H - (cy - tw * 0.2)) };
}, { x: logo.transform.x.value, y: logo.transform.y.value, s: logo.transform.scale.value });
const red = (c) => c[0] > 180 && c[1] < 90 && c[2] < 90;
ok(red(spots.inLogo), `the preview shows the red logo in the bottom left (${spots.inLogo})`);
ok(spots.bar[0] > 190 && spots.bar[1] > 190 && spots.bar[2] > 190, `with its white bar (${spots.bar})`);
ok(!red(spots.mirror), `and nothing red in the opposite corner (${spots.mirror})`);

await kit.locator('[aria-label="Logo corner"] button:has-text("Top right")').click();
await kit.locator('button[aria-label="Put the logo acme-logo on the video"]').click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.filter((c) => c.name === 'acme-logo').length === 2, null, { timeout: 20000 });
p = await P();
const logo2 = p.clips.filter((c) => c.name === 'acme-logo').find((c) => c.id !== logo.id);
ok(logo2.mediaId === logo.mediaId && (await page.evaluate(() => window.__clipora.mediaCount())) === mediaBefore + 1, 'using the logo again reuses the same picture');
ok(logo2.transform.x.value > 0 && logo2.transform.y.value < 0, 'the second one goes top right');
await undo();
p = await P();
ok(p.clips.filter((c) => c.name === 'acme-logo').length === 1 && p.tracks.length === tracksBefore + 1, 'one undo step takes the second logo and its track away');

// ---------- kept for every project ----------
await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 300)); });
await page.reload();
await page.waitForSelector('text=Open a sample project', { timeout: 30000 });
await page.waitForFunction(() => window.__clipora.brandState().ready, null, { timeout: 15000 });
b = await B();
ok(b.kit.colors.join() === '#1e90ff,#ff8800' && b.kit.headingFont === 'Bebas Neue' && b.kit.styles[0]?.name === 'Promo' && b.logos.length === 1 && b.kit.logoCorner === 'top-right', 'after closing the page, the whole kit is still there');
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(500);
await openKit();
ok((await kit.locator('.brand-logo img').count()) === 1, 'a new project shows the kit, with the logo picture');
const loaded = await kit.locator('.brand-logo img').evaluate((img) => img.decode().then(() => img.naturalWidth));
ok(loaded === 400, 'the kept logo picture loads');
await kit.locator('button[aria-label="Put the logo acme-logo on the video"]').click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.some((c) => c.name === 'acme-logo'), null, { timeout: 20000 });
p = await P();
const lg = p.clips.find((c) => c.name === 'acme-logo');
ok(lg.start === 0 && Math.abs(lg.duration - 5) < 0.01, 'on an empty timeline the logo gets 5 s');

// ---------- removing ----------
await kit.locator('.brand-color').first().hover();
await kit.locator('button[aria-label="Remove #1e90ff from the kit"]').click();
await kit.locator('.brand-style').first().hover();
await kit.locator('button[aria-label="Remove the style Promo from the kit"]').click();
await kit.locator('.brand-logo').first().hover();
await kit.locator('button[aria-label="Remove the logo acme-logo from the kit"]').click();
await wait(400);
b = await B();
ok(b.kit.colors.join() === '#ff8800' && b.kit.styles.length === 0 && b.logos.length === 0, 'colours, styles and logos can be removed');
p = await P();
ok(p.clips.some((c) => c.name === 'acme-logo'), 'a logo already in a project stays there');
await page.reload();
await page.waitForFunction(() => window.__clipora.brandState().ready, null, { timeout: 15000 });
b = await B();
ok(b.kit.colors.join() === '#ff8800' && b.kit.styles.length === 0 && b.logos.length === 0, 'and they stay removed after closing the page');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
