import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { offlinePlan } from '../../packages/core/src/offline';

/**
 * After the build is written (and big files split), lists every built file and writes the service worker, sw.js,
 * with the list in it: which files make the app, which belong to the AI tools, and a version that changes with any
 * file. The service worker's code is sw/sw.js; see packages/core/src/offline.ts for how files are grouped.
 */
export function offlineFiles(build: string): Plugin {
  let outDir = 'dist';
  let root = '.';
  return {
    name: 'clipora-offline-files',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
      root = c.root;
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        const files: { p: string; s: number }[] = [];
        const walk = (dir: string) => {
          for (const n of readdirSync(dir)) {
            const p = join(dir, n);
            if (statSync(p).isDirectory()) walk(p);
            else files.push({ p: relative(outDir, p).split('\\').join('/'), s: statSync(p).size });
          }
        };
        walk(outDir);
        const plan = offlinePlan(files, build);
        const code = readFileSync(join(root, 'sw', 'sw.js'), 'utf8');
        const marker = 'self.__CLIPORA_PLAN__';
        if (!code.includes(marker)) throw new Error('sw/sw.js has no place for the file list');
        writeFileSync(join(outDir, 'sw.js'), code.replace(marker, JSON.stringify(plan)));
        const mb = (n: number) => (n / 1048576).toFixed(1) + ' MB';
        console.log(`offline: ${plan.app.length} app files (${mb(plan.appBytes)}), ${plan.tools.length} AI tool files (${mb(plan.toolsBytes)}), version ${plan.version}`);
      },
    },
  };
}
