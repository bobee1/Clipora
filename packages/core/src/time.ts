export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Rounds a time to the nearest frame. */
export function toFrame(t: number, fps: number): number {
  return Math.round(t * fps) / fps;
}

/**
 * The length a clip of a file gets: cut to its last whole frame, so a 5.02 s video at 30 fps makes a 5 s clip and
 * cuts after it land on frames. Lengths under one frame are left as they are.
 */
export function wholeFrames(d: number, fps: number): number {
  if (!(fps > 0) || !(d > 0)) return d;
  const frames = Math.floor(d * fps + 1e-6);
  return frames >= 1 ? frames / fps : d;
}

export function frameIndex(t: number, fps: number): number {
  return Math.round(t * fps);
}

/** 00:12:07 style timecode: minutes, seconds, frames. Hours appear only when needed. */
export function timecode(t: number, fps: number): string {
  const total = Math.max(0, Math.round(t * fps));
  const f = total % fps;
  const s = Math.floor(total / fps);
  const sec = s % 60;
  const min = Math.floor(s / 60) % 60;
  const hr = Math.floor(s / 3600);
  const p = (n: number) => String(n).padStart(2, '0');
  return (hr ? p(hr) + ':' : '') + p(min) + ':' + p(sec) + ':' + p(f);
}

/** Short duration label like 4.2s or 1:05. */
export function shortDuration(t: number): string {
  if (t < 60) return (Math.round(t * 10) / 10).toFixed(1) + 's';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return m + ':' + String(s).padStart(2, '0');
}

let counter = 0;
export function uid(prefix = ''): string {
  counter = (counter + 1) % 1679616;
  return prefix + Date.now().toString(36) + counter.toString(36).padStart(4, '0') + Math.random().toString(36).slice(2, 6);
}

/** Deep copy of plain JSON data (projects and clips are plain JSON). */
export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
