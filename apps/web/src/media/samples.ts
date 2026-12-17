import { encodeMp4, canExport } from '../export/encode';
import { SAMPLE_RATE } from './library';

/** Sample media made on the device, so the editor can be tried without the user's own files. */

const SCENES = [
  { name: 'Ocean sample', sky: ['#0b3a5c', '#2a8fbf'], sea: '#0e5a7a', sun: '#ffe9a8', label: 'OCEAN' },
  { name: 'Sunset sample', sky: ['#3a1440', '#ff7a4d'], sea: '#2a1030', sun: '#ffd27a', label: 'SUNSET' },
  { name: 'Forest sample', sky: ['#0f2b1d', '#6fb37a'], sea: '#163d26', sun: '#f4ffcf', label: 'FOREST' },
] as const;

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function drawScene(x: Ctx, W: number, H: number, t: number, i: number): void {
  const sc = SCENES[i]!;
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, sc.sky[0]);
  g.addColorStop(1, sc.sky[1]);
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  const sy = H * 0.55 - Math.sin(t * 0.6) * H * 0.08;
  x.fillStyle = sc.sun;
  x.globalAlpha = 0.9;
  x.beginPath();
  x.arc(W * (0.3 + 0.08 * i) + t * W * 0.03, sy, H * 0.13, 0, Math.PI * 2);
  x.fill();
  x.globalAlpha = 1;
  for (let l = 0; l < 4; l++) {
    x.fillStyle = sc.sea;
    x.globalAlpha = 0.55 + l * 0.15;
    x.beginPath();
    const base = H * (0.62 + l * 0.1);
    x.moveTo(0, H);
    for (let xx = 0; xx <= W; xx += 16) x.lineTo(xx, base + Math.sin(xx * 0.012 + t * (1.2 + l * 0.5) + l) * H * 0.025);
    x.lineTo(W, H);
    x.fill();
  }
  x.globalAlpha = 1;
  for (let k = 0; k < 14; k++) {
    const px = (k * 137 + t * 40 * (1 + (k % 3))) % W;
    const py = H * 0.1 + ((k * 53) % Math.round(H * 0.4));
    x.fillStyle = 'rgba(255,255,255,.5)';
    x.beginPath();
    x.arc(px, py, 1.5 + (k % 3), 0, Math.PI * 2);
    x.fill();
  }
  x.fillStyle = 'rgba(255,255,255,.92)';
  x.font = `800 ${Math.round(H * 0.12)}px Montserrat, Inter, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(sc.label, W / 2, H * 0.3);
  x.font = `500 ${Math.round(H * 0.04)}px Inter, sans-serif`;
  x.fillText('sample clip · ' + t.toFixed(1) + 's', W / 2, H * 0.3 + H * 0.1);
}

function synth(secs: number, base: number): AudioBuffer {
  const n = Math.ceil(secs * SAMPLE_RATE);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const chords = [
    [0, 4, 7],
    [-3, 0, 4],
    [5, 9, 12],
    [2, 5, 9],
  ];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const bar = Math.floor(t / 2) % 4;
    const lt = t % 2;
    const env = Math.min(1, lt * 4) * Math.exp(-lt * 0.6);
    let s = 0;
    for (const k of chords[bar]!) {
      const f = base * 2 ** (k / 12);
      s += Math.sin(2 * Math.PI * f * t) * 0.12 + Math.sin(4 * Math.PI * f * t) * 0.03;
    }
    const beat = t % 0.5;
    const kick = Math.sin(2 * Math.PI * (60 + 90 * Math.exp(-beat * 30)) * beat) * Math.exp(-beat * 12) * 0.35;
    const hat = rnd() * Math.exp(-((t + 0.25) % 0.5) * 60) * 0.06;
    const v = s * env + kick + hat;
    L[i] = v * (1 + 0.15 * Math.sin(t));
    R[i] = v * (1 - 0.15 * Math.sin(t));
  }
  const b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
  b.copyToChannel(L, 0);
  b.copyToChannel(R, 1);
  return b;
}

/** A 16-bit stereo WAV file of a buffer, at the buffer's own sample rate. */
export function wav(b: AudioBuffer): ArrayBuffer {
  const n = b.length;
  const rate = b.sampleRate;
  const buf = new ArrayBuffer(44 + n * 4);
  const d = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((ch, i) => d.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF');
  d.setUint32(4, 36 + n * 4, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 2, true);
  d.setUint32(24, rate, true);
  d.setUint32(28, rate * 4, true);
  d.setUint16(32, 4, true);
  d.setUint16(34, 16, true);
  w(36, 'data');
  d.setUint32(40, n * 4, true);
  const L = b.getChannelData(0);
  const R = b.numberOfChannels > 1 ? b.getChannelData(1) : L;
  let o = 44;
  for (let i = 0; i < n; i++) {
    d.setInt16(o, Math.max(-1, Math.min(1, L[i]!)) * 32767, true);
    d.setInt16(o + 2, Math.max(-1, Math.min(1, R[i]!)) * 32767, true);
    o += 4;
  }
  return buf;
}

export function sampleMusic(): File {
  return new File([wav(synth(16, 220))], 'Sample music.wav', { type: 'audio/wav' });
}

// The sample clips take a few seconds to make, so the first set made is kept in the browser's cache and the
// sample project opens at once after that. Bump the version when the scenes change.
const SAMPLE_CACHE = 'clipora-samples-v1';
const NAMES = [...SCENES.map((s) => s.name), 'Sample music'];

async function cachedSamples(): Promise<File[] | null> {
  try {
    if (!('caches' in window)) return null;
    const c = await caches.open(SAMPLE_CACHE);
    const out: File[] = [];
    for (const n of NAMES) {
      const r = await c.match('/clipora-sample/' + encodeURIComponent(n));
      if (!r) return null;
      const b = await r.blob();
      const type = r.headers.get('content-type') ?? b.type;
      const ext = type.includes('mp4') ? '.mp4' : type.includes('png') ? '.png' : '.wav';
      out.push(new File([b], n + ext, { type }));
    }
    return out;
  } catch {
    return null;
  }
}

async function keepSamples(files: File[]): Promise<void> {
  try {
    if (!('caches' in window)) return;
    const c = await caches.open(SAMPLE_CACHE);
    await Promise.all(
      files.map((f) => c.put('/clipora-sample/' + encodeURIComponent(f.name.replace(/\.[^.]+$/, '')), new Response(f, { headers: { 'content-type': f.type } }))),
    );
  } catch {
    // no cache here (private window, sandboxed page): the clips are just made again next time
  }
}

/** Three short 1280x720 clips (the first with sound) and a music bed, from the cache when made before. */
export async function makeSampleFiles(onProgress?: (n: number) => void): Promise<File[]> {
  const kept = await cachedSamples();
  if (kept) return kept;
  const files = await makeFreshSamples(onProgress);
  // only a full set of videos is worth keeping; stills are quick and the browser may gain video later
  if (files.every((f) => f.type !== 'image/png')) await keepSamples(files);
  return files;
}

async function makeFreshSamples(onProgress?: (n: number) => void): Promise<File[]> {
  await document.fonts?.ready;
  const files: File[] = [];
  for (let i = 0; i < SCENES.length; i++) {
    const sc = SCENES[i]!;
    if (canExport()) {
      const r = await encodeMp4({
        width: 1280,
        height: 720,
        fps: 30,
        frameCount: 150,
        audio: i === 0 ? synth(5, 330) : null,
        draw: (ctx, _f, t) => drawScene(ctx, 1280, 720, t, i),
        onProgress: (f) => onProgress?.((i + f) / SCENES.length),
      });
      files.push(new File([r.blob], sc.name + '.mp4', { type: 'video/mp4' }));
    } else {
      const c = new OffscreenCanvas(1280, 720);
      drawScene(c.getContext('2d')!, 1280, 720, 1, i);
      const b = await c.convertToBlob({ type: 'image/png' });
      files.push(new File([b], sc.name + '.png', { type: 'image/png' }));
    }
  }
  files.push(sampleMusic());
  return files;
}
