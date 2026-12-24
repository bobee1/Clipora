import {
  checkOutcome,
  M2M_MODEL,
  normalizeModelsUrl,
  ROMANCE_MODEL,
  TRANSLATION_PAIRS,
  translationModel,
  type ModelCheck,
} from '@clipora/core';
import { DEPTH_MODEL, ERASE_FILE, ERASE_REPO, OBJECT_MODEL, S3_MODEL, SPEECH_MODEL, TTS_MODEL, TTS_MODEL_MULTI, VOCALS_REPO } from '../engine/modelList';
import { createStore, useStore } from './createStore';

/** The person's own storage for the AI models (step 133), kept in this browser; '' means none. */
const KEY = 'clipora.modelsUrl';

function read(): string {
  try {
    const v = localStorage.getItem(KEY) ?? '';
    const n = v ? normalizeModelsUrl(v) : null;
    return n && 'url' in n ? n.url : '';
  } catch {
    return '';
  }
}

export const modelSource = createStore<{ url: string }>({ url: read() });
export const useModelsUrl = () => useStore(modelSource, (s) => s.url);

/** The address the AI workers load from: the app's own folder, carrying the storage address after #models= when set. */
export function workerBase(): string {
  const b = new URL('./', location.href).href;
  const u = modelSource.get().url;
  return u ? `${b}#models=${encodeURIComponent(u)}` : b;
}

export function setModelsUrl(url: string): void {
  modelSource.set({ url });
  try {
    if (url) localStorage.setItem(KEY, url);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: kept for this visit only */
  }
}

/** Where the models load from when no storage is set here: this deploy's own address (set when it was built), or Hugging Face. */
export function deployModelsUrl(): string | null {
  const set = (import.meta.env?.VITE_MODELS_URL as string | undefined)?.trim();
  return set ? set : null;
}

export interface ToolCheck {
  tool: string;
  result: ModelCheck;
  /** For the translation pairs: how many of them are there. */
  count?: [number, number];
}

const CHECKS: { tool: string; file: string; head?: boolean }[] = [
  { tool: 'Auto captions, lyrics and transcript', file: `${SPEECH_MODEL}/config.json` },
  { tool: 'Text to speech and Dub into English', file: `${TTS_MODEL}/config.json` },
  { tool: 'Dubbing into Spanish, French and Portuguese', file: `${TTS_MODEL_MULTI}/config.json` },
  { tool: 'Dubbing into the other languages', file: `${S3_MODEL}/onnx/tts.json` },
  { tool: 'Smart cutout', file: `${OBJECT_MODEL}/config.json` },
  { tool: 'Isolate voice and music', file: `${VOCALS_REPO}/vocals.int8.onnx`, head: true },
  { tool: '3D zoom for photos', file: `${DEPTH_MODEL}/config.json` },
  { tool: 'AI remove', file: `${ERASE_REPO}/${ERASE_FILE}`, head: true },
  { tool: 'Translating between any two languages', file: `${M2M_MODEL}/config.json` },
  { tool: 'Translating English into Portuguese', file: `${ROMANCE_MODEL}/config.json` },
];

async function probe(base: string, file: string, head: boolean): Promise<ModelCheck> {
  try {
    const r = await fetch(new URL(file, base).href, { method: head ? 'HEAD' : 'GET', cache: 'no-store' });
    if (head) return /text\/html/.test(r.headers.get('content-type') ?? '') ? 'missing' : checkOutcome({ ok: r.ok, status: r.status });
    return checkOutcome({ ok: r.ok, status: r.status, text: r.ok ? await r.text() : undefined });
  } catch {
    return 'blocked';
  }
}

/** Looks for each tool's model at a storage address, and counts the single-pair translation models there. */
export async function checkStorage(url: string): Promise<ToolCheck[]> {
  const main = await Promise.all(CHECKS.map(async (c) => ({ tool: c.tool, result: await probe(url, c.file, !!c.head) })));
  const pairs = [...TRANSLATION_PAIRS];
  const got = await Promise.all(pairs.map((p) => probe(url, `${translationModel(p)}/config.json`, false)));
  const here = got.filter((g) => g === 'here').length;
  const result: ModelCheck = got.every((g) => g === 'blocked') ? 'blocked' : here === pairs.length ? 'here' : 'missing';
  return [...main, { tool: `Translating captions, one model per language pair`, result, count: [here, pairs.length] }];
}
