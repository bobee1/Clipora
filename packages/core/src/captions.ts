/**
 * Captions: timed lines of speech shown as text clips on their own track. They come from speech recognition
 * (word by word, grouped into lines here) or from a subtitle file (SubRip or WebVTT), and share one style.
 */
import { joinsWithoutSpace, textWidth } from './wordsplit';
import type { Clip, Project, TextStyle } from './types';

/** One spoken word, with its time in seconds. */
export interface CaptionWord {
  w: string;
  t0: number;
  t1: number;
}

/** Set on a text clip that is a caption. */
export interface ClipCaption {
  /** Captions made together share a group: their style and timing are edited together. */
  group: string;
  /** Where the line came from. */
  source: 'auto' | 'file';
  /** The words with their times, relative to the clip's start (auto captions only). */
  words?: CaptionWord[];
  /** The language of the line, when known (a code such as en or es). */
  lang?: string;
  /** For a translated set: the set it was translated from. */
  from?: string;
  /** The line's key words (lower case), drawn in the key word colour (see captionkeys.ts). */
  keywords?: string[];
}

/** A caption line before it becomes a clip. */
export interface Cue {
  start: number;
  end: number;
  text: string;
  words?: CaptionWord[];
}

export interface GroupOptions {
  /** Most characters on one line. */
  maxChars: number;
  /** Longest a line stays on screen, in seconds. */
  maxDuration: number;
  /** A pause at least this long starts a new line. */
  pause: number;
}

export const DEFAULT_GROUP: GroupOptions = { maxChars: 32, maxDuration: 3.2, pause: 0.6 };

/** Groups words into caption lines: a new line after a sentence end, a long pause, or when the line is full. */
export function groupWords(words: CaptionWord[], o: GroupOptions = DEFAULT_GROUP): Cue[] {
  const cues: Cue[] = [];
  let cur: CaptionWord[] = [];
  const flush = () => {
    if (!cur.length) return;
    cues.push({
      start: cur[0]!.t0,
      end: cur[cur.length - 1]!.t1,
      text: joinWords(cur.map((w) => w.w)),
      words: cur.map((w) => ({ ...w })),
    });
    cur = [];
  };
  for (const raw of words) {
    const w = { w: raw.w.trim(), t0: raw.t0, t1: Math.max(raw.t0, raw.t1) };
    if (!w.w) continue;
    if (cur.length) {
      const last = cur[cur.length - 1]!;
      const text = joinWords([...cur.map((x) => x.w), w.w]);
      const gap = w.t0 - last.t1;
      const ended = /[.!?。！？]["')\]]*$/.test(last.w);
      // A comma is a good place to break once the line is half full.
      const soft = /[,;:，、]["')\]]*$/.test(last.w) && textWidth(joinWords(cur.map((x) => x.w))) >= o.maxChars / 2;
      // Lines are measured by width: a Chinese or Japanese character takes the room of two Latin letters.
      if (ended || soft || gap >= o.pause || textWidth(text) > o.maxChars || w.t1 - cur[0]!.t0 > o.maxDuration) flush();
    }
    cur.push(w);
  }
  flush();
  // Lines never overlap, and a line stays up until the next starts if the gap is short.
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    const next = cues[i + 1];
    if (next) {
      if (c.end > next.start) c.end = next.start;
      else if (next.start - c.end < 0.25) c.end = next.start;
    }
    if (c.end - c.start < 0.3) c.end = next ? Math.min(next.start, c.start + 0.3) : c.start + 0.3;
  }
  return cues;
}

/** Words back into text: no space before punctuation that follows a word. */
export function joinWords(ws: string[]): string {
  let s = '';
  for (const raw of ws) {
    const w = raw.trim();
    if (!w) continue;
    if (!s) s = w;
    else if (/^[,.!?;:%)\]}…'’]/.test(w) || /^n't$/i.test(w) || joinsWithoutSpace(s, w)) s += w;
    else s += ' ' + w;
  }
  return s;
}

/** A timestamp like 01:02:03,456 or 02:03.456 (WebVTT may leave the hours out), in seconds. */
function parseStamp(s: string): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(s.trim());
  if (!m) return null;
  const ms = m[4] ? Number(m[4].padEnd(3, '0')) : 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + ms / 1000;
}

/** Tags and entities in a cue's text out: <i>, <b>, {\an8}, <c.yellow>, &amp; and the like. */
function cleanCueText(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

/** Reads a SubRip (.srt) or WebVTT (.vtt) file. Lines that can't be read are skipped. */
export function parseSubtitles(text: string): Cue[] {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const blocks = src.split(/\n[ \t]*\n/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, rest] = lines[i]!.split('-->');
    const b = (rest ?? '').trim().split(/\s+/)[0] ?? '';
    const start = parseStamp(a ?? '');
    const end = parseStamp(b);
    if (start === null || end === null || end <= start) continue;
    const body = cleanCueText(lines.slice(i + 1).join('\n'));
    if (!body) continue;
    cues.push({ start, end, text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

/** The look a new set of captions starts with: bold white with an outline, near the bottom. */
export const CAPTION_STYLE: Partial<TextStyle> = {
  font: 'Inter',
  size: 64,
  bold: true,
  color: '#ffffff',
  strokeColor: '#000000',
  strokeWidth: 6,
  align: 'center',
};

/** Where captions sit: this far below the middle, as a share of the canvas height. */
export const CAPTION_Y = 0.34;

/** The caption clips of a group, in time order. */
export function captionClips(p: Project, group?: string): Clip[] {
  return p.clips
    .filter((c) => c.kind === 'text' && c.caption && (group === undefined || c.caption.group === group))
    .sort((a, b) => a.start - b.start);
}

/** Every caption group in the project, oldest first. */
export function captionGroups(p: Project): string[] {
  const out: string[] = [];
  for (const c of captionClips(p)) if (!out.includes(c.caption!.group)) out.push(c.caption!.group);
  return out;
}

/** The words of a caption that are being spoken at a time inside the clip (seconds from its start). */
export function wordAt(c: Clip, local: number): number {
  const ws = c.caption?.words;
  if (!ws?.length) return -1;
  for (let i = ws.length - 1; i >= 0; i--) if (local >= ws[i]!.t0 - 1e-6) return i;
  return -1;
}

/**
 * Where the spoken word sits in a caption's text, as [start, end) in the text, or null when the words no longer
 * match the text (it was edited) or nothing is being spoken.
 */
export function spokenRange(c: Clip, local: number): [number, number] | null {
  const ws = c.caption?.words;
  const text = c.text?.content;
  if (!ws?.length || !text) return null;
  const i = wordAt(c, local);
  if (i < 0 || local > ws[i]!.t1 + 0.35) return null;
  const low = text.toLowerCase();
  let at = 0;
  for (let j = 0; j <= i; j++) {
    const w = ws[j]!.w.trim().toLowerCase();
    const k = low.indexOf(w, at);
    if (k < 0) return null;
    if (j === i) return [k, k + w.length];
    at = k + w.length;
  }
  return null;
}
