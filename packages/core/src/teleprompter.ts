/**
 * The teleprompter: a script that scrolls past a reading line at a pace in words a minute, so a speed means the same
 * thing at any text size and the reading time can be told before recording.
 */

export const PROMPT_MAX_CHARS = 20000;
export const PROMPT_SPEED_MIN = 1;
export const PROMPT_SPEED_MAX = 10;

const clampSpeed = (s: number) => (Number.isFinite(s) ? Math.max(PROMPT_SPEED_MIN, Math.min(PROMPT_SPEED_MAX, Math.round(s))) : 5);

/** Speed 1 to 10 as words a minute: 68 to 230, with 5 at an easy speaking pace of 140. */
export function promptWpm(speed: number): number {
  return 50 + clampSpeed(speed) * 18;
}

/** The words of a script, in order (anything between spaces or line breaks). */
export function promptWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** Seconds to read the whole script at this speed. */
export function promptSeconds(text: string, speed: number): number {
  return (promptWords(text).length / promptWpm(speed)) * 60;
}

/** "1:05" style length. */
export function promptClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A script trimmed to what the teleprompter keeps: line endings made plain and the length capped. */
export function cleanScript(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').slice(0, PROMPT_MAX_CHARS);
}

/** Moves the reading position (in words) on by `dt` seconds at this speed, stopping at the last word. */
export function advancePrompt(pos: number, dt: number, speed: number, total: number): number {
  if (!(dt > 0)) return Math.max(0, Math.min(total, pos));
  return Math.max(0, Math.min(total, pos + (dt * promptWpm(speed)) / 60));
}

/** One wrapped line of the script on screen: its top and height in pixels and which words it holds. */
export interface PromptLine {
  top: number;
  height: number;
  first: number;
  count: number;
}

/** Groups word positions (each word's top, in order) into lines. */
export function promptLines(tops: number[], lineHeight: number): PromptLine[] {
  const lines: PromptLine[] = [];
  for (let i = 0; i < tops.length; i++) {
    const t = tops[i]!;
    const last = lines[lines.length - 1];
    if (last && Math.abs(t - last.top) < lineHeight / 2) last.count++;
    else lines.push({ top: t, height: lineHeight, first: i, count: 1 });
  }
  for (let i = 0; i + 1 < lines.length; i++) lines[i]!.height = Math.max(1, lines[i + 1]!.top - lines[i]!.top);
  return lines;
}

/** Index of the line that holds the word at `pos` (the last line once the script is read). */
export function promptLineAt(pos: number, lines: PromptLine[]): number {
  if (!lines.length) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid]!.first <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * How far to scroll so the reading line sits at the word at `pos`: through each line in step with its words, so the
 * text moves smoothly instead of jumping a line at a time.
 */
export function promptScroll(pos: number, lines: PromptLine[]): number {
  const i = promptLineAt(pos, lines);
  if (i < 0) return 0;
  const l = lines[i]!;
  const f = Math.max(0, Math.min(1, (pos - l.first) / l.count));
  return l.top - lines[0]!.top + f * l.height;
}

/** The reading position a whole line before or after the present one (arrow keys while recording). */
export function nudgePrompt(pos: number, lines: number, list: PromptLine[], total: number): number {
  const i = promptLineAt(pos, list);
  if (i < 0) return 0;
  const j = Math.max(0, Math.min(list.length - 1, i + Math.round(lines)));
  const into = pos - list[i]!.first;
  const next = list[j]!.first + Math.min(into, list[j]!.count - 0.001);
  return Math.max(0, Math.min(total, j === i ? pos : next));
}

/**
 * "Pause when I stop talking": the script moves only while there is speech, and for a short hold after it, so it
 * waits at the start until the first word and stops at a long pause.
 */
export class VoiceGate {
  private quiet = Infinity;
  constructor(
    readonly threshold = 0.06,
    readonly hold = 0.8,
  ) {}
  /** Feeds the sound level (0 to 1) for the last `dt` seconds; true while the script should move. */
  update(level: number, dt: number): boolean {
    if (level >= this.threshold) this.quiet = 0;
    else this.quiet += Math.max(0, dt);
    return this.quiet <= this.hold;
  }
  reset(): void {
    this.quiet = Infinity;
  }
}
