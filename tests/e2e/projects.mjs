// Step 69 check: the projects list. Search, sort, rename, pick several, and the Recently deleted bin.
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
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const names = () => page.locator('.projects .project-card .project-meta b').allTextContents();
const cards = page.locator('.projects .project-card');
const card = (name) => page.locator(`.projects .project-card[aria-label="${name}"]`);
const menuOf = async (name) => { await card(name).locator('button[aria-label="Project options"]').click(); await wait(200); };
const pickMenu = async (label) => { await page.locator(`.menu button:text-is("${label}")`).click(); await wait(500); };
const binBtn = page.locator('button.bin-link');
const records = () => page.evaluate(() => new Promise((res, rej) => {
  const r = indexedDB.open('clipora');
  r.onsuccess = () => {
    const q = r.result.transaction('projects', 'readonly').objectStore('projects').getAll();
    q.onsuccess = () => { res(q.result.map((x) => ({ id: x.id, name: x.project.name, deletedAt: x.deletedAt ?? null }))); r.result.close(); };
    q.onerror = () => rej(q.error);
  };
  r.onerror = () => rej(r.error);
}));
const home = async () => { await page.click('button[aria-label="Back to projects"]'); await page.waitForSelector('.home', { timeout: 20000 }); await wait(500); };
const make = async (ratioIndex, name, texts) => {
  await page.locator('.ratio-pick').nth(ratioIndex).click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await wait(400);
  if (name) { await page.fill('input[aria-label="Project name"]', name); await page.keyboard.press('Enter'); await wait(200); }
  for (let i = 0; i < texts; i++) { await blur(); await page.evaluate((t) => window.__clipora.seek(t), i * 3); await page.keyboard.press('t'); await wait(250); }
  await home();
};

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await make(0, 'Beach trip', 2);
await make(1, 'Café opening', 1);
await make(2, null, 0);
let n = await names();
ok(n.length === 3 && n[0] === 'Project 1', `a new project takes the first free name ("${n[0]}")`);
ok((await card('Beach trip').locator('.project-length').textContent()) === '0:06', 'a card shows the project\'s length');
ok((await card('Project 1').locator('.project-length').count()) === 0, 'an empty project shows no length');

// ---- search ----
const search = page.locator('input[aria-label="Search projects"]');
await search.fill('cafe');
await wait(200);
n = await names();
ok(n.length === 1 && n[0] === 'Café opening', 'searching "cafe" finds "Café opening"');
await search.fill('beach TRIP');
await wait(200);
ok((await names()).join() === 'Beach trip', 'every word counts, in any case');
await search.fill('zebra');
await wait(200);
ok((await cards.count()) === 0 && (await page.locator('.empty-projects:has-text("No projects match")').count()) === 1, 'no match says so');
await search.fill('');
await wait(200);

// ---- sort ----
const sortSel = page.locator('select[aria-label="Sort projects"]');
await sortSel.selectOption('name');
await wait(200);
ok((await names()).join('|') === 'Beach trip|Café opening|Project 1', 'Name sorts A to Z');
await sortSel.selectOption('length');
await wait(200);
ok((await names())[0] === 'Beach trip' && (await names())[2] === 'Project 1', 'Longest puts the 6 s project first');
await sortSel.selectOption('edited');
await wait(200);
ok((await names()).join('|') === 'Project 1|Café opening|Beach trip', 'Last edited puts the newest edit first');
await sortSel.selectOption('name');
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await wait(400);
ok((await page.locator('select[aria-label="Sort projects"]').inputValue()) === 'name' && (await names())[0] === 'Beach trip', 'the sort is kept after a reload');

// ---- rename ----
await menuOf('Project 1');
await pickMenu('Rename');
const box = page.locator('form.modal input.input');
ok((await box.inputValue()) === 'Project 1', 'Rename asks with the old name filled in');
await box.fill('Zoo day');
await page.locator('form.modal button[type="submit"]').click();
await wait(500);
ok((await names()).includes('Zoo day') && !(await names()).includes('Project 1'), 'the card shows the new name');
ok((await records()).some((r) => r.name === 'Zoo day'), 'and it is saved');

// ---- delete to the bin, restore ----
ok((await binBtn.count()) === 0, 'there is no Recently deleted link while nothing is deleted');
await menuOf('Café opening');
await pickMenu('Delete');
ok(!(await names()).includes('Café opening') && (await cards.count()) === 2, 'Delete takes the project off the list at once');
ok((await page.locator('.toast').textContent()).includes('Recently deleted'), 'and says where it went');
let rec = (await records()).find((r) => r.name === 'Café opening');
ok(rec && rec.deletedAt > 0, 'it is kept, marked as deleted');
ok((await binBtn.textContent()).includes('Recently deleted (1)'), 'the Recently deleted link shows one');
await binBtn.click();
await wait(300);
ok((await page.locator('.projects-title h2').textContent()) === 'Recently deleted' && (await names()).join() === 'Café opening', 'the bin lists it');
ok((await card('Café opening').locator('.project-meta span').textContent()) === '30 days left', 'with 30 days left');
await card('Café opening').click();
await wait(300);
ok((await page.evaluate(() => window.__clipora.app.get().screen)) === 'home', 'a deleted project does not open');
await menuOf('Café opening');
await pickMenu('Restore');
ok((await cards.count()) === 0 && (await page.locator('.empty-projects:has-text("Nothing here")').count()) === 1, 'Restore takes it out of the bin');
await page.click('button:has-text("Back to projects")');
await wait(300);
ok((await names()).includes('Café opening') && (await binBtn.count()) === 0, 'it is back on the list');
ok(!(await records()).find((r) => r.name === 'Café opening').deletedAt, 'and no longer marked deleted');

// ---- pick several ----
await page.click('.projects-tools button:has-text("Select")');
await wait(200);
await card('Beach trip').click();
await card('Zoo day').click();
await wait(200);
ok((await page.locator('.pick-bar span').first().textContent()) === '2 selected', 'clicking cards picks them');
ok((await page.evaluate(() => window.__clipora.app.get().screen)) === 'home', 'picking does not open a project');
await page.click('.pick-bar button:has-text("Delete")');
await wait(500);
ok((await names()).join() === 'Café opening' && (await binBtn.textContent()).includes('(2)'), 'Delete moves both to the bin');
await binBtn.click();
await wait(300);
await page.click('.projects-tools button:has-text("Select")');
await page.click('.pick-bar button:has-text("Select all")');
await wait(200);
ok((await page.locator('.pick-bar span').first().textContent()) === '2 selected', 'Select all picks every deleted project');
await page.click('.pick-bar button:has-text("Restore")');
await wait(500);
await page.click('button:has-text("Back to projects")');
await wait(300);
ok((await cards.count()) === 3, 'Restore brings both back');
await page.click('.projects-tools button:has-text("Select")');
await card('Zoo day').click();
await page.keyboard.press('Escape');
await wait(200);
ok((await page.locator('.pick-bar').count()) === 0 && (await page.locator('.pick-dot').count()) === 0, 'Escape leaves picking');

// ---- delete for good ----
await menuOf('Zoo day');
await pickMenu('Delete');
await binBtn.click();
await wait(300);
await menuOf('Zoo day');
await pickMenu('Delete for good');
ok((await page.locator('[role="alertdialog"] h3').textContent()).includes('for good'), 'Delete for good asks first');
await page.locator('[role="alertdialog"] button:has-text("Delete for good")').click();
await wait(600);
ok(!(await records()).some((r) => r.name === 'Zoo day'), 'then removes it from this browser');
ok((await page.locator('.empty-projects:has-text("Nothing here")').count()) === 1, 'the bin is empty');
await page.click('button:has-text("Back to projects")');
await wait(300);

// ---- the bin empties itself after 30 days ----
await menuOf('Café opening');
await pickMenu('Delete');
await page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('clipora');
  r.onsuccess = () => {
    const s = r.result.transaction('projects', 'readwrite').objectStore('projects');
    const all = s.getAll();
    all.onsuccess = () => {
      for (const x of all.result) if (x.project.name === 'Café opening') s.put({ ...x, deletedAt: Date.now() - 31 * 86400000 });
      s.transaction.oncomplete = () => { r.result.close(); res(); };
    };
  };
}));
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await wait(800);
ok(!(await records()).some((r) => r.name === 'Café opening'), 'a project deleted 31 days ago is removed for good when the list opens');
ok((await binBtn.count()) === 0 && (await names()).join() === 'Beach trip', 'and is not listed anywhere');

// Opening a project still works from a card.
await card('Beach trip').click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
ok((await page.inputValue('input[aria-label="Project name"]')) === 'Beach trip', 'clicking a card opens the project');
await home();
await page.screenshot({ path: out + 'projects.png' });
ok(errs.length === 0, 'no errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
