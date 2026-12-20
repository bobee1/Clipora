/**
 * Where the AI workers get ONNX Runtime's WebAssembly file (about 25.6 MiB).
 *
 * Some static hosts (Cloudflare Pages and Workers) refuse files over 25 MiB, so the production build splits this file
 * into parts and marks its address with "~N", the number of parts (see splitBigFiles in vite.config.ts). This module
 * fetches the parts, joins them and hands ONNX Runtime the bytes. Without the mark (the dev server) it passes the
 * address on unchanged.
 */

export type OrtWasm = { wasmBinary: Uint8Array } | { wasmPaths: { wasm: string } };

/** Splits "…/file.wasm~3" into the file's address and its part count; null when the address has no mark. */
export function splitMark(href: string): { url: string; parts: number } | null {
  const m = /^(.*)~(\d+)$/.exec(href);
  if (!m) return null;
  const parts = Number(m[2]);
  return parts >= 1 ? { url: m[1]!, parts } : null;
}

/**
 * The address of part i (0-based) of a split file: "x.wasm" becomes "x.part0.wasm", so hosts still send the parts
 * with the WebAssembly type and compress them. Must match partName in splitBigFiles.ts.
 */
export function partUrl(url: string, i: number): string {
  const m = /^(.*)(\.[^./]+)$/.exec(url);
  return m ? `${m[1]}.part${i}${m[2]}` : `${url}.part${i}`;
}

const cache = new Map<string, Promise<OrtWasm>>();

async function fetchParts(url: string, parts: number): Promise<Uint8Array> {
  const pieces = await Promise.all(
    Array.from({ length: parts }, async (_, i) => {
      const res = await fetch(partUrl(url, i));
      if (!res.ok || /text\/html/i.test(res.headers.get('content-type') ?? ''))
        throw new Error(`Could not load part ${i + 1} of the AI engine (${res.ok ? 'not found' : res.status})`);
      return new Uint8Array(await res.arrayBuffer());
    }),
  );
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** What to give ONNX Runtime for its WebAssembly file, given the imported asset address and the page base. */
export function ortWasm(asset: string, base: string): Promise<OrtWasm> {
  const href = new URL(asset, base).href;
  let p = cache.get(href);
  if (!p) {
    const split = splitMark(href);
    p = split
      ? fetchParts(split.url, split.parts).then((wasmBinary) => ({ wasmBinary }))
      : Promise.resolve({ wasmPaths: { wasm: href } });
    p.catch(() => cache.delete(href));
    cache.set(href, p);
  }
  return p;
}

type WasmEnv = { wasmPaths?: unknown; wasmBinary?: unknown };

/** Points an ONNX Runtime wasm env (ort.env.wasm or transformers' env.backends.onnx.wasm) at the file. */
export async function pointOrt(wasm: WasmEnv | undefined, asset: string, base: string): Promise<void> {
  if (!wasm) return;
  const got = await ortWasm(asset, base);
  if ('wasmBinary' in got) {
    wasm.wasmBinary = got.wasmBinary;
    delete wasm.wasmPaths;
  } else {
    wasm.wasmPaths = got.wasmPaths;
  }
}
