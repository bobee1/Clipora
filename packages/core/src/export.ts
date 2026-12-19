import type { Clip, Project } from './types';
import { projectDuration } from './timeline';
import { captionClips, captionGroups } from './captions';
import { captionLanguage, languageName } from './translate';

/** Output sizes the export window offers, by short side. */
export const EXPORT_RESOLUTIONS = [
  { label: '480p', short: 480 },
  { label: '720p', short: 720 },
  { label: '1080p', short: 1080 },
  { label: '2K', short: 1440 },
  { label: '4K', short: 2160 },
] as const;

export const EXPORT_FRAME_RATES = [24, 25, 30, 50, 60] as const;

/** GIF sizes, by short side. */
export const GIF_RESOLUTIONS = [
  { label: '240p', short: 240 },
  { label: '320p', short: 320 },
  { label: '480p', short: 480 },
] as const;

export type BitrateLevel = 'lower' | 'recommended' | 'higher' | 'custom';
export const BITRATE_LEVELS: { id: BitrateLevel; label: string }[] = [
  { id: 'lower', label: 'Lower' },
  { id: 'recommended', label: 'Recommended' },
  { id: 'higher', label: 'Higher' },
  { id: 'custom', label: 'Custom' },
];

/** The bit rate Clipora suggests for a size and frame rate, in bits per second (2 to 40 Mbps). */
export function recommendedBitrate(width: number, height: number, fps: number): number {
  return Math.round(Math.min(40e6, Math.max(2e6, width * height * fps * 0.12)));
}

/** The video bit rate for a level, in bits per second. Custom is given in Mbps and kept between 0.5 and 100. */
export function videoBitrate(level: BitrateLevel, width: number, height: number, fps: number, customMbps = 10): number {
  const r = recommendedBitrate(width, height, fps);
  switch (level) {
    case 'lower':
      return Math.round(r * 0.5);
    case 'higher':
      return Math.round(Math.min(80e6, r * 1.75));
    case 'custom':
      return Math.round(Math.min(100, Math.max(0.5, customMbps || 0)) * 1e6);
    default:
      return r;
  }
}

/** Roughly how big a file of this length will be, in bytes. */
export function estimateBytes(seconds: number, videoBps: number, audioBps: number): number {
  return Math.round((Math.max(0, seconds) * (videoBps + audioBps)) / 8 * 1.02);
}

/** The cover frame's time, kept inside the video. */
export function coverTime(p: Project): number {
  const d = projectDuration(p);
  const t = p.cover?.t ?? 0;
  return Math.max(0, Math.min(t, Math.max(0, d - 1 / Math.max(1, p.fps))));
}

/** Sets the cover frame; null goes back to the first frame. A picture of the user's chosen for the cover is let go. */
export function setCover(p: Project, t: number | null): void {
  const c = { ...(p.cover ?? { t: 0 }) };
  c.t = t === null || t <= 0 ? 0 : Math.round(t * 1000) / 1000;
  delete c.mediaId;
  p.cover = c;
  tidyCover(p);
}

/** Drops a cover that is only the first frame, so projects without a cover stay as they were. */
export function tidyCover(p: Project): void {
  const c = p.cover;
  if (c && !c.t && !c.mediaId && !c.title && !c.first) delete p.cover;
}

function textClips(p: Project): Clip[] {
  return p.clips
    .filter((c) => c.kind === 'text' && c.text && c.text.content.trim())
    .sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId));
}

/** Whether the project has any text to save as captions. */
export function hasCaptions(p: Project): boolean {
  return textClips(p).length > 0;
}

/**
 * Which lines a caption file holds: one caption set (group), optionally with a second set's line under each of its
 * lines (both languages of bilingual captions in one file), or every text clip on a track that shows when no set is
 * named.
 */
export interface CaptionPick {
  group?: string;
  second?: string;
}

/** One line of a caption file, with each language on its own line of text. */
export interface CaptionCue {
  start: number;
  end: number;
  lines: string[];
}

/** A caption set as the export choices name it. */
export interface CaptionSet {
  group: string;
  lang: string;
  label: string;
  count: number;
  /** The set this one was translated from, or one translated from it: the other half of bilingual captions. */
  partner?: string;
}

const tidyText = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

/** The caption sets of a project, oldest first, each named by its language ("English captions"). */
export function captionSets(p: Project): CaptionSet[] {
  const groups = captionGroups(p);
  const sets = groups.map((g) => {
    const lines = captionClips(p, g);
    const lang = captionLanguage(p, g);
    const from = lines.find((c) => c.caption?.from)?.caption?.from;
    const child = groups.find((o) => o !== g && captionClips(p, o).some((c) => c.caption?.from === g));
    return { group: g, lang, label: `${languageName(lang)} captions`, count: lines.length, partner: from && groups.includes(from) ? from : child };
  });
  // Two sets in one language get numbers.
  for (const s of sets) {
    const same = sets.filter((o) => o.label === s.label);
    if (same.length > 1) same.forEach((o, i) => (o.label = `${languageName(o.lang)} captions ${i + 1}`));
  }
  return sets;
}

/** The lines a caption file holds, in time order, for a pick (see CaptionPick). */
export function captionCues(p: Project, pick: CaptionPick = {}): CaptionCue[] {
  const hidden = new Set(p.tracks.filter((t) => t.hidden).map((t) => t.id));
  const src = pick.group ? captionClips(p, pick.group) : textClips(p).filter((c) => !hidden.has(c.trackId));
  const second = pick.second && pick.second !== pick.group ? captionClips(p, pick.second) : [];
  const cues: CaptionCue[] = [];
  for (const c of src) {
    const text = tidyText(c.text?.content ?? '');
    const start = Math.max(0, c.start);
    const end = c.start + c.duration;
    if (!text || end - start < 0.001) continue;
    const lines = [text];
    if (second.length) {
      let best: Clip | undefined;
      let most = 0;
      for (const o of second) {
        const overlap = Math.min(end, o.start + o.duration) - Math.max(start, o.start);
        if (overlap > most) {
          most = overlap;
          best = o;
        }
      }
      const t2 = best ? tidyText(best.text?.content ?? '').replace(/\n/g, ' ') : '';
      if (t2) lines.push(t2);
    }
    cues.push({ start, end, lines });
  }
  return cues.sort((a, b) => a.start - b.start);
}

function stamp(t: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1000, 3)}`;
}

// An arrow inside a line would read as a new time line.
const noArrow = (s: string) => s.replace(/-->/g, '->');

/** Captions as SubRip (.srt), in time order: every shown text clip, or the lines of a pick. */
export function captionsSrt(p: Project, pick: CaptionPick = {}): string {
  return captionCues(p, pick)
    .map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${noArrow(c.lines.join('\n'))}\n`)
    .join('\n');
}

// WebVTT reads & and < as markup; > is fine on its own.
const vttText = (s: string) => noArrow(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Captions as WebVTT (.vtt), with the language in the header when the pick is one caption set. */
export function captionsVtt(p: Project, pick: CaptionPick = {}): string {
  const lang = pick.group && !pick.second ? captionLanguage(p, pick.group) : '';
  return (
    'WEBVTT\n' +
    (lang ? `Kind: captions\nLanguage: ${lang}\n` : '') +
    '\n' +
    captionCues(p, pick)
      .map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${vttText(c.lines.join('\n'))}\n`)
      .join('\n')
  );
}

/** Captions as plain text: one line each in time order, or with both languages, a pair of lines each. */
export function captionsText(p: Project, pick: CaptionPick = {}): string {
  const cues = captionCues(p, pick);
  const two = cues.some((c) => c.lines.length > 1);
  return cues.map((c) => c.lines.map((l) => l.replace(/\s*\n\s*/g, ' ')).join('\n')).join(two ? '\n\n' : '\n') + '\n';
}
