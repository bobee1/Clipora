import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Cloudflare Pages and Workers refuse files over 25 MiB; parts stay well under it. */
export const PART_BYTES = 20 * 1024 * 1024;
export const MAX_FILE = 25 * 1024 * 1024;

/** "x.wasm" to "x.part0.wasm"; must match partUrl in src/engine/ortRuntime.ts. */
export function partName(path: string, i: number): string {
  const m = /^(.*)(\.[^./\\]+)$/.exec(path);
  return m ? `${m[1]}.part${i}${m[2]}` : `${path}.part${i}`;
}

/**
 * After the build is written, splits every file over 25 MiB into ".partN" files and rewrites each reference to it
 * in the built scripts to "name~N", which engine/ortRuntime.ts reads to fetch and join the parts. Only ONNX Runtime's
 * WebAssembly file is that big today; anything else this large and not referenced by name fails the build, so a
 * deploy never carries a file a static host would refuse.
 */
export function splitBigFiles(): Plugin {
  let outDir = 'dist';
  return {
    name: 'clipora-split-big-files',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const all: string[] = [];
      const walk = (dir: string) => {
        for (const n of readdirSync(dir)) {
          const p = join(dir, n);
          if (statSync(p).isDirectory()) walk(p);
          else all.push(p);
        }
      };
      walk(outDir);
      const big = all.filter((p) => statSync(p).size > MAX_FILE);
      if (!big.length) return;
      const scripts = all.filter((p) => p.endsWith('.js') || p.endsWith('.mjs'));
      for (const p of big) {
        const name = p.split(/[\\/]/).pop()!;
        const bytes = readFileSync(p);
        const parts = Math.ceil(bytes.length / PART_BYTES);
        let refs = 0;
        for (const s of scripts) {
          const text = readFileSync(s, 'utf8');
          if (!text.includes(name)) continue;
          const next = text.split(name).join(`${name}~${parts}`);
          refs += text.split(name).length - 1;
          writeFileSync(s, next);
        }
        if (!refs) throw new Error(`${name} is over 25 MiB and no script names it, so it can't be split`);
        for (let i = 0; i < parts; i++) writeFileSync(partName(p, i), bytes.subarray(i * PART_BYTES, (i + 1) * PART_BYTES));
        unlinkSync(p);
        console.log(`split ${name} (${(bytes.length / 1048576).toFixed(1)} MiB) into ${parts} parts; ${refs} references`);
      }
    },
  };
}
