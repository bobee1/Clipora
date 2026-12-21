import { cleanScript, PROMPT_SPEED_MAX, PROMPT_SPEED_MIN } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { beginGesture, edit, editor, endGesture, gestureUpdate } from './editor';
import { recorder, setRecordSettings, takeLegacyScript } from './recordActions';

/** The teleprompter while it shows: where the reading line is (in words), and whether it is held still. */
export interface PrompterState {
  pos: number;
  paused: boolean;
  /** Practising the script without recording. */
  rehearse: boolean;
  /** True while the voice gate is letting the script move. */
  hearing: boolean;
  /** Goes up each time the script is sent back to its first word. */
  gen: number;
}

export const prompter = createStore<PrompterState>({ pos: 0, paused: false, rehearse: false, hearing: false, gen: 0 });
export const usePrompter = <T,>(sel: (s: PrompterState) => T) => useStore(prompter, sel);

/** The open project's script. */
export const scriptOf = () => editor.get().project.prompt ?? '';

/**
 * Typing in the script box: each run of typing is one undo step, saved once typing stops for a moment or the box
 * loses focus, so a closed tab doesn't lose what was typed.
 */
let typing: ReturnType<typeof setTimeout> | null = null;
let open = false;
export function beginScript(): void {
  /* the step starts with the first change */
}
export function typeScript(text: string): void {
  const t = cleanScript(text);
  if (!open) {
    beginGesture();
    open = true;
  }
  gestureUpdate((p) => {
    if (t) p.prompt = t;
    else delete p.prompt;
  });
  if (typing) clearTimeout(typing);
  typing = setTimeout(endScript, 700);
}
export function endScript(): void {
  if (typing) clearTimeout(typing);
  typing = null;
  if (!open) return;
  open = false;
  endGesture();
}

/** Replaces the script in one step (a text file, or Clear). */
export function setScript(text: string): boolean {
  const t = cleanScript(text);
  return edit((p) => {
    if ((p.prompt ?? '') === t) return false;
    if (t) p.prompt = t;
    else delete p.prompt;
  });
}

/** Moves a script typed before scripts were kept per project into this project, once, if it has none. */
export function adoptLegacyScript(): void {
  if (editor.get().project.prompt) return;
  const old = takeLegacyScript();
  if (old.trim()) setScript(old);
}

/** Reads a text file as the script. */
export async function scriptFromFile(file: File): Promise<boolean> {
  const text = await file.text();
  return setScript(text);
}

export function resetPrompter(): void {
  prompter.set({ pos: 0, paused: false, hearing: false, gen: prompter.get().gen + 1 });
}
export function togglePromptPause(): void {
  prompter.set({ paused: !prompter.get().paused });
}
export function promptFaster(delta: number): void {
  const s = recorder.get().speed;
  setRecordSettings({ speed: Math.max(PROMPT_SPEED_MIN, Math.min(PROMPT_SPEED_MAX, s + delta)) });
}
export function promptBigger(delta: number): void {
  const s = recorder.get().size;
  setRecordSettings({ size: Math.max(20, Math.min(72, s + delta)) });
}
export function openRehearse(): void {
  resetPrompter();
  prompter.set({ rehearse: true });
}
export function closeRehearse(): void {
  prompter.set({ rehearse: false });
  resetPrompter();
}
