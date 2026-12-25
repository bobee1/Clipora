import { clearKeyMarks, toggleKeyMark, useKeySelection } from '../state/keyClipboard';
import { useProcessJob, useStabilizeJob } from '../state/motionActions';
import { pausesOf, useSilences } from '../state/silenceActions';
import { memo, useMemo, useRef, useState } from 'react';
import { ANIMATED_PROPS, animById, beatTimes, curveById, sourceTime, voiceById, clipById, filterById, inOutSeconds, clipKeyTimes, getAnimated, hasKeys, moveKey, setAnimated, shortDuration, valueAt, addVolumeKey, lineToVolume, volumeSnapDb, offsetVolume, removeKey, setKey, volumeLabel, volumeLinePath, volumeToLine, VOL_DB_FLOOR, VOL_DB_TOP, fadeFromHandle, fadeLabel, type Animated, type Clip, type Track } from '@clipora/core';
import { getMedia, soundMediaId, soundShift } from '../media/library';
import { beginGesture, edit, editor, endGesture, gestureUpdate, getPlayhead, useEditor } from '../state/editor';
import { player } from '../engine/player';
import { duckAmountFor, duckGainAt, duckGains } from '../engine/ducking';
import { stickerById } from '../stickers/library';
import { StickerCanvas } from './StickersPanel';
import { IconAdjust, IconCompound, IconEffects, IconFilter, IconFreeze, IconMute, IconReverse, IconSpeed, IconSticker, IconVisualizer, IconText } from './icons';
import { useReverseJob } from '../state/timelineActions';
import { useCutoutJob } from '../state/cutoutActions';

/**
 * A finger on a keyframe, volume line, fade or beat of a clip that isn't picked: it may be panning the timeline, so
 * the mark leaves it to the clip, which picks itself on a tap. On a picked clip the marks take the finger as usual.
 */
function unpickedTouch(e: React.PointerEvent): boolean {
  return e.pointerType === 'touch' && !(e.target as HTMLElement).closest?.('.clip')?.classList.contains('sel');
}
import { editCompound } from '../state/compoundActions';

/**
 * A compound clip's contents in small: a lane per track inside, with a bar for each clip in the part it shows,
 * coloured by kind.
 */
function CompoundStrip({ clip, zoom }: { clip: Clip; zoom: number }) {
  const inner = clip.compound;
  if (!inner) return null;
  const a = clip.inPoint;
  const b = clip.inPoint + clip.duration;
  const lanes = inner.tracks.filter((t) => inner.clips.some((x) => x.trackId === t.id));
  return (
    <div className="cmp-strip" data-testid="compound-strip" aria-hidden="true">
      {lanes.map((t) => (
        <div key={t.id} className="cmp-lane">
          {inner.clips
            .filter((x) => x.trackId === t.id && x.start < b && x.start + x.duration > a)
            .map((x) => (
              <span key={x.id} className={'cmp-bit ' + x.kind} style={{ left: (x.start - a) * zoom, width: Math.max(2, x.duration * zoom - 1) }} />
            ))}
        </div>
      ))}
    </div>
  );
}

/** A speed as CapCut-style text: 2x, 0.5x, 1.25x. */
export const speedLabel = (s: number) => `${s >= 10 ? Math.round(s) : +s.toFixed(2)}×`;

export interface ClipViewProps {
  clip: Clip;
  track: Track;
  zoom: number;
  y: number;
  h: number;
  selected: boolean;
  dragging: boolean;
  /** Visible horizontal range of the timeline, in pixels, for drawing only the film-strip tiles on screen. */
  viewL: number;
  viewR: number;
  onPointerDown: (e: React.PointerEvent, clip: Clip, part: 'body' | 'l' | 'r') => void;
}

function Filmstrip({ clip, w, h, left, viewL, viewR }: { clip: Clip; w: number; h: number; left: number; viewL: number; viewR: number }) {
  const m = getMedia(clip.mediaId);
  const s = m?.strip;
  if (!s) {
    return m?.poster ? <div className="clip-strip" style={{ backgroundImage: `url(${m.poster})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x', opacity: 0.85 }} /> : null;
  }
  const tileW = (s.frameW * h) / s.frameH;
  const n = Math.ceil(w / tileW);
  const from = Math.max(0, Math.floor((viewL - left) / tileW) - 1);
  const to = Math.min(n, Math.ceil((viewR - left) / tileW) + 1);
  const srcDur = m.asset.duration || 1;
  const tiles = [];
  for (let i = from; i < to; i++) {
    const tl = ((i + 0.5) * tileW) / (w / clip.duration);
    const src = sourceTime(clip, clip.start + tl);
    const idx = Math.max(0, Math.min(s.frames - 1, Math.floor((src / srcDur) * s.frames)));
    tiles.push(
      <div
        key={i}
        className="tile"
        style={{
          left: i * tileW,
          width: tileW,
          backgroundImage: `url(${s.url})`,
          backgroundSize: `${s.frames * tileW}px ${h}px`,
          backgroundPosition: `${-idx * tileW}px 0`,
        }}
      />,
    );
  }
  return <div className="clip-strip">{tiles}</div>;
}

/** The ducking gain along a clip, read again whenever the project changes, since other clips decide it. */
function useDuck(clip: Clip): Float32Array | null {
  // Only a ducking clip follows every project change.
  const project = useEditor((s) => (clip.duck ? s.project : null));
  const mv = useEditor((s) => s.mediaVersion);
  return useMemo(() => {
    if (!clip.duck || !project) return null;
    const a = duckAmountFor(project, clip, clip.start, clip.duration);
    return a ? duckGains(a, clip.duck.db) : null;
  }, [project, clip, mv]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Waveform({ clip, height, color }: { clip: Clip; height: string; color: string }) {
  const m = getMedia(soundMediaId(clip));
  const peaks = m?.peaks;
  const shift = soundShift(clip);
  const duck = useDuck(clip);
  const duckLine = useMemo(() => {
    if (!duck) return '';
    const n = Math.min(1500, Math.max(2, Math.round(clip.duration * 40)));
    let d = '';
    for (let i = 0; i <= n; i++) {
      const tl = (clip.duration * i) / n;
      d += `${i ? ' L' : 'M'}${tl.toFixed(3)} ${(0.06 + 0.5 * (1 - duckGainAt(duck, tl))).toFixed(3)}`;
    }
    return d;
  }, [duck, clip.duration]);
  const path = useMemo(() => {
    if (!peaks) return '';
    const n = Math.min(1500, Math.max(2, Math.round(clip.duration * 40)));
    const vol = hasKeys(clip.volume) ? 1 : Math.min(1.6, clip.volume.value);
    let top = `M0 0.5`;
    let bottom = '';
    for (let i = 0; i <= n; i++) {
      const tl = (clip.duration * i) / n;
      const src = sourceTime(clip, clip.start + tl) + shift;
      const pi = Math.min(peaks.length - 1, Math.max(0, Math.floor(src * 100)));
      let a = peaks[pi]! * vol * (hasKeys(clip.volume) ? valueAt(clip.volume, tl) : 1);
      if (clip.fadeIn > 0 && tl < clip.fadeIn) a *= tl / clip.fadeIn;
      if (clip.fadeOut > 0 && clip.duration - tl < clip.fadeOut) a *= (clip.duration - tl) / clip.fadeOut;
      if (duck) a *= duckGainAt(duck, tl);
      const v = Math.min(0.5, a * 0.5);
      top += ` L${tl.toFixed(3)} ${(0.5 - v).toFixed(3)}`;
      bottom = ` L${tl.toFixed(3)} ${(0.5 + v).toFixed(3)}` + bottom;
    }
    return top + bottom + ' Z';
  }, [peaks, shift, clip.start, clip.duration, clip.inPoint, clip.speed, clip.speedCurve, clip.volume, clip.fadeIn, clip.fadeOut, duck]);
  if (!peaks) return null;
  return (
    <svg className="clip-wave" style={{ height }} viewBox={`0 0 ${clip.duration} 1`} preserveAspectRatio="none" aria-hidden="true">
      <path d={path} fill={color} />
      {duckLine && <path className="duck-line" data-testid="duck-line" d={duckLine} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

/** While its Remove silences panel is open, the pauses that would be cut, as striped bands on the clip. */
function PauseMarks({ clip, zoom }: { clip: Clip; zoom: number }) {
  const on = useSilences((s) => s.showing === clip.id);
  const minPause = useSilences((s) => s.minPause);
  const keep = useSilences((s) => s.keep);
  if (!on || clip.muted) return null;
  const pauses = pausesOf(clip, { minPause, keep, showing: null });
  if (!pauses?.length) return null;
  return (
    <>
      {pauses.map(([s, e], i) => (
        <div key={i} className="pause-mark" data-testid="pause-mark" style={{ left: (s - clip.start) * zoom, width: Math.max(1, (e - s) * zoom) }} />
      ))}
    </>
  );
}

/** Keyframe marks on a selected clip. Click one to move the playhead to it; drag it to retime it. */
function KeyMarks({ clip, zoom, locked }: { clip: Clip; zoom: number; locked: boolean }) {
  const times = clipKeyTimes(clip);
  const chosen = useKeySelection();
  if (!times.length) return null;
  const isOn = (t: number) => chosen.clipId === clip.id && chosen.times.some((x) => Math.abs(x - t) < 1e-6);
  const down = (e: React.PointerEvent, t0: number) => {
    if (e.button !== 0 || unpickedTouch(e)) return;
    e.stopPropagation();
    e.preventDefault();
    // Shift-click chooses marks to copy; a plain click starts afresh.
    if (e.shiftKey) {
      toggleKeyMark(clip.id, t0);
      return;
    }
    clearKeyMarks();
    const x0 = e.clientX;
    let moved = false;
    let last = t0;
    const fps = editor.get().project.fps;
    const move = (ev: PointerEvent) => {
      if (locked) return;
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 3) return;
      if (!moved) {
        moved = true;
        beginGesture();
      }
      const to = Math.min(clip.duration, Math.max(0, Math.round((t0 + dx / zoom) * fps) / fps));
      if (to === last) return;
      last = to;
      gestureUpdate((d) => {
        const c = clipById(d, clip.id);
        if (!c) return false;
        for (const prop of ANIMATED_PROPS) setAnimated(c, prop, moveKey(getAnimated(c, prop), t0, to));
      });
      player.seek(clip.start + to);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) endGesture();
      else {
        player.pause();
        player.seek(clip.start + t0);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="clip-kfs">
      {times.map((t) => (
        <div
          key={t}
          className={'clip-kf' + (isOn(t) ? ' on' : '')}
          aria-pressed={isOn(t)}
          style={{ left: Math.min(Math.max(t * zoom, 7), clip.duration * zoom - 7) }}
          data-kf={t.toFixed(3)}
          title={`Keyframe at ${t.toFixed(2)}s. Click to go there, drag to move it, Shift-click to choose it for copying.`}
          onPointerDown={(e) => down(e, t)}
        />
      ))}
    </div>
  );
}

function Fades({ clip, zoom }: { clip: Clip; zoom: number }) {
  return (
    <>
      {clip.fadeIn > 0 && (
        <svg className="fade-mark" style={{ left: 0, width: clip.fadeIn * zoom }} viewBox="0 0 1 1" preserveAspectRatio="none">
          <path d="M0 0 L1 0 L0 1 Z" fill="rgba(0,0,0,.35)" />
        </svg>
      )}
      {clip.fadeOut > 0 && (
        <svg className="fade-mark" style={{ right: 0, width: clip.fadeOut * zoom }} viewBox="0 0 1 1" preserveAspectRatio="none">
          <path d="M0 0 L1 0 L1 1 Z" fill="rgba(0,0,0,.35)" />
        </svg>
      )}
    </>
  );
}

/**
 * The volume line across a clip's sound: drag it up or down to set the volume (in decibels, snapping to 100%), and on a
 * clip with volume keyframes the whole line moves together. Each key is a dot on the line that drags up and down on its
 * own. Double-click the line to add a key there, double-click a dot to take it away. Arrow keys move it by 1 dB. The
 * line takes the pointer only once its clip is selected, so a first press still picks up and moves the clip.
 */
function VolumeLine({ clip, zoom, locked, height, selected }: { clip: Clip; zoom: number; locked: boolean; height: string; selected: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; text: string } | null>(null);
  const a = clip.volume;
  const keyed = hasKeys(a);
  const fps = editor.get().project.fps;
  const frac = (clientY: number) => {
    const b = wrap.current!.getBoundingClientRect();
    return 1 - (clientY - b.top) / Math.max(1, b.height);
  };
  const timeAt = (clientX: number) => {
    const b = wrap.current!.getBoundingClientRect();
    return Math.min(clip.duration, Math.max(0, Math.round(((clientX - b.left) / zoom) * fps) / fps));
  };
  const drag = (e: React.PointerEvent, keyT: number | null) => {
    if (e.button !== 0 || e.detail > 1 || unpickedTouch(e)) return;
    e.stopPropagation();
    e.preventDefault();
    if (!editor.get().selection.includes(clip.id)) editor.set({ selection: [clip.id] });
    if (locked) return;
    const y0 = e.clientY;
    const f0 = frac(y0);
    const a0: Animated = JSON.parse(JSON.stringify(a));
    const tipX = e.clientX - wrap.current!.getBoundingClientRect().left;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - y0) < 2) return;
      if (!moved) {
        moved = true;
        beginGesture();
      }
      const f = frac(ev.clientY);
      const snap = volumeSnapDb(wrap.current!.getBoundingClientRect().height);
      let next: Animated;
      if (keyT !== null) next = setKey(a0, keyT, lineToVolume(f, snap));
      else if (hasKeys(a0)) next = offsetVolume(a0, (Math.max(0, Math.min(1, f)) - Math.max(0, Math.min(1, f0))) * (VOL_DB_TOP - VOL_DB_FLOOR));
      else next = { value: lineToVolume(f, snap) };
      gestureUpdate((d) => {
        const c = clipById(d, clip.id);
        if (!c) return false;
        c.volume = next;
      });
      setTip({ x: tipX, text: volumeLabel(keyT !== null ? valueAt(next, keyT) : hasKeys(next) ? valueAt(next, timeAt(ev.clientX)) : next.value) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) endGesture();
      setTip(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  // The fade handles: drag sideways from a top corner of the sound to fade it in or out.
  const dragFade = (e: React.PointerEvent, which: 'in' | 'out') => {
    if (e.button !== 0 || e.detail > 1 || unpickedTouch(e)) return;
    e.stopPropagation();
    e.preventDefault();
    if (locked) return;
    const x0 = e.clientX;
    const v0 = which === 'in' ? clip.fadeIn : clip.fadeOut;
    const tipX = which === 'in' ? clip.fadeIn * zoom : (clip.duration - clip.fadeOut) * zoom;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 2) return;
      if (!moved) {
        moved = true;
        beginGesture();
      }
      const dx = (ev.clientX - x0) / zoom;
      const v = fadeFromHandle(clip, which, which === 'in' ? v0 + dx : v0 - dx, fps);
      gestureUpdate((d) => {
        const c = clipById(d, clip.id);
        if (!c) return false;
        if (which === 'in') c.fadeIn = v;
        else c.fadeOut = v;
      });
      setTip({ x: which === 'in' ? v * zoom : (clip.duration - v) * zoom, text: fadeLabel(which, v) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) endGesture();
      setTip(null);
    };
    setTip({ x: tipX, text: fadeLabel(which, v0) });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const setFade = (which: 'in' | 'out', secs: number) =>
    edit((d) => {
      const c = clipById(d, clip.id);
      if (!c) return false;
      const v = fadeFromHandle(c, which, secs, fps);
      if ((which === 'in' ? c.fadeIn : c.fadeOut) === v) return false;
      if (which === 'in') c.fadeIn = v;
      else c.fadeOut = v;
    });
  const setVol = (fn: (v: Animated) => Animated) =>
    edit((d) => {
      const c = clipById(d, clip.id);
      if (!c) return false;
      c.volume = fn(c.volume);
    });
  const y = (1 - volumeToLine(keyed ? valueAt(a, 0) : a.value)) * 100;
  const shown = keyed ? valueAt(a, Math.max(0, Math.min(clip.duration, getPlayhead() - clip.start))) : a.value;
  return (
    <div className={'vol-line' + (locked ? ' locked' : '') + (selected ? ' active' : '')} ref={wrap} style={{ height }} data-testid="vol-line">
      <svg viewBox={`0 0 ${clip.duration} 1`} preserveAspectRatio="none" aria-hidden="true">
        <path d={volumeLinePath(a, clip.duration, Math.min(400, Math.max(8, Math.round(clip.duration * 20))))} vectorEffect="non-scaling-stroke" />
        {clip.fadeIn > 0 && (
          <path className="fade-curve" d={`M0 1 L${clip.fadeIn.toFixed(4)} ${(1 - volumeToLine(valueAt(a, clip.fadeIn))).toFixed(4)}`} vectorEffect="non-scaling-stroke" />
        )}
        {clip.fadeOut > 0 && (
          <path className="fade-curve" d={`M${(clip.duration - clip.fadeOut).toFixed(4)} ${(1 - volumeToLine(valueAt(a, clip.duration - clip.fadeOut))).toFixed(4)} L${clip.duration.toFixed(4)} 1`} vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      {keyed ? (
        <svg className="vol-hit" viewBox={`0 0 ${clip.duration} 1`} preserveAspectRatio="none">
          <path
            d={volumeLinePath(a, clip.duration, Math.min(400, Math.max(8, Math.round(clip.duration * 20))))}
            vectorEffect="non-scaling-stroke"
            onPointerDown={(e) => drag(e, null)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!locked) setVol((v) => addVolumeKey(v, timeAt(e.clientX)));
            }}
          />
        </svg>
      ) : null}
      <div
        className="vol-band"
        role="slider"
        tabIndex={locked || !selected ? -1 : 0}
        aria-label={`Volume line of ${clip.name}`}
        aria-valuemin={0}
        aria-valuemax={500}
        aria-valuenow={Math.round(shown * 100)}
        aria-valuetext={volumeLabel(shown)}
        title={`${volumeLabel(shown)}. Drag to change, double-click to add a keyframe.`}
        style={{ top: `${y}%`, display: keyed ? 'none' : undefined }}
        onPointerDown={(e) => drag(e, null)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (!locked) setVol((v) => addVolumeKey(v, timeAt(e.clientX)));
        }}
        onKeyDown={(e) => {
          if (locked || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
          e.preventDefault();
          e.stopPropagation();
          setVol((v) => offsetVolume(v.value <= 0 && !hasKeys(v) ? { value: 0.01 } : v, e.key === 'ArrowUp' ? 1 : -1));
        }}
      />
      {keyed &&
        a.keys!.filter((k) => k.t >= -1e-6 && k.t <= clip.duration + 1e-6).map((k) => (
          <span
            key={k.t}
            className="vol-key"
            data-vol-key={k.t.toFixed(3)}
            style={{ left: k.t * zoom, top: `${(1 - volumeToLine(k.v)) * 100}%` }}
            title={`Volume keyframe: ${volumeLabel(k.v)}. Drag up or down, double-click to remove.`}
            onPointerDown={(e) => drag(e, k.t)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!locked) setVol((v) => removeKey(v, k.t));
            }}
          />
        ))}
      {(['in', 'out'] as const).map((which) => {
        const v = which === 'in' ? clip.fadeIn : clip.fadeOut;
        return (
          <span
            key={which}
            className={'fade-handle ' + which + (v > 0 ? ' set' : '')}
            role="slider"
            tabIndex={locked || !selected ? -1 : 0}
            aria-label={`Fade ${which} of ${clip.name}`}
            aria-valuemin={0}
            aria-valuemax={10}
            aria-valuenow={Math.round(v * 10) / 10}
            aria-valuetext={fadeLabel(which, v)}
            data-testid={'fade-' + which}
            title={`${fadeLabel(which, v)}. Drag sideways to change, double-click to remove.`}
            // Kept just inside the trim handles, so a clip's edge can still be dragged.
            style={{ left: which === 'in' ? Math.max(14, clip.fadeIn * zoom) : Math.min(clip.duration * zoom - 14, (clip.duration - clip.fadeOut) * zoom) }}
            onPointerDown={(e) => dragFade(e, which)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!locked) setFade(which, 0);
            }}
            onKeyDown={(e) => {
              if (locked || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
              e.preventDefault();
              e.stopPropagation();
              const inward = (e.key === 'ArrowRight') === (which === 'in');
              setFade(which, v + (inward ? 0.1 : -0.1));
            }}
          />
        );
      })}
      {tip && (
        <span className="vol-tip" data-testid="vol-tip" style={{ left: tip.x }}>
          {tip.text}
        </span>
      )}
    </div>
  );
}

/** A row of the sticker's picture along the clip. */
function StickerStrip({ clip, w }: { clip: Clip; w: number }) {
  const def = stickerById(clip.sticker?.id ?? '');
  if (!def) return null;
  const n = Math.max(1, Math.min(8, Math.floor((w - 8) / 46)));
  return (
    <div className="clip-stickers" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <StickerCanvas key={i} def={def} size={26} play={false} color={clip.sticker?.color} />
      ))}
    </div>
  );
}

/** Yellow dots along the bottom of a clip at its beat marks; clicking one moves the playhead there. */
function BeatMarks({ clip, zoom }: { clip: Clip; zoom: number }) {
  return (
    <>
      {beatTimes(clip).map((t, i) => (
        <span
          key={i}
          className="beat-mark"
          data-beat={t.toFixed(3)}
          style={{ left: (t - clip.start) * zoom }}
          title="Beat"
          onPointerDown={(e) => {
            if (e.button !== 0 || unpickedTouch(e)) return;
            e.stopPropagation();
            player.seek(t);
          }}
        />
      ))}
    </>
  );
}

/** Bands along the bottom of a clip showing where its in, out, combo and loop animations run. */
function AnimMarks({ clip, zoom }: { clip: Clip; zoom: number }) {
  const a = clip.anim;
  if (!a) return null;
  const io = inOutSeconds(clip);
  const name = (id?: string) => (id ? animById(id)?.name ?? '' : '');
  const loop = a.loop && clip.kind === 'text';
  return (
    <>
      {a.combo && <span className="anim-mark combo" style={{ left: 0, right: 0 }} title={`Combo: ${name(a.combo.id)}`} />}
      {loop && <span className="anim-mark loop" style={{ left: 0, right: 0 }} title={`Loop: ${name(a.loop!.id)}`} />}
      {io.in > 0 && <span className="anim-mark in" style={{ left: 0, width: io.in * zoom }} title={`In: ${name(a.in?.id)}`} />}
      {io.out > 0 && <span className="anim-mark out" style={{ right: 0, width: io.out * zoom }} title={`Out: ${name(a.out?.id)}`} />}
    </>
  );
}

export const ClipView = memo(function ClipView(p: ClipViewProps) {
  useEditor((s) => s.mediaVersion);
  const { clip, zoom, y, h } = p;
  const left = clip.start * zoom;
  const w = Math.max(2, clip.duration * zoom);
  const locked = p.track.locked;
  const m = getMedia(clip.mediaId);
  const showWave = clip.kind === 'audio' || (clip.kind === 'video' && m?.audio && !p.track.muted && !clip.muted);
  const rev = useReverseJob((s) => (s.clipId === clip.id ? Math.round(s.progress * 100) : -1));
  const proc = useProcessJob((s) => (s.clipId === clip.id ? Math.round(s.progress * 100) : -1));
  const steady = useStabilizeJob((s) => (s.clipId === clip.id ? Math.round(s.progress * 100) : -1));
  const cutting = useCutoutJob((s) => (s.clipId === clip.id ? Math.round(s.progress * 100) : -1));
  const cls = ['clip', clip.kind, p.selected && 'sel', p.dragging && 'dragging', locked && 'locked'].filter(Boolean).join(' ');
  return (
    <div
      className={cls}
      style={{ left, top: y, width: w, height: h, opacity: p.track.hidden ? 0.45 : undefined }}
      data-clip={clip.id}
      onPointerDown={(e) => p.onPointerDown(e, clip, 'body')}
      onDoubleClick={clip.kind === 'compound' ? () => editCompound(clip.id) : undefined}
      role="button"
      aria-label={`${clip.name}, ${shortDuration(clip.duration)}`}
      title={clip.kind === 'compound' ? 'Compound clip: double-click to open it' : undefined}
      aria-pressed={p.selected}
    >
      {clip.kind === 'video' && <Filmstrip clip={clip} w={w} h={h} left={left} viewL={p.viewL} viewR={p.viewR} />}
      {clip.kind === 'image' && m?.poster && (
        <div className="clip-strip" style={{ backgroundImage: `url(${m.poster})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />
      )}
      {clip.kind === 'color' && <div className="clip-strip" style={{ background: clip.color, opacity: 0.85, margin: '18px 4px 4px', borderRadius: 4 }} />}
      {clip.kind === 'sticker' && <StickerStrip clip={clip} w={w} />}
      {clip.kind === 'visualizer' && <div className="clip-vis" aria-hidden="true" />}
      {clip.kind === 'compound' && <CompoundStrip clip={clip} zoom={zoom} />}
      {showWave && (
        <Waveform clip={clip} height={clip.kind === 'video' ? '34%' : '78%'} color={clip.kind === 'video' ? 'rgba(170,220,255,.75)' : 'rgba(150,255,200,.8)'} />
      )}
      {(clip.kind === 'audio' || clip.kind === 'video') && <Fades clip={clip} zoom={zoom} />}
      {showWave && <VolumeLine clip={clip} zoom={zoom} locked={!!locked} selected={!!p.selected} height={clip.kind === 'video' ? '34%' : '78%'} />}
      {clip.kind !== 'audio' && <AnimMarks clip={clip} zoom={zoom} />}
      {!!clip.beats?.length && <BeatMarks clip={clip} zoom={zoom} />}
      {(clip.kind === 'audio' || clip.kind === 'video') && <PauseMarks clip={clip} zoom={zoom} />}
      <div className="clip-label">
        {clip.kind === 'text' && <IconText size={12} />}
        {clip.kind === 'sticker' && <IconSticker size={12} />}
        {clip.kind === 'visualizer' && <IconVisualizer size={12} />}
        {clip.kind === 'effect' && <IconEffects size={12} />}
        {clip.kind === 'filter' && <IconFilter size={12} />}
        {clip.kind === 'adjust' && <IconAdjust size={12} />}
        {clip.kind === 'compound' && <IconCompound size={12} />}
        {clip.multicam && (
          <span className="clip-cam" title={`${clip.multicam.name}: ${clip.multicam.angles[clip.multicam.angle]?.name ?? ''}`} aria-label={`${clip.multicam.name}, camera ${clip.multicam.angle + 1}`}>
            {clip.multicam.angle + 1}
          </span>
        )}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{clip.kind === 'text' ? clip.text?.content.split('\n')[0] : clip.name}</span>
        {clip.filter && clip.kind !== 'filter' && (
          <span className="clip-badge" title={`Filter: ${filterById(clip.filter.id)?.name ?? ''}`} aria-label="Has a filter">
            <IconFilter size={11} />
          </span>
        )}
        {clip.adjust && clip.kind !== 'adjust' && (
          <span className="clip-badge" title="Adjusted" aria-label="Has adjustments">
            <IconAdjust size={11} />
          </span>
        )}
        {clip.reversed && (
          <span className="clip-speed" title="Plays backwards" aria-label="Reversed">
            <IconReverse size={11} />
            Reversed
          </span>
        )}
        {clip.freeze && (
          <span className="clip-badge" title="Freeze frame" aria-label="Freeze frame">
            <IconFreeze size={11} />
          </span>
        )}
        {cutting >= 0 && (
          <span className="clip-speed rev-progress" aria-label={`Removing background ${cutting}%`}>
            Cutting out {cutting}%
          </span>
        )}
        {clip.stabilize && (
          <span className="clip-speed" title="Stabilized" aria-label="Stabilized">
            Stable
          </span>
        )}
        {clip.processed?.smooth && (
          <span className="clip-speed" title="Smooth slow motion" aria-label="Smooth slow motion">
            Smooth
          </span>
        )}
        {clip.processed?.blur && (
          <span className="clip-speed" title="Motion blur" aria-label="Motion blur">
            Blur
          </span>
        )}
        {steady >= 0 && (
          <span className="clip-speed rev-progress" aria-label={`Measuring motion ${steady}%`}>
            Stabilizing {steady}%
          </span>
        )}
        {proc >= 0 && (
          <span className="clip-speed rev-progress" aria-label={`Processing ${proc}%`}>
            Processing {proc}%
          </span>
        )}
        {rev >= 0 && (
          <span className="clip-speed rev-progress" aria-label={`Reversing ${rev}%`}>
            Reversing {rev}%
          </span>
        )}
        {clip.muted && (
          <span className="clip-badge" title="Sound off" aria-label="Sound off">
            <IconMute size={11} />
          </span>
        )}
        {clip.voice && (
          <span className="clip-speed" title={`Voice: ${voiceById(clip.voice.id)?.name ?? ''}`} aria-label={`Voice effect ${voiceById(clip.voice.id)?.name ?? ''}`}>
            {voiceById(clip.voice.id)?.name}
          </span>
        )}
        {(clip.speedCurve || Math.abs(clip.speed - 1) > 1e-3) && (
          <span className="clip-speed" title={clip.speedCurve ? (clip.speedCurve.id === 'velocity' ? 'Velocity edit' : `Speed curve: ${curveById(clip.speedCurve.id)?.name ?? 'Custom'}`) : `Speed ${speedLabel(clip.speed)}`} aria-label={clip.speedCurve ? 'Has a speed curve' : `Speed ${speedLabel(clip.speed)}`}>
            <IconSpeed size={11} />
            {clip.speedCurve ? (clip.speedCurve.id === 'velocity' ? 'Velocity' : (curveById(clip.speedCurve.id)?.name ?? 'Curve')) : speedLabel(clip.speed)}
          </span>
        )}
        {w > 70 && <span className="d">{shortDuration(clip.duration)}</span>}
      </div>
      {p.selected && <KeyMarks clip={clip} zoom={zoom} locked={!!locked} />}
      {!locked && (
        <>
          <div className="handle l" onPointerDown={(e) => p.onPointerDown(e, clip, 'l')} aria-label="Trim start" />
          <div className="handle r" onPointerDown={(e) => p.onPointerDown(e, clip, 'r')} aria-label="Trim end" />
        </>
      )}
    </div>
  );
});
