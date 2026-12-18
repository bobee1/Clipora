import { useEffect, useRef, useState } from 'react';
import { COVER_SIZE_MAX, COVER_SIZE_MIN, COVER_TITLE_DEFAULT, WORD_ART, coverTime, projectDuration, setCover, setCoverTitle, shortDuration } from '@clipora/core';
import { redo, undo, useEditor } from '../state/editor';
import { allMedia } from '../media/library';
import { renderCover } from '../export/cover';
import { exportSize } from '../export/encode';
import { TEXT_FONTS } from '../fonts';
import {
  closeCover,
  coverFirst,
  coverFromPlayhead,
  coverFrame,
  coverPicture,
  coverTitle,
  importCoverPicture,
  saveCoverPicture,
  useCoverUi,
} from '../state/coverActions';
import { ArtIcon } from './WordArtPanel';
import { SliderField } from './controls';
import { IconClose } from './icons';

/** The cover drawn small, redrawn a moment after the project changes. */
export function useCoverPicture(shortSide: number): string | null {
  const project = useEditor((s) => s.project);
  const mediaVersion = useEditor((s) => s.mediaVersion);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    const timer = setTimeout(async () => {
      if (projectDuration(project) <= 0 && !project.cover?.mediaId) return setUrl(null);
      const [w, h] = exportSize(project, shortSide);
      try {
        const blob = await renderCover(project, w, h);
        if (!live) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      } catch {
        /* keep the last picture */
      }
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
      if (made) setTimeout(() => URL.revokeObjectURL(made!), 1000);
    };
  }, [project, mediaVersion, shortSide]);
  return url;
}

export function CoverHost() {
  const open = useCoverUi((s) => s.open);
  return open ? <CoverDialog /> : null;
}

/** Cover editor: a frame of the video or a picture, a title in plain letters or word art, and where it shows. */
function CoverDialog() {
  const project = useEditor((s) => s.project);
  useEditor((s) => s.mediaVersion);
  const url = useCoverPicture(720);
  const c = project.cover;
  const [mode, setMode] = useState<'frame' | 'picture'>(c?.mediaId ? 'picture' : 'frame');
  const title = c?.title ?? COVER_TITLE_DEFAULT;
  const [text, setText] = useState(title.text);
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setText(c?.title?.text ?? '');
  }, [c?.title?.text]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.matches('input:not([type=range]):not([type=checkbox]), textarea, select'));
      if ((e.ctrlKey || e.metaKey) && !typing && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
        // undo and redo work here too, as in the editor behind
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key.toLowerCase() === 'y' || e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      closeCover();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const duration = projectDuration(project);
  const pictures = allMedia().filter((m) => m.asset.kind === 'image' && !m.asset.derived && !m.asset.placeholder);
  const fileRef = useRef<HTMLInputElement>(null);
  const tall = project.height > project.width;
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && closeCover()}>
      <div className="modal cover-modal" role="dialog" aria-label="Edit cover" data-testid="cover-dialog">
        <div className="modal-head">
          <h3>Cover</h3>
          <button className="icon-btn" aria-label="Close" onClick={closeCover}>
            <IconClose size={16} />
          </button>
        </div>
        <div className="modal-body cover-body">
          <div className={'cover-stage' + (tall ? ' tall' : '')}>
            <div className="cover-pic" style={{ aspectRatio: `${project.width} / ${project.height}` }}>
              {url && <img src={url} alt="Cover preview" data-testid="cover-preview" />}
            </div>
          </div>
          <div className="cover-side">
            <div className="seg" role="group" aria-label="Cover from">
              <button className={mode === 'frame' ? 'on' : ''} aria-pressed={mode === 'frame'} onClick={() => (setMode('frame'), c?.mediaId && coverFrame(coverTime(project)))}>
                Video frame
              </button>
              <button className={mode === 'picture' ? 'on' : ''} aria-pressed={mode === 'picture'} onClick={() => setMode('picture')}>
                Picture
              </button>
            </div>
            {mode === 'frame' ? (
              <div className="cover-frame">
                <SliderField
                  label="Frame"
                  ariaLabel="Cover frame"
                  value={coverTime(project)}
                  min={0}
                  max={Math.max(0.01, duration - 1 / project.fps)}
                  step={1 / project.fps}
                  decimals={2}
                  apply={(d, v) => setCover(d, v)}
                />
                <div className="cover-row">
                  <span className="muted">{shortDuration(coverTime(project))}</span>
                  <button className="btn" onClick={coverFromPlayhead}>
                    Use playhead
                  </button>
                  <button className="btn" onClick={() => coverFrame(null)}>
                    First frame
                  </button>
                </div>
              </div>
            ) : (
              <div className="cover-pictures">
                <div className="auto-media" role="group" aria-label="Pictures">
                  {pictures.map((m) => (
                    <button
                      key={m.asset.id}
                      className={'auto-tile' + (c?.mediaId === m.asset.id ? ' on' : '')}
                      aria-pressed={c?.mediaId === m.asset.id}
                      aria-label={`Use ${m.asset.name}`}
                      data-media={m.asset.id}
                      style={{ backgroundImage: m.poster ? `url(${m.poster})` : undefined }}
                      onClick={() => coverPicture(m.asset.id)}
                    />
                  ))}
                </div>
                {pictures.length === 0 && <p className="muted art-hint">No pictures in this project yet.</p>}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  data-testid="cover-file"
                  onChange={(e) => {
                    void importCoverPicture([...(e.target.files ?? [])]);
                    e.target.value = '';
                  }}
                />
                <button className="btn" onClick={() => fileRef.current?.click()}>
                  Import a picture
                </button>
              </div>
            )}
            <div className="art-head">Title</div>
            <input
              className="cover-title-input"
              aria-label="Cover title"
              placeholder="Add a title"
              value={text}
              maxLength={80}
              onFocus={() => (typing.current = true)}
              onBlur={() => {
                typing.current = false;
                if (text !== (c?.title?.text ?? '')) coverTitle({ text });
              }}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
            />
            {c?.title && (
              <>
                <div className="cover-looks" role="group" aria-label="Title style">
                  <button className={'art-tile' + (!title.look ? ' on' : '')} aria-pressed={!title.look} data-look="" onClick={() => coverTitle({ look: null })} title="Plain">
                    <span className="cover-plain">Aa</span>
                  </button>
                  {WORD_ART.map((d) => (
                    <button key={d.id} className={'art-tile' + (title.look === d.id ? ' on' : '')} aria-pressed={title.look === d.id} data-look={d.id} title={d.label} aria-label={d.label} onClick={() => coverTitle({ look: d.id })}>
                      <ArtIcon l={d.look} />
                    </button>
                  ))}
                </div>
                <label className="field">
                  <span>Font</span>
                  <select aria-label="Title font" value={title.font} onChange={(e) => coverTitle({ font: e.target.value })}>
                    {TEXT_FONTS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </label>
                <SliderField label="Size" value={title.size} min={COVER_SIZE_MIN} max={COVER_SIZE_MAX} step={1} apply={(d, v) => setCoverTitle(d, { size: v })} />
                <SliderField
                  label="Position"
                  value={title.y * 100}
                  min={8}
                  max={92}
                  step={1}
                  apply={(d, v) => setCoverTitle(d, { y: v / 100 })}
                />
              </>
            )}
            <label className="check-row cover-first">
              <input type="checkbox" checked={!!c?.first} onChange={(e) => coverFirst(e.target.checked)} /> Show the cover as the video's first frame
            </label>
            <p className="muted art-hint">Apps that show a video's first frame will show your cover. The cover is also saved as a picture with each export.</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => void saveCoverPicture()}>
                Save picture
              </button>
              <button className="btn primary" onClick={closeCover}>
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
