import type { Clip, Project } from './types';
import { projectDuration } from './timeline';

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

function stamp(t: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1000, 3)}`;
}

/** Every text clip as SubRip (.srt) captions, in time order. */
export function captionsSrt(p: Project): string {
  return textClips(p)
    .map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.start + c.duration, ',')}\n${c.text!.content.trim()}\n`)
    .join('\n');
}

/** Every text clip as WebVTT (.vtt) captions. */
export function captionsVtt(p: Project): string {
  return (
    'WEBVTT\n\n' +
    textClips(p)
      .map((c) => `${stamp(c.start, '.')} --> ${stamp(c.start + c.duration, '.')}\n${c.text!.content.trim()}\n`)
      .join('\n')
  );
}

/** Every text clip as plain text, one per line, in time order. */
export function captionsText(p: Project): string {
  return textClips(p)
    .map((c) => c.text!.content.trim().replace(/\s*\n\s*/g, ' '))
    .join('\n') + '\n';
}
