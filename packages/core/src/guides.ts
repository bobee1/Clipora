/**
 * Preview guides: a grid to line things up, and safe zones that show where a social app's own buttons, captions and
 * bars sit over a vertical video, so titles and faces can stay clear of them. Guides only show in the preview; they
 * are never part of an export. Each zone's covered areas are approximate: apps change their layouts now and then.
 */

export type GridGuide = 'off' | 'thirds' | 'center' | 'both';
export type SafeZoneId = 'off' | 'tiktok' | 'reels' | 'shorts' | 'broadcast';

/** A part of the frame, in shares of its width and height. */
export interface GuideRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** What sits there, in a few words. */
  label?: string;
}

export interface SafeZone {
  id: Exclude<SafeZoneId, 'off'>;
  label: string;
  /** The frame shape the zone is made for, as width / height. */
  aspect: number;
  /** Parts of the frame the app covers. */
  covered: GuideRect[];
  /** Broadcast-style inner frames (action and title safe) instead of covered parts. */
  frames?: GuideRect[];
}

export const GRID_GUIDES: { id: GridGuide; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'thirds', label: 'Thirds' },
  { id: 'center', label: 'Centre' },
  { id: 'both', label: 'Both' },
];

export const SAFE_ZONES: SafeZone[] = [
  {
    id: 'tiktok',
    label: 'TikTok',
    aspect: 9 / 16,
    covered: [
      { x: 0, y: 0, w: 1, h: 0.075, label: 'Top tabs' },
      { x: 0.87, y: 0.36, w: 0.13, h: 0.44, label: 'Buttons' },
      { x: 0, y: 0.8, w: 1, h: 0.2, label: 'Caption and sound' },
    ],
  },
  {
    id: 'reels',
    label: 'Instagram Reels',
    aspect: 9 / 16,
    covered: [
      { x: 0, y: 0, w: 1, h: 0.07, label: 'Top bar' },
      { x: 0.88, y: 0.46, w: 0.12, h: 0.36, label: 'Buttons' },
      { x: 0, y: 0.82, w: 1, h: 0.18, label: 'Caption and account' },
    ],
  },
  {
    id: 'shorts',
    label: 'YouTube Shorts',
    aspect: 9 / 16,
    covered: [
      { x: 0, y: 0, w: 1, h: 0.06, label: 'Top bar' },
      { x: 0.87, y: 0.42, w: 0.13, h: 0.4, label: 'Buttons' },
      { x: 0, y: 0.78, w: 1, h: 0.22, label: 'Title and channel' },
    ],
  },
  {
    id: 'broadcast',
    label: 'Broadcast safe',
    aspect: 16 / 9,
    covered: [],
    frames: [
      { x: 0.035, y: 0.035, w: 0.93, h: 0.93, label: 'Action safe' },
      { x: 0.05, y: 0.05, w: 0.9, h: 0.9, label: 'Title safe' },
    ],
  },
];

export function safeZone(id: SafeZoneId): SafeZone | null {
  return SAFE_ZONES.find((z) => z.id === id) ?? null;
}

/** Lines of a grid guide, as shares across (x) and down (y). */
export function gridLines(g: GridGuide): { x: number[]; y: number[] } {
  const x: number[] = [];
  const y: number[] = [];
  if (g === 'thirds' || g === 'both') x.push(1 / 3, 2 / 3), y.push(1 / 3, 2 / 3);
  if (g === 'center' || g === 'both') x.push(0.5), y.push(0.5);
  return { x, y };
}

/** The largest box of the frame that no covered part overlaps, for a zone made of edge strips and side buttons. */
export function clearArea(z: SafeZone): GuideRect {
  if (z.frames?.length) return z.frames[z.frames.length - 1]!;
  let top = 0;
  let bottom = 1;
  let right = 1;
  let left = 0;
  for (const r of z.covered) {
    if (r.w >= 0.99 && r.y <= 0.001) top = Math.max(top, r.y + r.h);
    else if (r.w >= 0.99 && r.y + r.h >= 0.999) bottom = Math.min(bottom, r.y);
    else if (r.x + r.w >= 0.999) right = Math.min(right, r.x);
    else if (r.x <= 0.001) left = Math.max(left, r.x + r.w);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** True when a box (shares of the frame) overlaps any covered part of the zone. */
export function underCover(z: SafeZone, b: GuideRect): boolean {
  return z.covered.some((r) => b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y);
}

/** True when the frame's shape is the one the zone is made for (within 2%). */
export function zoneFits(z: SafeZone, width: number, height: number): boolean {
  return Math.abs(width / height / z.aspect - 1) < 0.02;
}

/** A file name for a saved still: the project's name and the time, like "Trip 00-01-12.png". */
export function stillName(project: string, t: number, ext = 'png'): string {
  const cs = Math.max(0, Math.floor(t * 100 + 1e-6));
  const s = Math.floor(cs / 100);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const f = cs % 100;
  const two = (n: number) => String(n).padStart(2, '0');
  const base = (project.trim() || 'Clipora').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  return `${base} ${hh ? two(hh) + '-' : ''}${two(mm)}-${two(ss)}.${two(f)}.${ext}`;
}
