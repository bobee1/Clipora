/**
 * Reads a finished file back for checks: its picture size, frame count, how varied the picture at `t` is, and its
 * sound as a 2 kHz mono copy. Used by the automated tests through `window.__clipora.debug.readMedia`.
 */
export async function readMedia(blob: Blob, t: number) {
  const { ALL_FORMATS, AudioBufferSink, BlobSource, EncodedPacketSink, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    const out: { w?: number; h?: number; frames?: number; sd?: number; mean?: number; grid?: number[][]; low?: number[]; secs?: number; audio?: string | null } = {};
    out.secs = await input.computeDuration();
    if (video) {
      out.w = video.displayWidth;
      out.h = video.displayHeight;
      let n = 0;
      for await (const _ of new EncodedPacketSink(video).packets()) n++;
      out.frames = n;
      const sample = await new VideoSampleSink(video).getSample(t);
      if (sample) {
        const c = new OffscreenCanvas(160, 90);
        const g = c.getContext('2d')!;
        sample.draw(g, 0, 0, 160, 90);
        sample.close();
        const d = g.getImageData(0, 0, 160, 90).data;
        let s = 0, q = 0;
        for (let i = 0; i < d.length; i += 4) {
          const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
          s += l;
          q += l * l;
        }
        // A 32 by 18 grid of pixels, for tests that compare two frames.
        const grid: number[][] = [];
        for (let gy = 0; gy < 18; gy++) for (let gx = 0; gx < 32; gx++) {
          const i = ((gy * 5 + 2) * 160 + gx * 5 + 2) * 4;
          grid.push([d[i]!, d[i + 1]!, d[i + 2]!]);
        }
        out.grid = grid;
        const m = s / (d.length / 4);
        out.mean = m;
        out.sd = Math.sqrt(q / (d.length / 4) - m * m);
      }
    }
    const audio = await input.getPrimaryAudioTrack();
    out.audio = audio ? audio.codec : null;
    if (audio) {
      const low: number[] = [];
      let acc = 0, k = 0;
      const step = Math.round(audio.sampleRate / 2000);
      for await (const { buffer } of new AudioBufferSink(audio).buffers()) {
        const L = buffer.getChannelData(0), R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
        for (let i = 0; i < L.length; i++) {
          acc += (L[i] + R[i]) / 2;
          if (++k === step) {
            low.push(acc / step);
            acc = 0;
            k = 0;
          }
        }
      }
      out.low = low;
    }
    return out;
  } finally {
    input.dispose();
  }
}
