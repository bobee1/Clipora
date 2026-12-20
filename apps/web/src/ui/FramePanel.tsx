import { useEffect, useRef } from 'react';
import {
  canSwitchTrack,
  applyBackgroundToAll,
  backgroundFor,
  clipById,
  isFullCrop,
  mainTrack,
  setBackground,
  setCrop,
  toggleFlip,
  rotateClips,
  type Background,
  type Clip,
  type Id,
  type Project,
} from '@clipora/core';
import { edit, toast, useEditor } from '../state/editor';
import { importFiles } from '../state/actions';
import { openCrop, switchSelectionTrack } from '../state/frameActions';
import { allMedia } from '../media/library';
import { PATTERNS, type BackgroundPattern } from '../engine/backgrounds';
import { ColorField, SliderField } from './controls';
import { IconCrop, IconFlipV, IconLayerDown, IconLayerUp, IconMirror, IconReplace, IconRotate } from './icons';
import { openReplace } from '../state/templateActions';

/** Crop, rotate a quarter turn, mirror and flip, for one clip. */
export function FrameSection({ c }: { c: Clip }) {
  const canCrop = c.kind === 'video' || c.kind === 'image';
  const cropped = canCrop && !isFullCrop(c.crop);
  const project = useEditor((s) => s.project);
  const switchable = canSwitchTrack(project, c);
  const onMain = c.trackId === mainTrack(project).id;
  return (
    <div className="insp-section">
      <h4>
        <span className="h4-title">{canCrop ? 'Crop and turn' : 'Turn'}</span>
        {cropped && (
          <button className="reset" onClick={() => edit((d) => setCrop(d, c.id, null))}>
            Remove crop
          </button>
        )}
      </h4>
      <div className="frame-tools">
        {canCrop && (
          <button className={'frame-tool' + (cropped ? ' on' : '')} onClick={openCrop} aria-label="Crop" title="Crop the picture">
            <IconCrop size={20} />
            <span>Crop</span>
          </button>
        )}
        {canCrop && (
          <button className="frame-tool" onClick={() => openReplace(c.id)} aria-label="Replace" title="Put another video or photo here, keeping timing, look and motion">
            <IconReplace size={20} />
            <span>Replace</span>
          </button>
        )}
        {switchable && (
          <button
            className="frame-tool"
            onClick={() => switchSelectionTrack([c.id])}
            aria-label={onMain ? 'Move to an overlay' : 'Move to the main track'}
            title={onMain ? 'Lift this clip onto an overlay track, keeping its time and edits (Alt+O)' : 'Put this clip into the main track, keeping its edits (Alt+O)'}
          >
            {onMain ? <IconLayerUp size={20} /> : <IconLayerDown size={20} />}
            <span>{onMain ? 'Overlay' : 'Main track'}</span>
          </button>
        )}
        <button className="frame-tool" onClick={() => edit((d) => rotateClips(d, [c.id]) > 0)} aria-label="Rotate 90°" title="Turn a quarter turn clockwise">
          <IconRotate size={20} />
          <span>Rotate</span>
        </button>
        <button
          className={'frame-tool' + (c.flipH ? ' on' : '')}
          aria-pressed={!!c.flipH}
          onClick={() => edit((d) => toggleFlip(d, [c.id], 'h') > 0)}
          aria-label="Mirror"
          title="Mirror left to right"
        >
          <IconMirror size={20} />
          <span>Mirror</span>
        </button>
        <button
          className={'frame-tool' + (c.flipV ? ' on' : '')}
          aria-pressed={!!c.flipV}
          onClick={() => edit((d) => toggleFlip(d, [c.id], 'v') > 0)}
          aria-label="Flip upside down"
          title="Turn upside down"
        >
          <IconFlipV size={20} />
          <span>Flip</span>
        </button>
      </div>
      {cropped && c.crop && (
        <p className="muted kf-hint">
          Cropped to {Math.round(c.crop.w * 100)}% × {Math.round(c.crop.h * 100)}% of the picture
          {c.crop.ratio && c.crop.ratio !== 'free' ? ` (${c.crop.ratio === 'original' ? 'original shape' : c.crop.ratio})` : ''}.
        </p>
      )}
    </div>
  );
}

const SWATCHES = ['#000000', '#ffffff', '#1c1b29', '#ff5c7a', '#ffb547', '#ffe07a', '#7ed957', '#3dd6c4', '#5ab0ff', '#8f7bff'];

function PatternThumb({ pat }: { pat: BackgroundPattern }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    cv.width = 96;
    cv.height = 60;
    pat.draw(cv.getContext('2d')!, cv.width, cv.height);
  }, [pat]);
  return <canvas ref={ref} className="bg-thumb-canvas" aria-hidden />;
}

/**
 * The canvas background editor: for one main track clip (with Apply to all), or for the whole project when
 * `clipId` is null.
 */
export function BackgroundEditor({ clipId }: { clipId: Id | null }) {
  useEditor((s) => s.mediaVersion);
  const p = useEditor((s) => s.project);
  const clip = clipId ? clipById(p, clipId) : undefined;
  const bg = clipId ? backgroundFor(p, clip) : p.background;
  const own = !!clip?.background;
  const set = (patch: Partial<Background>) => edit((d) => setBackground(d, clipId, { ...current(d), ...patch }));
  const current = (d: Project): Background => (clipId ? backgroundFor(d, clipById(d, clipId)) : d.background);
  const apply = (patch: (b: Background, v: any) => Partial<Background>) => (d: Project, v: any) =>
    void setBackground(d, clipId, { ...current(d), ...patch(current(d), v) });
  const pictures = allMedia().filter((m) => m.asset.kind === 'image' && !m.asset.derived && m.image);
  const fileRef = useRef<HTMLInputElement>(null);

  const kinds: { id: Background['kind']; label: string }[] = [
    { id: 'blur', label: 'Blur' },
    { id: 'color', label: 'Color' },
    { id: 'image', label: 'Image' },
    { id: 'pattern', label: 'Style' },
  ];
  const pick = (kind: Background['kind']) => {
    if (kind === 'image' && !bg.mediaId) {
      const first = pictures[0];
      set(first ? { kind, mediaId: first.asset.id, blur: 0 } : { kind });
    } else if (kind === 'pattern' && !bg.pattern) set({ kind, pattern: PATTERNS[0]!.id });
    else set({ kind });
  };

  return (
    <div className="bg-editor">
      <div className="seg" role="radiogroup" aria-label="Background kind">
        {kinds.map((k) => (
          <button key={k.id} role="radio" aria-checked={bg.kind === k.id} className={bg.kind === k.id ? 'on' : ''} onClick={() => pick(k.id)}>
            {k.label}
          </button>
        ))}
      </div>
      {bg.kind === 'blur' && (
        <>
          <div className="bg-blur-steps">
            {[8, 24, 48, 80].map((v, i) => (
              <button key={v} className={'bg-blur-step' + (Math.round(bg.blur) === v ? ' on' : '')} onClick={() => set({ blur: v })} aria-label={`Blur level ${i + 1}`}>
                <span style={{ filter: `blur(${1 + i * 1.6}px)` }} />
              </button>
            ))}
          </div>
          <SliderField label="Blur" value={bg.blur} min={4} max={80} step={1} apply={apply((_, v) => ({ blur: v }))} />
        </>
      )}
      {bg.kind === 'color' && (
        <>
          <div className="bg-swatches">
            {SWATCHES.map((c) => (
              <button
                key={c}
                className={'bg-swatch' + (bg.color.toLowerCase() === c ? ' on' : '')}
                style={{ background: c }}
                aria-label={`Background colour ${c}`}
                aria-pressed={bg.color.toLowerCase() === c}
                onClick={() => set({ color: c })}
              />
            ))}
          </div>
          <ColorField label="Color" value={bg.color} apply={apply((_, v) => ({ color: v }))} />
        </>
      )}
      {bg.kind === 'image' && (
        <>
          <div className="bg-grid">
            <button className="bg-tile bg-upload" onClick={() => fileRef.current?.click()} aria-label="Upload a background picture">
              +<span>Upload</span>
            </button>
            {pictures.map((m) => (
              <button
                key={m.asset.id}
                className={'bg-tile' + (bg.mediaId === m.asset.id ? ' on' : '')}
                aria-label={`Background picture ${m.asset.name}`}
                aria-pressed={bg.mediaId === m.asset.id}
                onClick={() => set({ mediaId: m.asset.id })}
                style={{ backgroundImage: `url(${m.poster ?? m.url})` }}
              />
            ))}
          </div>
          {!pictures.length && <p className="muted kf-hint">Upload a photo to use it behind your video.</p>}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (!files.length) return;
              const made = await importFiles(files, { addToTimeline: false });
              const pic = made.find((a) => a.kind === 'image');
              if (pic) set({ kind: 'image', mediaId: pic.id });
              else toast('That file is not a picture');
            }}
          />
          {bg.mediaId && <SliderField label="Blur" value={bg.blur} min={0} max={80} step={1} apply={apply((_, v) => ({ blur: v }))} />}
        </>
      )}
      {bg.kind === 'pattern' && (
        <div className="bg-grid">
          {PATTERNS.map((pat) => (
            <button
              key={pat.id}
              className={'bg-tile' + (bg.pattern === pat.id ? ' on' : '')}
              aria-label={`Background style ${pat.name}`}
              aria-pressed={bg.pattern === pat.id}
              title={pat.name}
              onClick={() => set({ pattern: pat.id })}
            >
              <PatternThumb pat={pat} />
            </button>
          ))}
        </div>
      )}
      {clipId && (
        <div className="bg-actions">
          <button
            className="btn small"
            onClick={() => {
              edit((d) => applyBackgroundToAll(d, current(d)));
              toast('Every clip now uses this background');
            }}
          >
            Apply to all
          </button>
          {own && (
            <button className="btn small ghost" onClick={() => edit((d) => void delete clipById(d, clipId)!.background)}>
              Use project background
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The Background section in a main track clip's Basic tab. */
export function BackgroundSection({ c }: { c: Clip }) {
  const main = useEditor((s) => mainTrack(s.project).id);
  if (c.trackId !== main || (c.kind !== 'video' && c.kind !== 'image')) return null;
  return (
    <div className="insp-section">
      <h4>Background</h4>
      <p className="muted" style={{ margin: '2px 0 8px', fontSize: 12 }}>
        Fills the space around this clip when it doesn't cover the canvas.
      </p>
      <BackgroundEditor clipId={c.id} />
    </div>
  );
}

