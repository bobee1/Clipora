/**
 * Upscale: sharper enlarging for a video or photo that is drawn bigger than it is, such as a small clip in a full HD
 * project or a photo zoomed in. Says how much larger the clip is drawn now, so it's clear when the switch helps.
 */
import { setUpscale, setUpscaleSharpness, UPSCALE_MIN_FACTOR, upscaleFactor, type Clip } from '@clipora/core';
import { baseSize } from '../engine/compositor';
import { upscaleOnGpu } from '../engine/upscale';
import { getMedia } from '../media/library';
import { edit, useEditor } from '../state/editor';
import { SliderField } from './controls';
import { withClip } from './kf';
import { Switch } from './MotionPanel';

const pct = { toDisplay: (v: number) => v * 100, fromDisplay: (v: number) => v / 100, suffix: '%' };

export function UpscaleSection({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  useEditor((s) => s.mediaVersion);
  const a = getMedia(c.mediaId)?.asset;
  const srcW = a?.width ? Math.round(a.width * (c.crop?.w ?? 1)) : 0;
  const srcH = a?.height ? Math.round(a.height * (c.crop?.h ?? 1)) : 0;
  const b = baseSize(project, c, a && a.width && a.height ? { w: a.width, h: a.height } : null);
  const scale = Math.max(0, c.transform.scale.value);
  const outW = Math.round(b.w * scale), outH = Math.round(b.h * scale);
  const f = upscaleFactor(srcW, srcH, outW, outH);
  const u = c.upscale;
  return (
    <div className="insp-section upscale-section" data-testid="upscale">
      <h4>
        <span className="h4-title">Upscale</span>
      </h4>
      <div className="field switch-field">
        <span>Sharp upscale</span>
        <Switch on={!!u} label="Sharp upscale" onClick={() => edit(withClip(c.id, (cc) => void setUpscale(cc, !u)))} />
      </div>
      {srcW > 0 && (
        <p className="kf-hint" data-testid="upscale-size">
          {f >= UPSCALE_MIN_FACTOR
            ? `This ${srcW} × ${srcH} picture is shown at ${outW} × ${outH} in the export, ${f.toFixed(1)} times its size.`
            : `This ${srcW} × ${srcH} picture is shown at its own size or smaller, so upscale changes nothing until it's zoomed in.`}
        </p>
      )}
      {!upscaleOnGpu() && <p className="kf-hint">This browser can't run the upscale (it has no WebGL2), so the clip is stretched as usual.</p>}
      {u ? (
        <SliderField label="Sharpness" value={u.sharpness} min={0} max={1} step={0.01} {...pct} apply={(d, v) => withClip(c.id, (cc) => void setUpscaleSharpness(cc, v))(d)} />
      ) : (
        <p className="kf-hint">Enlarges a small or zoomed-in picture with crisp edges instead of a soft stretch.</p>
      )}
    </div>
  );
}
