import type { TextStyle } from './types';

/**
 * Styling part of a text: stretches of the typed content, [start, end) in its characters (line breaks counted),
 * with their own colour, size (a share of the text's size), bold, italic or underline. The rest of the text keeps
 * the clip's own style. Spans never overlap and are kept in order; a span with nothing of its own is dropped.
 */
export interface TextSpan {
  start: number;
  end: number;
  color?: string;
  /** Size as a share of the text's size, 0.4 to 3. */
  scale?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

/** What a span can change; null takes that change off. */
export type SpanPatch = { [K in Exclude<keyof TextSpan, 'start' | 'end'>]?: TextSpan[K] | null };

export const SPAN_SCALE_MIN = 0.4;
export const SPAN_SCALE_MAX = 3;
const KEYS = ['color', 'scale', 'bold', 'italic', 'underline'] as const;

const look = (s: Partial<TextSpan>) => KEYS.map((k) => (s[k] === undefined ? '' : String(s[k]))).join('|');
const hasLook = (s: Partial<TextSpan>) => KEYS.some((k) => s[k] !== undefined);

function clean(s: TextSpan): TextSpan {
  const out: TextSpan = { start: s.start, end: s.end };
  if (typeof s.color === 'string' && s.color) out.color = s.color;
  if (typeof s.scale === 'number' && isFinite(s.scale) && Math.abs(s.scale - 1) > 1e-6)
    out.scale = Math.min(SPAN_SCALE_MAX, Math.max(SPAN_SCALE_MIN, s.scale));
  for (const k of ['bold', 'italic', 'underline'] as const) if (typeof s[k] === 'boolean') out[k] = s[k];
  return out;
}

/** Puts spans in order inside the text, without overlaps or empty ones, joining neighbours that look the same. */
export function normalizeSpans(spans: TextSpan[] | null | undefined, length: number): TextSpan[] {
  if (!spans?.length) return [];
  const sorted = spans
    .map((s) => clean({ ...s, start: Math.max(0, Math.min(length, Math.round(s.start))), end: Math.max(0, Math.min(length, Math.round(s.end))) }))
    .filter((s) => s.end > s.start && hasLook(s))
    .sort((a, b) => a.start - b.start);
  const out: TextSpan[] = [];
  for (const s of sorted) {
    const prev = out[out.length - 1];
    if (prev && s.start < prev.end) s.start = prev.end;
    if (s.end <= s.start) continue;
    if (prev && prev.end === s.start && look(prev) === look(s)) prev.end = s.end;
    else out.push(s);
  }
  return out;
}

/** The style of each character of the text: one entry per character, empty where the clip's own style holds. */
function perChar(spans: TextSpan[], length: number): Partial<TextSpan>[] {
  const out: Partial<TextSpan>[] = Array.from({ length }, () => ({}));
  for (const s of spans) for (let i = s.start; i < s.end && i < length; i++) out[i] = { ...s };
  return out;
}

function fromChars(chars: Partial<TextSpan>[]): TextSpan[] {
  const out: TextSpan[] = [];
  chars.forEach((c, i) => {
    if (!hasLook(c)) return;
    const prev = out[out.length - 1];
    if (prev && prev.end === i && look(prev) === look(c)) prev.end = i + 1;
    else out.push(clean({ ...c, start: i, end: i + 1 } as TextSpan));
  });
  return out;
}

/** Changes [start, end) of the text: each set field is given to those characters, each null field taken off them. */
export function styleRange(s: Pick<TextStyle, 'content' | 'spans'>, start: number, end: number, patch: SpanPatch): TextSpan[] {
  const n = s.content.length;
  const chars = perChar(normalizeSpans(s.spans, n), n);
  for (let i = Math.max(0, start); i < Math.min(n, end); i++) {
    const c = { ...chars[i] };
    for (const k of KEYS) {
      if (!(k in patch)) continue;
      const v = patch[k];
      if (v === null || v === undefined) delete c[k];
      else (c as Record<string, unknown>)[k] = v;
    }
    chars[i] = clean({ ...c, start: i, end: i + 1 } as TextSpan);
  }
  return fromChars(chars);
}

/** The style the characters [start, end) share, field by field; a field they don't all share is left out. */
export function rangeLook(s: Pick<TextStyle, 'content' | 'spans'>, start: number, end: number): Partial<TextSpan> {
  const n = s.content.length;
  const chars = perChar(normalizeSpans(s.spans, n), n).slice(Math.max(0, start), Math.min(n, end));
  const out: Partial<TextSpan> = {};
  if (!chars.length) return out;
  for (const k of KEYS) {
    const v = chars[0]![k];
    if (v !== undefined && chars.every((c) => c[k] === v)) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/**
 * Keeps the styling on the same words when the text is edited: the part before the first change and after the last
 * stays put, the changed part in between takes the style of the character before it.
 */
export function remapSpans(spans: TextSpan[] | null | undefined, before: string, after: string): TextSpan[] {
  if (!spans?.length) return [];
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a++;
  let b = 0;
  while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++;
  const old = perChar(normalizeSpans(spans, before.length), before.length);
  const typed = after.length - a - b;
  const fill = a > 0 ? old[a - 1]! : {};
  const chars = [...old.slice(0, a), ...Array.from({ length: typed }, () => ({ ...fill })), ...old.slice(before.length - b)];
  return fromChars(chars);
}

/** One stretch of a line in one style, for drawing. */
export interface TextRun {
  text: string;
  /** Where it starts in the typed content. */
  start: number;
  look: Partial<TextSpan>;
}

/** Splits each line of the text into stretches of one style. `lines` are the text's lines in order. */
export function lineRuns(lines: string[], spans: TextSpan[] | null | undefined): TextRun[][] {
  const total = lines.reduce((n, l) => n + l.length, 0) + Math.max(0, lines.length - 1);
  const chars = perChar(normalizeSpans(spans, total), total);
  let off = 0;
  return lines.map((line) => {
    const runs: TextRun[] = [];
    for (let i = 0; i < line.length; i++) {
      const c = chars[off + i] ?? {};
      const prev = runs[runs.length - 1];
      if (prev && look(prev.look) === look(c)) prev.text += line[i];
      else runs.push({ text: line[i]!, start: off + i, look: c });
    }
    off += line.length + 1;
    return runs.length ? runs : [{ text: '', start: off - 1, look: {} }];
  });
}

/** True when a text has part of it styled. */
export const hasSpans = (s: Pick<TextStyle, 'spans'>) => !!s.spans?.length;
