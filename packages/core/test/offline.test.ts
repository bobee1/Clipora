import { describe, expect, it } from 'vitest';
import { fingerprint, offlineGroup, offlinePlan, offlineReadiness, toolsOfflineText, type OfflineCounts } from '../src/offline';

describe('working offline', () => {
  it('puts the app files in the app group and the AI engines in the tools group', () => {
    for (const p of ['index.html', 'manifest.webmanifest', 'icon-192.png', 'legal/terms.html', 'assets/index-BiTIH8o-.js', 'assets/Editor-COAMsvsy.js', 'assets/index-3Y0Lg7N_.css', 'assets/mediabunny-mRIaZE57.js', 'assets/mp4-muxer-CR73arlb.js', 'assets/inter-latin-400-normal-C38fXH4l.woff2', 'assets/react-B7Erz9g5.js'])
      expect(offlineGroup(p), p).toBe('app');
    for (const p of ['assets/speechWorker-DRRuErU8.js', 'assets/ttsWorker-DUUE4dCP.js', 'assets/ort-wasm-simd-threaded.asyncify-CxOG5pUO.part0.wasm', 'assets/face_mesh-CN_dwoq4.js', 'assets/face_mesh_solution_packed_assets-D_xA41eA.data', 'assets/pose_landmark_full-Di2o0fF3.tflite', 'assets/pose-D4apWU1P.js', 'assets/selfie_segmentation-BSQFz9_B.binarypb', 'assets/pose_solution_simd_wasm_bin-51pFa-da.js'])
      expect(offlineGroup(p), p).toBe('tools');
  });

  it('leaves out server settings, the service worker, source maps and models folders', () => {
    for (const p of ['_headers', '_redirects', 'sw.js', 'assets/x.js.map', 'models/Xenova/opus-mt-en-de/config.json', '.DS_Store', ''])
      expect(offlineGroup(p), p).toBe('skip');
    expect(offlineGroup('./index.html')).toBe('app');
    expect(offlineGroup('assets\\ttsWorker-a.js')).toBe('tools');
  });

  it('makes a plan with sizes and a version that changes with any file', () => {
    const files = [
      { p: 'index.html', s: 1000 },
      { p: 'assets/index-a.js', s: 5000 },
      { p: 'assets/ttsWorker-b.js', s: 300 },
      { p: '_headers', s: 50 },
      { p: 'sw.js', s: 10 },
    ];
    const plan = offlinePlan(files, 'abc1234 2026-12-22');
    expect(plan.app.map((f) => f.p)).toEqual(['assets/index-a.js', 'index.html']);
    expect(plan.tools.map((f) => f.p)).toEqual(['assets/ttsWorker-b.js']);
    expect(plan.appBytes).toBe(6000);
    expect(plan.toolsBytes).toBe(300);
    expect(plan.version).toMatch(/^abc1234-2026-12-22-[0-9a-f]{8}$/);
    expect(offlinePlan([...files].reverse(), 'abc1234 2026-12-22').version).toBe(plan.version);
    expect(offlinePlan(files.map((f) => (f.p === 'index.html' ? { ...f, s: 1001 } : f)), 'abc1234 2026-12-22').version).not.toBe(plan.version);
    expect(offlinePlan(files.map((f) => (f.p === 'sw.js' ? { ...f, s: 99 } : f)), 'abc1234 2026-12-22').version).toBe(plan.version);
    expect(offlinePlan(files, '').version.startsWith('build-')).toBe(true);
  });

  it('fingerprints text the same way every time', () => {
    expect(fingerprint('')).toBe('811c9dc5');
    expect(fingerprint('a')).toBe('e40c292c');
    expect(fingerprint('clipora')).not.toBe(fingerprint('Clipora'));
  });

  it('says whether Clipora is ready to open offline and how the AI tools stand', () => {
    const c: OfflineCounts = { version: 'v', appHave: 40, appTotal: 40, toolsHave: 0, toolsTotal: 30, toolsBytes: 8e7, toolsHaveBytes: 0, toolsSaved: false };
    expect(offlineReadiness(c, false)).toBe('unavailable');
    expect(offlineReadiness(null, true)).toBe('preparing');
    expect(offlineReadiness({ ...c, appHave: 39 }, true)).toBe('preparing');
    expect(offlineReadiness(c, true)).toBe('ready');
    expect(toolsOfflineText(null)).toBe('Not known yet');
    expect(toolsOfflineText(c)).toBe('Not saved yet');
    expect(toolsOfflineText({ ...c, toolsHave: 4 })).toBe("Those you've used are saved (4 of 30 files)");
    expect(toolsOfflineText({ ...c, toolsHave: 30 })).toBe('Saved on this device');
    expect(toolsOfflineText({ ...c, toolsHave: 28, toolsSaved: true })).toBe('28 of 30 files saved; save again to finish');
  });
});
