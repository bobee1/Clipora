// Step 143 check: Clipora in Safari itself (the Safari app, on a Mac), through safaridriver. The test tool can't drive
// Safari, so this opens the site there and runs webcheck.js in the page, then prints the lines it finds.
// Needs `sudo safaridriver --enable` once, and selenium-webdriver (SELENIUM_PATH).
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { Builder } = require(process.env.SELENIUM_PATH || 'selenium-webdriver');
const here = path.dirname(fileURLToPath(import.meta.url));
const URL = process.argv[2] || 'https://clipora-6ti.pages.dev/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const d = await new Builder().forBrowser('safari').build();
let failed = false;
try {
  await d.manage().window().setRect({ width: 1280, height: 860, x: 0, y: 0 });
  const caps = await d.getCapabilities();
  console.log(`note: Safari ${caps.get('browserVersion')} on ${caps.get('platformName')}`);
  await d.get(URL);
  const t0 = Date.now();
  while (!(await d.executeScript('return !!window.__clipora'))) {
    if (Date.now() - t0 > 90000) throw new Error('Clipora did not start within 90 s');
    await sleep(500);
  }
  await d.executeScript(fs.readFileSync(path.join(here, 'webcheck.js'), 'utf8'));
  let seen = 0;
  const t1 = Date.now();
  for (;;) {
    const lines = (await d.executeScript('return window.__check || []')) || [];
    for (; seen < lines.length; seen++) {
      console.log(lines[seen]);
      if (/^FAIL/.test(lines[seen])) failed = true;
    }
    if (lines.includes('DONE')) break;
    if (Date.now() - t1 > 20 * 60000) {
      console.log('FAIL the check finished within 20 minutes');
      failed = true;
      break;
    }
    await sleep(1000);
  }
} catch (e) {
  console.log(`FAIL the check stopped: ${e.message}`);
  failed = true;
} finally {
  await d.quit().catch(() => {});
}
process.exitCode = failed ? 1 : 0;
