import { fitToLoops, PIC_RATE_MAX, PIC_RATE_MIN, picRate, trimClip, clipById, type Clip } from '@clipora/core';
import { edit, useEditor } from '../state/editor';
import { getMedia, mediaDuration } from '../media/library';
import { SliderField } from './controls';
import { withClip } from './kf';

/** Settings of a clip whose picture is animated (GIF, WebP, APNG): loop or play once, speed, and fit to loops. */
export function AnimatedPicSection({ c }: { c: Clip }) {
  useEditor((s) => s.mediaVersion);
  const m = getMedia(c.mediaId);
  const anim = m?.asset.anim;
  if (c.kind !== 'image' || !anim || !m?.anim) return null;
  const rate = picRate(c);
  const once = !!c.picPlay?.once;
  const loops = (c.duration * rate) / anim.duration;
  const setPlay = (fn: (p: NonNullable<Clip['picPlay']>) => void) =>
    withClip(c.id, (cc) => {
      const p = { ...(cc.picPlay ?? {}) };
      fn(p);
      if (p.rate === 1) delete p.rate;
      if (!p.once) delete p.once;
      cc.picPlay = Object.keys(p).length ? p : undefined;
      if (!cc.picPlay) delete cc.picPlay;
    });
  const fit = (n: number) =>
    edit((d) => {
      const cc = clipById(d, c.id);
      if (cc) trimClip(d, cc.id, 'end', cc.start + fitToLoops(cc, anim.duration, n), mediaDuration);
    });
  return (
    <div className="insp-section" data-testid="animated-pic">
      <h4>Animated picture</h4>
      <p className="art-hint">
        {anim.frames} frames, {anim.duration.toFixed(2)} s a loop. {once ? 'Plays once, then holds its last frame.' : `About ${loops < 10 ? loops.toFixed(1) : Math.round(loops)} loops in this clip.`}
      </p>
      <div className="seg" role="group" aria-label="Animation playback">
        <button aria-pressed={!once} className={!once ? 'on' : ''} onClick={() => edit(setPlay((p) => delete p.once))}>
          Loop
        </button>
        <button aria-pressed={once} className={once ? 'on' : ''} onClick={() => edit(setPlay((p) => (p.once = true)))}>
          Play once
        </button>
      </div>
      <SliderField
        label="Animation speed"
        value={rate}
        min={PIC_RATE_MIN}
        max={PIC_RATE_MAX}
        step={0.05}
        decimals={2}
        suffix="x"
        apply={(d, v) => setPlay((p) => (p.rate = Math.round(v * 100) / 100))(d)}
      />
      <div className="art-row">
        <button className="btn" onClick={() => fit(1)}>
          Fit to one loop
        </button>
        {!once && (
          <button className="btn" onClick={() => fit(Math.max(1, Math.round(loops)))}>
            Fit to whole loops
          </button>
        )}
      </div>
    </div>
  );
}
