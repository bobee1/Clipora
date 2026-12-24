#!/usr/bin/env node
// Downloads the AI model files Clipora uses into a models folder, so a deployed Clipora serves them from its own
// address instead of fetching them from Hugging Face in each visitor's browser.
//
//   node scripts/fetch-models.mjs [--out apps/web/dist/models] [--only speech,tts,cutout,vocals,depth,erase,m2m,translate]
//                                 [--pairs en-de,de-en] [--dry]
//
// By default it fetches the speech (captions and lyrics), text to speech, smart cutout, vocal isolation, 3D zoom depth and
// AI remove models, about 1.3 GB. "m2m" adds the two translation models that cover dubbing and any language pair
// without its own model (about 0.7 GB). Translation also has a model per language pair (62 pairs, about 7 GB
// together); add "translate" to --only for all of them and the two above, or --pairs for some. A model that isn't
// fetched still works: the browser loads it from Hugging Face. Files already there with the right size are skipped,
// so the script can be run again. The folder it makes can be served by Clipora's host, or copied into storage such as
// a Cloudflare R2 bucket (see docs/MODELS.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const out = path.resolve(opt('out', path.join(root, 'apps/web/dist/models')));
const only = new Set((opt('only', 'speech,tts,cutout,vocals,depth,erase')).split(',').map((s) => s.trim()).filter(Boolean));
const dry = args.includes('--dry');
const HUB = process.env.HF_ENDPOINT || 'https://huggingface.co';

// The model names come from the app's own source, so this list can't drift from what the editor loads.
const src = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const constant = (f, name) => {
  const m = src(f).match(new RegExp(`${name}\\s*=\\s*'([^']+)'`));
  if (!m) throw new Error(`${name} not found in ${f}`);
  return m[1];
};
const SPEECH = constant('apps/web/src/engine/modelList.ts', 'SPEECH_MODEL');
const TTS = constant('apps/web/src/engine/modelList.ts', 'TTS_MODEL');
const TTS_MULTI = constant('apps/web/src/engine/modelList.ts', 'TTS_MODEL_MULTI');
const TTS3 = constant('apps/web/src/engine/modelList.ts', 'S3_MODEL');
const ROMANCE = constant('packages/core/src/translate.ts', 'ROMANCE_MODEL');
const M2M = constant('packages/core/src/translate.ts', 'M2M_MODEL');
const OBJECT = constant('apps/web/src/engine/modelList.ts', 'OBJECT_MODEL');
const VOCALS = constant('apps/web/src/engine/modelList.ts', 'VOCALS_REPO');
const DEPTH = constant('apps/web/src/engine/modelList.ts', 'DEPTH_MODEL');
const ERASE = constant('apps/web/src/engine/modelList.ts', 'ERASE_REPO');
const ERASE_FILE = constant('apps/web/src/engine/modelList.ts', 'ERASE_FILE');
const allPairs = (() => {
  const t = src('packages/core/src/translate.ts');
  const block = t.slice(t.indexOf('TRANSLATION_PAIRS'), t.indexOf(']);', t.indexOf('TRANSLATION_PAIRS')));
  const pairs = [];
  for (const m of block.matchAll(/\.\.\.\[([^\]]+)\]\.map\(\(l\) => `([^`]+)`\)/g)) {
    const langs = [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]);
    for (const l of langs) pairs.push(m[2].replace('${l}', l));
  }
  for (const m of block.matchAll(/'([a-z]+-[a-z]+)'/g)) pairs.push(m[1]);
  return [...new Set(pairs)];
})();
const pairs = opt('pairs') ? opt('pairs').split(',').map((s) => s.trim()) : only.has('translate') ? allPairs : [];
for (const p of pairs) if (!allPairs.includes(p)) throw new Error(`No translation model for ${p}`);

// Settings and tokenizer files sit beside the model weights; these are the ones the libraries read.
const isSetting = (f) => !f.startsWith('onnx/') && /\.(json|txt|model|spm)$/.test(f) && !/^README/i.test(f);
const MODELS = [
  only.has('speech') && { key: 'speech', repo: SPEECH, onnx: ['encoder_model', 'decoder_model_merged', 'decoder_model_merged_quantized'] },
  only.has('tts') && { key: 'tts', repo: TTS, onnx: 'plain', extra: (f) => f.startsWith('voices/') },
  only.has('tts') && { key: 'tts (Spanish, French, Portuguese)', repo: TTS_MULTI, onnx: 'plain', extra: (f) => f.startsWith('voices/') },
  only.has('tts') && { key: 'tts (15 more dub languages)', repo: TTS3, onnx: 'plain', extra: (f) => f.startsWith('voice_styles/') || f === 'onnx/tts.json' || f === 'onnx/unicode_indexer.json' },
  only.has('cutout') && { key: 'cutout', repo: OBJECT, onnx: 'quantized' },
  only.has('vocals') && { key: 'vocals', repo: VOCALS, files: ['vocals.int8.onnx', 'accompaniment.int8.onnx'] },
  only.has('depth') && { key: 'depth', repo: DEPTH, onnx: 'quantized' },
  only.has('erase') && { key: 'erase', repo: ERASE, files: [ERASE_FILE] },
  ...pairs.map((p) => ({ key: `translate ${p}`, repo: `Xenova/opus-mt-${p}`, onnx: ['encoder_model_quantized', 'decoder_model_merged_quantized'] })),
  (only.has('translate') || only.has('m2m')) && { key: 'translate en-ROMANCE (dubbing into Portuguese)', repo: ROMANCE, onnx: ['encoder_model_quantized', 'decoder_model_merged_quantized'] },
  (only.has('translate') || only.has('m2m')) && { key: 'translate M2M-100 (dubbing into Japanese, Korean and ten more; captions between any two languages)', repo: M2M, onnx: ['encoder_model_quantized', 'decoder_model_merged_quantized'] },
].filter(Boolean);

const DTYPE = /_(quantized|q4|q4f16|fp16|int8|uint8|bnb4)$/;
function wanted(m, f) {
  if (m.files) return m.files.includes(f);
  if (isSetting(f) || m.extra?.(f)) return true;
  const o = f.match(/^onnx\/(.+?)\.onnx(_data(_\d+)?)?$/);
  if (!o) return false;
  const name = o[1];
  if (Array.isArray(m.onnx)) return m.onnx.includes(name);
  if (m.onnx === 'quantized') return name.endsWith('_quantized');
  return !DTYPE.test(name);
}

async function list(repo) {
  const r = await fetch(`${HUB}/api/models/${repo}/tree/main?recursive=true`);
  if (!r.ok) throw new Error(`Can't list ${repo}: ${r.status}`);
  return (await r.json()).filter((e) => e.type === 'file').map((e) => ({ path: e.path, size: e.lfs?.size ?? e.size }));
}

async function download(repo, f, dest) {
  const r = await fetch(`${HUB}/${repo}/resolve/main/${f.path}`);
  if (!r.ok || !r.body) throw new Error(`Can't fetch ${repo}/${f.path}: ${r.status}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + '.part';
  const w = fs.createWriteStream(part);
  for await (const chunk of r.body) if (!w.write(chunk)) await new Promise((res) => w.once('drain', res));
  await new Promise((res, rej) => w.end((e) => (e ? rej(e) : res())));
  const got = fs.statSync(part).size;
  if (f.size && got !== f.size) throw new Error(`${repo}/${f.path}: got ${got} bytes, expected ${f.size}`);
  fs.renameSync(part, dest);
}

const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
let total = 0;
let fetched = 0;
let largest = { size: 0, name: '' };
for (const m of MODELS) {
  const files = (await list(m.repo)).filter((f) => wanted(m, f.path));
  if (!files.some((f) => f.path.endsWith('.onnx'))) throw new Error(`No model weights matched for ${m.repo}`);
  const size = files.reduce((n, f) => n + (f.size || 0), 0);
  for (const f of files) if ((f.size || 0) > largest.size) largest = { size: f.size, name: `${m.repo}/${f.path}` };
  total += size;
  console.log(`${m.key}: ${m.repo}, ${files.length} files, ${mb(size)}`);
  if (dry) continue;
  for (const f of files) {
    const dest = path.join(out, m.repo, f.path);
    if (fs.existsSync(dest) && (!f.size || fs.statSync(dest).size === f.size)) continue;
    await download(m.repo, f, dest);
    fetched += f.size || 0;
  }
}
console.log(`${dry ? 'Would place' : 'Placed'} ${mb(total)} in ${out}${dry ? '' : ` (${mb(fetched)} downloaded now)`}`);
console.log(`Largest file: ${largest.name}, ${mb(largest.size)}`);
