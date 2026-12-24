// Step 138 check: how long the desktop app takes to start. Starts the packaged app (DESKTOP_EXE, or Electron running
// desktop/) again and again, as a person would (a new profile the first time, then the same one), and as the
// desktop checks do (with the debugger flags Playwright adds), and reads the app's own startup log
// (CLIPORA_STARTUP_LOG) for when each stage was reached: main script, single-instance lock, Electron ready, window,
// page loaded. The app closes itself once the page has loaded (CLIPORA_STARTUP_QUIT). A start that takes over
// LIMIT seconds (default 20) fails, and the log shows the last stage it reached. STARTS sets how many of each.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(process.env.DESKTOP_DIR || path.join(here, '../../desktop'));
const EXE = process.env.DESKTOP_EXE;
const BIN = EXE || process.env.ELECTRON_PATH || path.join(DIR, 'node_modules/electron/dist/electron');
const STARTS = Number(process.env.STARTS || 5);
const LIMIT = Number(process.env.LIMIT || 20);
const HANG = 150;
// EXTRA_ARGS: more command-line switches for every start, to try one out
const EXTRA = (process.env.EXTRA_ARGS || '').split(' ').filter(Boolean);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clipora-start-'));

function start({ profile, debug }) {
  const log = path.join(root, `log-${Date.now()}-${Math.random().toString(36).slice(2)}.jsonl`);
  const args = [...(debug ? ['--inspect=0', '--remote-debugging-port=0'] : []), ...EXTRA, '--no-sandbox', `--user-data-dir=${profile}`, ...(EXE ? [] : [DIR])];
  const env = { ...process.env, CLIPORA_DESKTOP_TEST: '1', CLIPORA_STARTUP_LOG: log, CLIPORA_STARTUP_QUIT: '1' };
  const t0 = Date.now();
  return new Promise((resolve) => {
    const p = spawn(BIN, args, { env, stdio: 'ignore' });
    let done = false;
    const finish = (how) => {
      if (done) return;
      done = true;
      const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
      const mine = lines.filter((l) => l.pid === p.pid || lines.every((x) => x.pid !== p.pid));
      const st = Object.fromEntries(mine.map((l) => [l.stage, l.t]));
      resolve({ how, wall: (Date.now() - t0) / 1000, stages: st, last: mine.at(-1)?.stage ?? 'none' });
    };
    p.on('exit', () => finish('closed'));
    setTimeout(() => {
      if (!done) {
        try { p.kill('SIGKILL'); } catch {}
        finish('hung');
      }
    }, HANG * 1000);
  });
}

const fmt = (r) => `${r.how === 'hung' ? 'HUNG at ' + r.last : (r.stages.loaded ?? '?') + ' s to the page'} (lock ${r.stages.lock ?? '-'}, ready ${r.stages.ready ?? '-'}, window ${r.stages.window ?? '-'}, shown ${r.stages['ready-to-show'] ?? '-'}, loaded ${r.stages.loaded ?? '-'}; ${r.wall.toFixed(1)} s in all)`;
const results = [];
for (const debug of [false, true]) {
  const profile = fs.mkdtempSync(path.join(root, 'profile-'));
  for (let i = 0; i < STARTS; i++) {
    const r = await start({ profile, debug });
    const label = `${debug ? 'as the checks start it' : 'as a person starts it'}, start ${i + 1}${i === 0 ? ' (new profile)' : ''}`;
    console.log(`  ${label}: ${fmt(r)}`);
    results.push({ debug, i, ...r });
  }
}
const plain = results.filter((r) => !r.debug);
const dbg = results.filter((r) => r.debug);
const loadedIn = (r) => r.how === 'closed' && r.stages.loaded !== undefined && r.stages.loaded <= LIMIT;
ok(plain.every(loadedIn), `every start as a person starts it reaches the editor within ${LIMIT} s (slowest ${Math.max(...plain.map((r) => r.stages.loaded ?? HANG)).toFixed(1)} s)`);
ok(dbg.every(loadedIn), `every start as the checks start it reaches the editor within ${LIMIT} s (slowest ${Math.max(...dbg.map((r) => r.stages.loaded ?? HANG)).toFixed(1)} s)`);
ok(results.every((r) => r.how === 'closed'), 'every start closed on its own after loading');
fs.rmSync(root, { recursive: true, force: true });
