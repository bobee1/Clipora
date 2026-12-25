// Step 143: which browser engine the end-to-end checks run in. BROWSER=firefox or BROWSER=webkit (Safari's engine)
// runs the same checks there; unset, they run in Chromium as before. The checks call chromium.launch() with
// Chromium's own switches; for the other engines those are turned into that engine's settings where one exists
// (autoplay, a stand-in camera and microphone) and otherwise left out.
const pw = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const name = (process.env.BROWSER || 'chromium').toLowerCase();
if (!['chromium', 'firefox', 'webkit'].includes(name)) throw new Error(`BROWSER must be chromium, firefox or webkit, not ${name}`);

function launchOptions(o = {}) {
  const args = o.args || [];
  // HEADED=1 opens a real window (on a stand-in screen in CI), where Firefox draws WebGL in software
  const out = { headless: process.env.HEADED === '1' ? false : o.headless, timeout: o.timeout, slowMo: process.env.SLOWMO ? Number(process.env.SLOWMO) : undefined };
  if (name === 'firefox') {
    out.firefoxUserPrefs = {
      'media.autoplay.default': 0,
      'media.autoplay.blocking_policy': 0,
      'media.autoplay.block-webaudio': false,
      'dom.webgpu.enabled': true,
      // a stand-in camera and microphone with no prompt, and the clipboard without a click, as the checks expect
      'media.navigator.streams.fake': true,
      'media.navigator.permission.disabled': true,
      'dom.events.testing.asyncClipboard': true,
      'dom.events.asyncClipboard.readText': true,
      'dom.events.asyncClipboard.clipboardItem': true,
      // the test machine has no graphics card; Firefox draws WebGL in software only when told to
      'webgl.force-enabled': true,
      'webgl.disabled': false,
    };
  }
  return out;
}

const engine = pw[name];

/** Grants what this engine knows of the permissions asked for, and leaves out the rest (Firefox has no
 * 'microphone' or 'clipboard-read' permission to grant; its settings above stand in for them). */
function lenient(ctx) {
  if (process.env.SHOW_CONSOLE === '1' && !ctx.__shown) {
    ctx.__shown = true;
    // prints what the page says, to find why a check fails in this engine
    const watch = (pg) => {
      pg.on('console', (m) => m.type() !== 'debug' && console.log(`page ${m.type()}: ${m.text().slice(0, 400)}`));
      pg.on('pageerror', (e) => console.log(`page error: ${String(e.stack || e).slice(0, 600)}`));
    };
    ctx.pages().forEach(watch);
    ctx.on('page', watch);
  }
  const grant = ctx.grantPermissions.bind(ctx);
  ctx.grantPermissions = async (perms, opts) => {
    for (const p of perms) await grant([p], opts).catch(() => {});
  };
  return ctx;
}
function wrapBrowser(b) {
  const newContext = b.newContext.bind(b);
  b.newContext = async (o) => lenient(await newContext(o));
  const newPage = b.newPage.bind(b);
  b.newPage = async (o) => { const pg = await newPage(o); lenient(pg.context()); return pg; };
  return b;
}
const wrapped =
  name === 'chromium'
    ? pw.chromium
    : {
        name: () => name,
        launch: async (o) => wrapBrowser(await engine.launch(launchOptions(o))),
        launchPersistentContext: async (dir, o = {}) => lenient(await engine.launchPersistentContext(dir, { ...o, ...launchOptions(o), args: undefined, executablePath: undefined })),
        executablePath: () => engine.executablePath(),
      };
module.exports = { ...pw, chromium: wrapped, engineName: name };
