// Step 99 check: terms of use, privacy and licences pages (drafts for AJ's review), linked from the projects screen,
// Settings and the Text to speech tab; the terms carry the voice model's use restrictions word for word.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const here = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));

// ---- the pages themselves ----
// Fetched by the browser, which reaches the site the way a visitor does (Node's own fetch may not, behind a proxy).
await page.goto(URL);
const text = (p) => page.evaluate(async (u) => { const r = await fetch(u, { cache: 'no-store' }); return { status: r.status, body: await r.text() }; }, new globalThis.URL(p, URL).href);
const terms = await text('legal/terms.html');
const privacy = await text('legal/privacy.html');
const lic = await text('legal/licences.html');
ok(terms.status === 200 && privacy.status === 200 && lic.status === 200 && (await text('legal/legal.css')).status === 200, 'the terms, privacy and licences pages and their style are served');
for (const [n, p] of [['terms', terms], ['privacy', privacy]]) ok(/data-draft/.test(p.body) && /Draft for review/.test(p.body), `the ${n} page says it is a draft for review`);
const items = (terms.body.match(/<ol class="restrictions"[\s\S]*?<\/ol>/) || [''])[0].match(/<li>/g) || [];
ok(items.length === 13, `the terms list all 13 of the voice model's use restrictions (a to m): ${items.length}`);
ok(/without expressly and intelligibly disclaiming that the information and\/or content is machine generated/.test(terms.body), 'they include the machine-generated disclosure rule word for word');
ok(/impersonate or attempt to impersonate \(e\.g\. deepfakes\) others without their consent/.test(terms.body), 'and the rule against impersonating people');
ok(/id="voices"/.test(terms.body) && /OpenRAIL-M/.test(terms.body) && /huggingface\.co\/Supertone\/supertonic\/blob\/main\/LICENSE/.test(terms.body), 'the voice section names the licence and links its full text');
ok(/Your videos, photos, sounds and projects stay on your device/.test(privacy.body) && /no cookies/.test(privacy.body) && /Hugging Face/.test(privacy.body), 'the privacy page says media stays on the device, no cookies, and what Hugging Face sees');
const notice = fs.readFileSync(path.join(here, '..', '..', 'NOTICE.md'), 'utf8');
const heads = [...notice.matchAll(/^## (.+)$/gm)].map((m) => m[1].replace(/&/g, '&amp;'));
ok(heads.length >= 13 && heads.every((h) => lic.body.includes(`<h2>${h}</h2>`)), `the licences page carries every notice in NOTICE.md (${heads.length})`);
ok(/Mozilla Public License 2\.0/.test(lic.body) && /github\.com\/Vanilagy\/mediabunny/.test(lic.body), 'it gives Mediabunny\'s licence and where its source is');
ok(/lame\.sourceforge\.io/.test(lic.body) && /Library General Public License/.test(lic.body) && /sourceforge\.net\/projects\/lame/.test(lic.body), 'it credits LAME with a link, its licence and where its source is');
ok(/<pre class="licence">Copyright \(C\) 2000-2009  Josh Coalson[\s\S]*Xiph\.Org Foundation[\s\S]*NEGLIGENCE OR OTHERWISE/.test(lic.body), 'it carries libFLAC\'s full BSD licence text');
ok(/SIL Open Font License/.test(lic.body), 'and the fonts\' licence');

// ---- projects screen ----
await page.goto(URL);
const foot = page.locator('[data-testid="home-legal"]');
ok((await foot.count()) === 1 && /Your media stays on this device/.test(await foot.textContent()), 'the projects screen has a footer saying media stays on this device');
const build = await page.evaluate(() => window.__clipora.build);
ok((await foot.textContent()).includes(`Build ${build}`), 'with the build');
for (const [label, href] of [['Terms of use', 'legal/terms.html'], ['Privacy', 'legal/privacy.html'], ['Licences', 'legal/licences.html']]) {
  const a = foot.getByRole('link', { name: label });
  ok((await a.getAttribute('href')) === href && (await a.getAttribute('target')) === '_blank', `${label} links to its page in a new tab`);
}
const [tab] = await Promise.all([ctx.waitForEvent('page'), foot.getByRole('link', { name: 'Terms of use' }).click()]);
await tab.waitForLoadState();
ok((await tab.locator('h1').textContent()) === 'Terms of use' && (await tab.locator('nav a').count()) === 3, 'the terms page opens with its own navigation');
await tab.locator('nav').getByRole('link', { name: 'Privacy' }).click();
await tab.waitForLoadState();
ok((await tab.locator('h1').textContent()) === 'Privacy', 'and links on to the privacy page');
const bg = await tab.evaluate(() => getComputedStyle(document.body).backgroundColor);
ok(bg === 'rgb(12, 13, 16)', 'the pages use Clipora\'s dark look');
await tab.close();

// ---- Settings and the Text to speech tab ----
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
await page.click('button[aria-label="Settings"]');
await page.waitForTimeout(300);
const about = page.locator('section[aria-label="About"]');
ok((await about.count()) === 1 && /About Clipora/.test(await about.textContent()) && (await about.getByRole('link').count()) === 3, 'Settings has an About Clipora section with the three pages');
ok((await about.textContent()).includes(`Build ${build}`), 'and the build');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
const textId = await page.evaluate(() => window.__clipora.editor.get().project.clips.find((c) => c.kind === 'text').id);
const tStart = await page.evaluate((id) => window.__clipora.editor.get().project.clips.find((c) => c.id === id).start, textId);
await page.evaluate((t) => window.__clipora.seek(t + 0.2), tStart);
await page.click(`[data-clip="${textId}"]`, { position: { x: 8, y: 20 } });
await page.waitForTimeout(300);
await page.click('.insp-tab:has-text("Text to speech")');
await page.waitForSelector('[data-testid=tts-section]');
const note = page.locator('[data-testid="tts-terms"]');
ok((await note.count()) === 1 && /say it is machine generated/.test(await note.textContent()), 'the Text to speech tab says to mark shared speech as machine generated');
ok((await note.getByRole('link', { name: 'use rules' }).getAttribute('href')) === 'legal/terms.html#voices', 'and links to the voice rules in the terms');

ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
