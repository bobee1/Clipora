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
  const out = { headless: process.env.HEADED === '1' ? false : o.headless, timeout: o.timeout };
  if (name === 'firefox') {
    out.firefoxUserPrefs = {
      'media.autoplay.default': 0,
      'media.autoplay.blocking_policy': 0,
      'media.autoplay.block-webaudio': false,
      'dom.webgpu.enabled': true,
      // the test machine has no graphics card; Firefox draws WebGL in software only when told to
      'webgl.force-enabled': true,
      'webgl.disabled': false,
      ...(args.some((a) => /use-fake-(device|ui)-for-media-stream/.test(a))
        ? { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true }
        : {}),
    };
  }
  return out;
}

const engine = pw[name];
const wrapped =
  name === 'chromium'
    ? pw.chromium
    : {
        name: () => name,
        launch: (o) => engine.launch(launchOptions(o)),
        launchPersistentContext: (dir, o = {}) => engine.launchPersistentContext(dir, { ...o, ...launchOptions(o), args: undefined, executablePath: undefined }),
        executablePath: () => engine.executablePath(),
      };
module.exports = { ...pw, chromium: wrapped, engineName: name };
