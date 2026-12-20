/**
 * Replace clip dialog: pick another file for a video, photo or sound clip; for a longer file, choose which part plays;
 * for a shorter one, choose between slowing it down and shortening the clip.
 */
import { useEffect, useRef, useState } from 'react';
import { clipById, sourceSpan, spanFor, timecode, tooShort, type Clip } from '@clipora/core';
import { allMedia, getMedia, type RuntimeMedia } from '../media/library';
import { useEditor } from '../state/editor';
import { importFiles } from '../state/actions';
import { closeReplace, fitsClip, openReplace, replaceWith, startReplace, useReplace } from '../state/replaceActions';
import { IconClose, IconPause, IconPlay, IconUpload } from './icons';

function pickFiles(accept: string): Promise<File[]> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = () => resolve([...(inp.files ?? [])]);
    inp.click();
  });
}

const s1 = (v: number) => `${v.toFixed(1)} s`;

function MediaPick({ m, onPick }: { m: RuntimeMedia; onPick: () => void }) {
  const a = m.asset;
  return (
    <button className="replace-item" onClick={onPick} aria-label={`Use ${a.name}`} title={a.name}>
      <span className={'thumb' + (a.kind === 'audio' ? ' sound' : '')} style={{ backgroundImage: m.poster ? `url(${m.poster})` : undefined }}>
        {a.kind !== 'image' && <i>{timecode(a.duration, 30).slice(3, 8)}</i>}
      </span>
      <span className="replace-name">{a.name}</span>
    </button>
  );
}

/** The sound's loudness drawn along the range bar. */
function Peaks({ m }: { m: RuntimeMedia }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const pk = m.peaks;
    if (!cv || !pk?.length) return;
    const w = (cv.width = 600);
    const h = (cv.height = 48);
    const g = cv.getContext('2d')!;
    g.fillStyle = 'rgba(150, 205, 255, 0.7)';
    for (let x = 0; x < w; x++) {
      const a = Math.floor((x / w) * pk.length);
      const b = Math.max(a + 1, Math.floor(((x + 1) / w) * pk.length));
      let v = 0;
      for (let i = a; i < b; i++) v = Math.max(v, pk[i]!);
      const bh = Math.max(1, v * h);
      g.fillRect(x, (h - bh) / 2, 1, bh);
    }
  }, [m]);
  return <canvas ref={ref} className="replace-peaks" aria-hidden />;
}

/** Choosing the part of a longer file the clip plays: a window of the clip's length dragged along the file. */
function PartPicker({ clip, m, onBack }: { clip: Clip; m: RuntimeMedia; onBack: () => void }) {
  const a = m.asset;
  const dur = a.duration;
  const span = spanFor(clip, a);
  const [from, setFrom] = useState(0);
  const [playing, setPlaying] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const grab = useRef(0);
  const max = Math.max(0, dur - span);
  const clamp = (v: number) => Math.min(max, Math.max(0, v));

  useEffect(() => {
    const v = el.current;
    if (v && !playing) v.currentTime = from;
  }, [from, playing]);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    const tick = () => {
      if (v.currentTime >= from + span - 0.02) {
        v.pause();
        v.currentTime = from;
        setPlaying(false);
      }
    };
    v.addEventListener('timeupdate', tick);
    return () => v.removeEventListener('timeupdate', tick);
  }, [from, span]);

  const timeAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return ((clientX - r.left) / Math.max(1, r.width)) * dur;
  };
  const togglePlay = () => {
    const v = el.current;
    if (!v) return;
    if (playing) {
      v.pause();
      setPlaying(false);
    } else {
      v.currentTime = from;
      void v.play().catch(() => setPlaying(false));
      setPlaying(true);
    }
  };
  const use = () => {
    if (replaceWith(clip.id, a.id, { from })) {
      closeReplace();
    }
  };
  const strip = m.strip;
  return (
    <div className="replace-part">
      <p className="muted replace-lead">
        {a.name} is {s1(dur)} long and this clip plays {s1(span)}. Drag the frame to choose the part to use.
      </p>
      {a.kind === 'video' ? (
        <video ref={el} className="replace-view" src={m.url} muted playsInline preload="auto" aria-label="The chosen part" />
      ) : (
        <audio ref={el} src={m.url} preload="auto" />
      )}
      <div
        ref={bar}
        className="replace-range"
        data-testid="replace-range"
        style={strip && a.kind === 'video' ? { backgroundImage: `url(${strip.url})` } : undefined}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === 'CANVAS') {
            setFrom(clamp(timeAt(e.clientX) - span / 2));
            grab.current = span / 2;
          } else grab.current = timeAt(e.clientX) - from;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          (e.currentTarget as HTMLElement).dataset.drag = '1';
        }}
        onPointerMove={(e) => {
          if ((e.currentTarget as HTMLElement).dataset.drag !== '1') return;
          setFrom(clamp(timeAt(e.clientX) - grab.current));
        }}
        onPointerUp={(e) => delete (e.currentTarget as HTMLElement).dataset.drag}
      >
        {a.kind === 'audio' && <Peaks m={m} />}
        <div
          className="replace-window"
          role="slider"
          tabIndex={0}
          aria-label="Part of the file to use"
          aria-valuemin={0}
          aria-valuemax={Number(max.toFixed(2))}
          aria-valuenow={Number(from.toFixed(2))}
          aria-valuetext={`${s1(from)} to ${s1(from + span)}`}
          style={{ left: `${(from / dur) * 100}%`, width: `${(span / dur) * 100}%` }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 1 : 0.1;
            if (e.key === 'ArrowLeft') setFrom((f) => clamp(f - step));
            else if (e.key === 'ArrowRight') setFrom((f) => clamp(f + step));
            else if (e.key === 'Home') setFrom(0);
            else if (e.key === 'End') setFrom(max);
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      </div>
      <div className="replace-times">
        <span data-testid="replace-part">
          Uses {s1(from)} to {s1(from + span)} of {s1(dur)}
        </span>
        <button className="btn" onClick={togglePlay} aria-label={playing ? 'Stop' : 'Play this part'}>
          {playing ? <IconPause size={13} /> : <IconPlay size={13} />} {playing ? 'Stop' : 'Play this part'}
        </button>
      </div>
      <div className="replace-actions">
        <button className="btn" onClick={onBack}>
          Back
        </button>
        <button className="btn primary" onClick={use} autoFocus>
          Replace
        </button>
      </div>
    </div>
  );
}

/** A file shorter than the clip: slow it down to keep the clip's length, or shorten the clip. */
function ShortChoice({ clip, m, onBack }: { clip: Clip; m: RuntimeMedia; onBack: () => void }) {
  const a = m.asset;
  const need = clip.kind === 'image' ? clip.duration : sourceSpan(clip);
  const slowSpeed = Math.max(0.1, a.duration / clip.duration);
  const shortLen = clip.duration * (a.duration / Math.max(1e-6, need));
  const go = (fit: 'slow' | 'shorten') => {
    if (replaceWith(clip.id, a.id, { fit })) {
      closeReplace();
    }
  };
  return (
    <div className="replace-part">
      <p className="muted replace-lead">
        {a.name} is {s1(a.duration)} long, shorter than the {s1(need)} this clip plays.
      </p>
      <div className="replace-choices">
        <button className="btn replace-choice" onClick={() => go('slow')}>
          <b>Slow it down</b>
          <span>Keep the clip {s1(clip.duration)} long; it plays at {Math.round(slowSpeed * 100)}% speed.</span>
        </button>
        <button className="btn replace-choice" onClick={() => go('shorten')}>
          <b>Shorten the clip</b>
          <span>Keep the speed; the clip becomes {s1(shortLen)} long.</span>
        </button>
      </div>
      <div className="replace-actions">
        <button className="btn" onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}

/** Picks other media for a clip; place, length, look and motion stay. */
export function ReplaceHost() {
  const { clipId, mediaId } = useReplace();
  const clip = useEditor((s) => (clipId ? clipById(s.project, clipId) : undefined));
  useEditor((s) => s.mediaVersion);
  const open = !!clipId && !!clip;
  useEffect(() => {
    if (!open) return;
    // Escape closes it wherever the focus is, also after Back took the focused button away.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeReplace();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
  if (!clipId || !clip) return null;
  const sound = clip.kind === 'audio';
  const items = allMedia().filter((m) => fitsClip(clip, m.asset));
  const chosen = mediaId ? getMedia(mediaId) : undefined;
  const back = () => openReplace(clipId, null);
  const pick = (id: string) => void startReplace(clipId, id);
  const title = clip.slot ? `spot ${clip.slot}` : sound ? 'sound' : 'clip';
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && closeReplace()}>
      <div className="modal replace-dialog" role="dialog" aria-labelledby="rp-title" style={{ width: 'min(560px, 94vw)' }}>
        <div className="modal-head">
          <h3 id="rp-title">Replace {title}</h3>
          <button className="icon-btn" aria-label="Close" onClick={closeReplace} autoFocus={!chosen}>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          {chosen && tooShort(clip, chosen.asset) ? (
            <ShortChoice clip={clip} m={chosen} onBack={back} />
          ) : chosen ? (
            <PartPicker key={chosen.asset.id} clip={clip} m={chosen} onBack={back} />
          ) : (
            <>
              <p className="muted replace-lead">
                {sound
                  ? `The new sound keeps this clip's place, length, volume, fades and effects (${s1(clip.duration)}).`
                  : `The new picture keeps this clip's place, length, crop, filters, animations, mask and keyframes (${s1(clip.duration)}).`}
              </p>
              <button
                className="btn primary"
                style={{ width: '100%', marginBottom: 12 }}
                onClick={async () => {
                  const files = await pickFiles(sound ? 'audio/*' : 'video/*,image/*');
                  if (!files.length) return;
                  const [a] = await importFiles(files);
                  if (a) pick(a.id);
                }}
              >
                <IconUpload size={15} /> {sound ? 'Upload a sound' : 'Upload a video or photo'}
              </button>
              {items.length ? (
                <div className="replace-grid" data-testid="replace-grid">
                  {items.map((m) => (
                    <MediaPick key={m.asset.id} m={m} onPick={() => pick(m.asset.id)} />
                  ))}
                </div>
              ) : (
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                  {sound ? 'Your imported sounds show here.' : 'Your imported videos and photos show here.'}
                </p>
              )}
              <p className="muted replace-tip">Tip: hold Alt while dragging a file from your media onto a clip to replace it.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
