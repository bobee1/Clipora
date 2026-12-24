import { workerBase } from './modelSource';
/**
 * Translate captions: a caption set's lines go to the translation worker (through English when there is no model
 * for the pair) and come back as a new caption set with the same times. As a translation it takes the original's
 * place and the original's track is hidden; as bilingual captions it sits just under the original, a little smaller.
 */
import {
  captionClips,
  languageName,
  textAppearance,
  tidyTranslation,
  translatedCues,
  translationSteps,
  type Project,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { placeCaptions } from './captionActions';
import type { TranslateIn, TranslateOut } from '../engine/translateWorker';
import { downloadNote } from '../platform/offline';

export type TranslateMode = 'replace' | 'bilingual';

interface TranslateJob {
  phase: 'idle' | 'working';
  progress: number;
  label: string;
}
export const translateJob = createStore<TranslateJob>({ phase: 'idle', progress: 0, label: '' });
export const useTranslateJob = <T,>(sel: (s: TranslateJob) => T) => useStore(translateJob, sel);

let worker: Worker | null = null;
let runId = 0;
/** Counts translations started, so one that was stopped can tell when it finishes late. */
let job = 0;

function getWorker(): Worker {
  if (!worker) worker = new Worker(new URL('../engine/translateWorker.ts', import.meta.url), { type: 'module' });
  return worker;
}

export function stopTranslating(): void {
  if (translateJob.get().phase === 'idle') return;
  worker?.postMessage({ type: 'cancel', id: runId } satisfies TranslateIn);
  runId++;
  job++;
  translateJob.set({ phase: 'idle', progress: 0, label: '' });
}

/** Lines through one model in the worker. */
function translateWith(model: string, texts: string[], onProgress: (stage: 'download' | 'translate', x: number) => void): Promise<string[]> {
  const id = ++runId;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    const on = (ev: MessageEvent<TranslateOut>) => {
      const m = ev.data;
      if (m.id !== id) return;
      if (m.type === 'progress') onProgress(m.stage, m.progress);
      else {
        w.removeEventListener('message', on);
        if (m.type === 'done') resolve(m.texts);
        else reject(new Error(m.message));
      }
    };
    w.addEventListener('message', on);
    w.addEventListener('error', (e) => reject(new Error('Failed to start the translation engine' + (e.message ? ': ' + e.message : ''))), { once: true });
    w.postMessage({ type: 'run', id, model, texts, base: workerBase() } satisfies TranslateIn);
  });
}

/** For tests and for the page: the translation step can be swapped for a stand-in that answers at once. */
export const translator = {
  run: translateWith,
};

/** Puts translated lines on the timeline as a new caption set. Returns the new set's group. */
export function placeTranslation(p: Project, group: string, texts: string[], from: string, to: string, mode: TranslateMode): string {
  const src = captionClips(p, group);
  if (!src.length) return '';
  const look = textAppearance(src[src.length - 1]!.text!);
  const made = placeCaptions(p, translatedCues(p, group, texts), src[0]!.caption!.source, false);
  if (!made.length) return '';
  for (const c of src) c.caption!.lang ??= from;
  const y0 = src[0]!.transform.y.value;
  const size = mode === 'bilingual' ? Math.round(look.size! * 0.75) : look.size!;
  let y = y0;
  if (mode === 'bilingual') {
    // Just under the original lines, moving both up if the pair would run off the bottom.
    const lines = Math.max(1, ...src.map((c) => c.text!.content.split('\n').length));
    const lh = look.lineHeight ?? 1.2;
    const gap = (look.size! * lh * lines) / 2 + (size * lh) / 2 + size * 0.2;
    y = y0 + gap / p.height;
    const over = y + (size * lh) / 2 / p.height - 0.47;
    if (over > 0) {
      y -= over;
      for (const c of src) c.transform.y = { value: c.transform.y.value - over };
    }
  } else {
    for (const t of p.tracks) if (src.some((c) => c.trackId === t.id)) t.hidden = true;
  }
  for (const c of made) {
    c.text = { ...c.text!, ...look, size, content: c.text!.content };
    c.transform.y = { value: y };
    c.caption!.lang = to;
    c.caption!.from = group;
  }
  return made[0]!.caption!.group;
}

/** Translates a caption set and adds the result. */
export async function translateCaptions(group: string, from: string, to: string, mode: TranslateMode): Promise<boolean> {
  if (translateJob.get().phase !== 'idle') return false;
  const route = translationSteps(from, to);
  if (!route) {
    toast(`Clipora can't translate ${languageName(from)} to ${languageName(to)} yet.`, 5000);
    return false;
  }
  if (!route.length) {
    toast(`These captions are already in ${languageName(to)}.`, 4000);
    return false;
  }
  const lines = captionClips(editor.get().project, group);
  if (!lines.length) return false;
  let texts = lines.map((c) => c.text!.content.replace(/\s*\n\s*/g, ' ').trim());
  translateJob.set({ phase: 'working', progress: 0, label: 'Loading the translation model' });
  const my = ++job;
  try {
    for (let k = 0; k < route.length; k++) {
      const share = 1 / route.length;
      const st = route[k]!;
      texts = await translator.run(st.model, st.prefix ? texts.map((t) => st.prefix + t) : texts, (stage, x) => {
        translateJob.set(
          stage === 'download'
            ? { progress: (k + x * 0.4) * share, label: 'Loading the translation model' }
            : { progress: (k + 0.4 + x * 0.6) * share, label: `Translating to ${languageName(to)}` },
        );
      });
      if (my !== job) return false;
    }
    texts = texts.map(tidyTranslation);
    let first = '';
    edit((p) => {
      const g = placeTranslation(p, group, texts, from, to, mode);
      first = captionClips(p, g)[0]?.id ?? '';
      return !!g;
    }, []);
    if (first) editor.set({ selection: [first], inspectorTab: 'captions' });
    toast(mode === 'bilingual' ? `Added ${languageName(to)} under the captions` : `Translated ${lines.length} ${lines.length === 1 ? 'caption' : 'captions'} to ${languageName(to)}`);
    return true;
  } catch (e) {
    if (my !== job) return false;
    const msg = (e as Error).message || String(e);
    console.warn('Translation stopped:', msg);
    toast(
      /fetch|network|load|Failed to|404|CORS|Content Security/i.test(msg)
        ? downloadNote('The translation model could not be downloaded here. Translation needs Clipora running from its own address.', msg)
        : 'Translation stopped: ' + msg,
      7000,
    );
    return false;
  } finally {
    if (my === job) translateJob.set({ phase: 'idle', progress: 0, label: '' });
  }
}
